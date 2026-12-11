from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def new_id() -> str:
    return uuid.uuid4().hex[:12]


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    username: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(256))
    role: Mapped[str] = mapped_column(String(32), default="admin")  # admin | operator
    is_active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class DeviceGroup(Base):
    __tablename__ = "device_groups"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    description: Mapped[str] = mapped_column(String(256), default="")
    color: Mapped[str] = mapped_column(String(32), default="#3b82f6")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)

    phones: Mapped[list[CloudPhone]] = relationship(back_populates="group")


class CloudPhone(Base):
    __tablename__ = "cloud_phones"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(64), unique=True, index=True)
    driver: Mapped[str] = mapped_column(String(32), default="redroid")  # redroid | mock | avd
    image_variant: Mapped[str] = mapped_column(String(32), default="full")  # full | lite | vanilla | custom
    image_name: Mapped[str] = mapped_column(String(256), default="")

    container_id: Mapped[str] = mapped_column(String(128), default="")
    container_name: Mapped[str] = mapped_column(String(128), default="")
    adb_host: Mapped[str] = mapped_column(String(128), default="")
    adb_port: Mapped[int] = mapped_column(Integer, default=5555)
    status: Mapped[str] = mapped_column(String(32), default="stopped")  # creating|running|stopped|error

    width: Mapped[int] = mapped_column(Integer, default=720)
    height: Mapped[int] = mapped_column(Integer, default=1280)
    dpi: Mapped[int] = mapped_column(Integer, default=320)
    fps: Mapped[int] = mapped_column(Integer, default=20)
    mem_limit_mb: Mapped[int] = mapped_column(Integer, default=2304)
    cpu_cores: Mapped[float] = mapped_column(Float, default=2.0)
    gpu_mode: Mapped[str] = mapped_column(String(32), default="guest")

    device_model: Mapped[str] = mapped_column(String(64), default="Pixel 7")
    device_brand: Mapped[str] = mapped_column(String(64), default="google")
    device_serial: Mapped[str] = mapped_column(String(64), default="")
    proxy_url: Mapped[str] = mapped_column(String(256), default="")

    gsf_id: Mapped[str] = mapped_column(String(128), default="")
    magisk_status: Mapped[str] = mapped_column(String(64), default="unknown")
    data_dir: Mapped[str] = mapped_column(String(512), default="")

    group_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("device_groups.id", ondelete="SET NULL"), nullable=True
    )
    group: Mapped[DeviceGroup | None] = relationship(back_populates="phones")

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class Script(Base):
    __tablename__ = "scripts"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(128), index=True)
    description: Mapped[str] = mapped_column(String(512), default="")
    mode: Mapped[str] = mapped_column(String(32), default="python")  # python | shell | visual
    code: Mapped[str] = mapped_column(Text, default="")
    flow_json: Mapped[str] = mapped_column(Text, default="{}")
    tags: Mapped[str] = mapped_column(String(256), default="")
    default_params_json: Mapped[str] = mapped_column(Text, default="{}")
    is_builtin: Mapped[bool] = mapped_column(Boolean, default=False)

    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=utcnow, onupdate=utcnow
    )


class TaskRun(Base):
    __tablename__ = "task_runs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    script_id: Mapped[str | None] = mapped_column(
        String(32), ForeignKey("scripts.id", ondelete="SET NULL"), nullable=True
    )
    script_name: Mapped[str] = mapped_column(String(128), default="")
    script_mode: Mapped[str] = mapped_column(String(32), default="python")
    trigger_type: Mapped[str] = mapped_column(String(32), default="manual")  # manual | schedule
    concurrency: Mapped[int] = mapped_column(Integer, default=3)
    stagger_ms: Mapped[int] = mapped_column(Integer, default=300)
    params_json: Mapped[str] = mapped_column(Text, default="{}")

    status: Mapped[str] = mapped_column(
        String(32), default="pending"
    )  # pending | running | completed | partial | failed | cancelled
    total_devices: Mapped[int] = mapped_column(Integer, default=0)
    succeeded_devices: Mapped[int] = mapped_column(Integer, default=0)
    failed_devices: Mapped[int] = mapped_column(Integer, default=0)

    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    device_runs: Mapped[list[TaskDeviceRun]] = relationship(
        back_populates="task_run", cascade="all, delete-orphan"
    )


class TaskDeviceRun(Base):
    __tablename__ = "task_device_runs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    task_run_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("task_runs.id", ondelete="CASCADE"), index=True
    )
    phone_id: Mapped[str] = mapped_column(String(32), index=True)
    phone_name: Mapped[str] = mapped_column(String(64), default="")
    status: Mapped[str] = mapped_column(
        String(32), default="pending"
    )  # pending | running | succeeded | failed | cancelled
    current_step: Mapped[str] = mapped_column(String(128), default="")
    logs: Mapped[str] = mapped_column(Text, default="")
    screenshots_json: Mapped[str] = mapped_column(Text, default="[]")
    error_message: Mapped[str] = mapped_column(Text, default="")

    started_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    task_run: Mapped[TaskRun] = relationship(back_populates="device_runs")


class ScheduleJob(Base):
    __tablename__ = "schedule_jobs"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    name: Mapped[str] = mapped_column(String(128))
    script_id: Mapped[str] = mapped_column(
        String(32), ForeignKey("scripts.id", ondelete="CASCADE")
    )
    target_phone_ids_json: Mapped[str] = mapped_column(Text, default="[]")
    target_group_id: Mapped[str | None] = mapped_column(String(32), nullable=True)
    cron_expr: Mapped[str] = mapped_column(String(64))  # standard 5-field cron
    params_json: Mapped[str] = mapped_column(Text, default="{}")
    concurrency: Mapped[int] = mapped_column(Integer, default=3)
    stagger_ms: Mapped[int] = mapped_column(Integer, default=500)
    enabled: Mapped[bool] = mapped_column(Boolean, default=True)
    last_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    next_run_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)


class ApkFile(Base):
    __tablename__ = "apk_files"

    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    filename: Mapped[str] = mapped_column(String(256))
    original_name: Mapped[str] = mapped_column(String(256))
    size_bytes: Mapped[int] = mapped_column(Integer, default=0)
    package_name: Mapped[str] = mapped_column(String(256), default="")
    uploaded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow)
