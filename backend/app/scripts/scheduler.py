from __future__ import annotations

import json
import logging
from datetime import datetime, timezone

from apscheduler.schedulers.asyncio import AsyncIOScheduler
from apscheduler.triggers.cron import CronTrigger
from croniter import croniter
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.tables import ScheduleJob
from app.scripts.executor import task_executor

logger = logging.getLogger(__name__)


def compute_next_run(cron_expr: str) -> datetime:
    now = datetime.now(timezone.utc)
    return croniter(cron_expr, now).get_next(datetime)


def validate_cron(cron_expr: str) -> bool:
    return croniter.is_valid(cron_expr)


class ScheduleManager:
    def __init__(self) -> None:
        self._scheduler = AsyncIOScheduler(timezone="UTC")
        self._started = False

    async def start(self) -> None:
        if not self._started:
            self._scheduler.start()
            self._started = True
        await self.sync_all_jobs()

    def shutdown(self) -> None:
        if self._started:
            self._scheduler.shutdown(wait=False)
            self._started = False

    async def sync_all_jobs(self) -> None:
        if not self._started:
            return
        self._scheduler.remove_all_jobs()
        async with AsyncSessionLocal() as db:
            jobs = (await db.execute(select(ScheduleJob).where(ScheduleJob.enabled.is_(True)))).scalars().all()
            for job in jobs:
                self._register_job(job)

    def _register_job(self, job: ScheduleJob) -> None:
        try:
            trigger = CronTrigger.from_crontab(job.cron_expr, timezone="UTC")
            self._scheduler.add_job(
                self._fire_job,
                trigger=trigger,
                id=job.id,
                args=[job.id],
                replace_existing=True,
                misfire_grace_time=120,
            )
        except Exception as exc:
            logger.warning("Failed to schedule job %s (%s): %s", job.id, job.cron_expr, exc)

    async def _fire_job(self, job_id: str) -> None:
        async with AsyncSessionLocal() as db:
            job = await db.get(ScheduleJob, job_id)
            if not job or not job.enabled:
                return
            phone_ids = json.loads(job.target_phone_ids_json or "[]")
            params = json.loads(job.params_json or "{}")
            job.last_run_at = datetime.now(timezone.utc)
            try:
                job.next_run_at = compute_next_run(job.cron_expr)
            except Exception:
                pass
            await db.commit()

        try:
            await task_executor.start_script_by_id(
                script_id=job.script_id,
                phone_ids=phone_ids,
                group_id=job.target_group_id,
                params=params,
                concurrency=job.concurrency,
                stagger_ms=job.stagger_ms,
                trigger_type="schedule",
            )
        except Exception as exc:
            logger.warning("Scheduled job %s execution failed: %s", job_id, exc)


schedule_manager = ScheduleManager()
