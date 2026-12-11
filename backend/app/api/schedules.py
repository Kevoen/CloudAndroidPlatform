from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.database import get_db
from app.models.tables import ScheduleJob, Script, User
from app.schemas import ScheduleCreateRequest, ScheduleOut, ScheduleUpdateRequest
from app.scripts.scheduler import compute_next_run, schedule_manager, validate_cron

router = APIRouter(prefix="/api/schedules", tags=["schedules"])


def _schedule_out(job: ScheduleJob, script_name: str = "") -> ScheduleOut:
    return ScheduleOut(
        id=job.id,
        name=job.name,
        script_id=job.script_id,
        script_name=script_name,
        target_phone_ids=json.loads(job.target_phone_ids_json or "[]"),
        target_group_id=job.target_group_id,
        cron_expr=job.cron_expr,
        params=json.loads(job.params_json or "{}"),
        concurrency=job.concurrency,
        stagger_ms=job.stagger_ms,
        enabled=job.enabled,
        last_run_at=job.last_run_at,
        next_run_at=job.next_run_at,
        created_at=job.created_at,
    )


@router.get("", response_model=list[ScheduleOut])
async def list_schedules(_: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    jobs = (await db.execute(select(ScheduleJob).order_by(ScheduleJob.created_at.desc()))).scalars().all()
    scripts = {s.id: s.name for s in (await db.execute(select(Script))).scalars().all()}
    return [_schedule_out(j, scripts.get(j.script_id, "")) for j in jobs]


@router.post("", response_model=ScheduleOut)
async def create_schedule(
    payload: ScheduleCreateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    if not validate_cron(payload.cron_expr):
        raise HTTPException(status_code=400, detail="Cron 表达式无效，需为标准 5 位格式，如 '0 9 * * *'")
    script = await db.get(Script, payload.script_id)
    if not script:
        raise HTTPException(status_code=404, detail="关联脚本不存在")

    job = ScheduleJob(
        name=payload.name,
        script_id=payload.script_id,
        target_phone_ids_json=json.dumps(payload.target_phone_ids),
        target_group_id=payload.target_group_id,
        cron_expr=payload.cron_expr,
        params_json=json.dumps(payload.params, ensure_ascii=False),
        concurrency=payload.concurrency,
        stagger_ms=payload.stagger_ms,
        enabled=payload.enabled,
        next_run_at=compute_next_run(payload.cron_expr) if payload.enabled else None,
    )
    db.add(job)
    await db.commit()
    await db.refresh(job)
    await schedule_manager.sync_all_jobs()
    return _schedule_out(job, script.name)


@router.patch("/{job_id}", response_model=ScheduleOut)
async def update_schedule(
    job_id: str,
    payload: ScheduleUpdateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    job = await db.get(ScheduleJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="定时任务不存在")
    if payload.cron_expr is not None:
        if not validate_cron(payload.cron_expr):
            raise HTTPException(status_code=400, detail="Cron 表达式无效")
        job.cron_expr = payload.cron_expr
    if payload.name is not None:
        job.name = payload.name
    if payload.target_phone_ids is not None:
        job.target_phone_ids_json = json.dumps(payload.target_phone_ids)
    if payload.target_group_id is not None:
        job.target_group_id = payload.target_group_id or None
    if payload.params is not None:
        job.params_json = json.dumps(payload.params, ensure_ascii=False)
    if payload.concurrency is not None:
        job.concurrency = payload.concurrency
    if payload.stagger_ms is not None:
        job.stagger_ms = payload.stagger_ms
    if payload.enabled is not None:
        job.enabled = payload.enabled
    job.next_run_at = compute_next_run(job.cron_expr) if job.enabled else None

    await db.commit()
    await db.refresh(job)
    await schedule_manager.sync_all_jobs()
    script = await db.get(Script, job.script_id)
    return _schedule_out(job, script.name if script else "")


@router.delete("/{job_id}")
async def delete_schedule(
    job_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    job = await db.get(ScheduleJob, job_id)
    if not job:
        raise HTTPException(status_code=404, detail="定时任务不存在")
    await db.delete(job)
    await db.commit()
    await schedule_manager.sync_all_jobs()
    return {"ok": True}
