from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.auth.security import get_current_user
from app.database import get_db
from app.models.tables import Script, TaskRun, User
from app.schemas import (
    AdhocRunRequest,
    ScriptCreateRequest,
    ScriptOut,
    ScriptRunRequest,
    ScriptUpdateRequest,
    TaskDeviceRunOut,
    TaskRunOut,
)
from app.scripts.executor import task_executor

router = APIRouter(prefix="/api", tags=["scripts-and-tasks"])


def _script_out(s: Script) -> ScriptOut:
    return ScriptOut(
        id=s.id,
        name=s.name,
        description=s.description,
        mode=s.mode,
        code=s.code,
        flow_json=json.loads(s.flow_json or "{}"),
        tags=s.tags,
        default_params=json.loads(s.default_params_json or "{}"),
        is_builtin=s.is_builtin,
        created_at=s.created_at,
        updated_at=s.updated_at,
    )


def _task_run_out(tr: TaskRun) -> TaskRunOut:
    return TaskRunOut(
        id=tr.id,
        script_id=tr.script_id,
        script_name=tr.script_name,
        script_mode=tr.script_mode,
        trigger_type=tr.trigger_type,
        concurrency=tr.concurrency,
        stagger_ms=tr.stagger_ms,
        params=json.loads(tr.params_json or "{}"),
        status=tr.status,
        total_devices=tr.total_devices,
        succeeded_devices=tr.succeeded_devices,
        failed_devices=tr.failed_devices,
        started_at=tr.started_at,
        finished_at=tr.finished_at,
        device_runs=[
            TaskDeviceRunOut(
                id=dr.id,
                task_run_id=dr.task_run_id,
                phone_id=dr.phone_id,
                phone_name=dr.phone_name,
                status=dr.status,
                current_step=dr.current_step,
                logs=dr.logs,
                screenshots=json.loads(dr.screenshots_json or "[]"),
                error_message=dr.error_message,
                started_at=dr.started_at,
                finished_at=dr.finished_at,
            )
            for dr in tr.device_runs
        ],
    )


@router.get("/scripts", response_model=list[ScriptOut])
async def list_scripts(
    mode: str | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(Script).order_by(Script.is_builtin.desc(), Script.updated_at.desc())
    if mode:
        stmt = stmt.where(Script.mode == mode)
    rows = (await db.execute(stmt)).scalars().all()
    return [_script_out(s) for s in rows]


@router.post("/scripts", response_model=ScriptOut)
async def create_script(
    payload: ScriptCreateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    s = Script(
        name=payload.name,
        description=payload.description,
        mode=payload.mode,
        code=payload.code,
        flow_json=json.dumps(payload.flow_json, ensure_ascii=False),
        tags=payload.tags,
        default_params_json=json.dumps(payload.default_params, ensure_ascii=False),
        is_builtin=False,
    )
    db.add(s)
    await db.commit()
    await db.refresh(s)
    return _script_out(s)


@router.get("/scripts/{script_id}", response_model=ScriptOut)
async def get_script(
    script_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    s = await db.get(Script, script_id)
    if not s:
        raise HTTPException(status_code=404, detail="脚本不存在")
    return _script_out(s)


@router.patch("/scripts/{script_id}", response_model=ScriptOut)
async def update_script(
    script_id: str,
    payload: ScriptUpdateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    s = await db.get(Script, script_id)
    if not s:
        raise HTTPException(status_code=404, detail="脚本不存在")
    if payload.name is not None:
        s.name = payload.name
    if payload.description is not None:
        s.description = payload.description
    if payload.mode is not None:
        s.mode = payload.mode
    if payload.code is not None:
        s.code = payload.code
    if payload.flow_json is not None:
        s.flow_json = json.dumps(payload.flow_json, ensure_ascii=False)
    if payload.tags is not None:
        s.tags = payload.tags
    if payload.default_params is not None:
        s.default_params_json = json.dumps(payload.default_params, ensure_ascii=False)
    await db.commit()
    await db.refresh(s)
    return _script_out(s)


@router.delete("/scripts/{script_id}")
async def delete_script(
    script_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    s = await db.get(Script, script_id)
    if not s:
        raise HTTPException(status_code=404, detail="脚本不存在")
    await db.delete(s)
    await db.commit()
    return {"ok": True}


@router.post("/scripts/{script_id}/run")
async def run_script(
    script_id: str,
    payload: ScriptRunRequest,
    _: User = Depends(get_current_user),
):
    try:
        run_id = await task_executor.start_script_by_id(
            script_id=script_id,
            phone_ids=payload.phone_ids,
            group_id=payload.group_id,
            params=payload.params,
            concurrency=payload.concurrency,
            stagger_ms=payload.stagger_ms,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"run_id": run_id}


@router.post("/scripts/adhoc-run")
async def run_adhoc(
    payload: AdhocRunRequest,
    _: User = Depends(get_current_user),
):
    try:
        run_id = await task_executor.start_run(
            script_id=None,
            script_name=payload.name,
            script_mode=payload.mode,
            code=payload.code,
            flow_json=payload.flow_json,
            phone_ids=payload.phone_ids,
            params=payload.params,
            concurrency=payload.concurrency,
            stagger_ms=payload.stagger_ms,
            trigger_type="manual",
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"run_id": run_id}


@router.get("/tasks", response_model=list[TaskRunOut])
async def list_tasks(
    limit: int = Query(default=30, ge=1, le=200),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    rows = (
        await db.execute(
            select(TaskRun)
            .options(selectinload(TaskRun.device_runs))
            .order_by(TaskRun.started_at.desc())
            .limit(limit)
        )
    ).scalars().all()
    return [_task_run_out(r) for r in rows]


@router.get("/tasks/{run_id}", response_model=TaskRunOut)
async def get_task(
    run_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    tr = (
        await db.execute(
            select(TaskRun)
            .options(selectinload(TaskRun.device_runs))
            .where(TaskRun.id == run_id)
        )
    ).scalar_one_or_none()
    if not tr:
        raise HTTPException(status_code=404, detail="任务记录不存在")
    return _task_run_out(tr)


@router.post("/tasks/{run_id}/cancel")
async def cancel_task(run_id: str, _: User = Depends(get_current_user)):
    ok = task_executor.cancel_run(run_id)
    return {"ok": ok}
