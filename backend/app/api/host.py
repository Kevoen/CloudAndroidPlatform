from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.config import settings
from app.database import get_db
from app.drivers.factory import get_driver
from app.models.tables import CloudPhone, Script, TaskRun, User

router = APIRouter(prefix="/api/host", tags=["host"])


@router.get("/info")
async def host_info(_: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    info = await get_driver().get_host_info()
    total_phones = (await db.execute(select(func.count(CloudPhone.id)))).scalar() or 0
    running_phones = (
        await db.execute(select(func.count(CloudPhone.id)).where(CloudPhone.status == "running"))
    ).scalar() or 0
    total_scripts = (await db.execute(select(func.count(Script.id)))).scalar() or 0
    total_runs = (await db.execute(select(func.count(TaskRun.id)))).scalar() or 0
    info["summary"] = {
        "total_phones": total_phones,
        "running_phones": running_phones,
        "total_scripts": total_scripts,
        "total_runs": total_runs,
    }
    info["defaults"] = {
        "width": settings.redroid_default_width,
        "height": settings.redroid_default_height,
        "dpi": settings.redroid_default_dpi,
        "fps": settings.redroid_default_fps,
        "mem_limit_mb": settings.redroid_default_mem_mb,
        "cpu_cores": settings.redroid_default_cpu_cores,
        "gpu_mode": settings.redroid_default_gpu_mode,
        "wall_default_fps": settings.wall_default_fps,
    }
    return info
