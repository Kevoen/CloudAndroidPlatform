from __future__ import annotations

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from app.api import auth, files, groups, host, instances, schedules, scripts, ws
from app.config import settings
from app.database import init_db
from app.scripts.scheduler import schedule_manager


@asynccontextmanager
async def lifespan(_: FastAPI):
    settings.ensure_dirs()
    await init_db()
    await schedule_manager.start()
    try:
        yield
    finally:
        schedule_manager.shutdown()


app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    lifespan=lifespan,
)

origins = [o.strip() for o in settings.cors_origins.split(",") if o.strip()]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins if origins else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/screenshots", StaticFiles(directory=settings.screenshots_root), name="screenshots")

app.include_router(auth.router)
app.include_router(groups.router)
app.include_router(instances.router)
app.include_router(scripts.router)
app.include_router(schedules.router)
app.include_router(files.router)
app.include_router(host.router)
app.include_router(ws.router)


@app.get("/api/health")
async def health():
    return {
        "status": "ok",
        "version": settings.app_version,
        "driver": settings.device_driver,
    }
