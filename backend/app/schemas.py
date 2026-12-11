from __future__ import annotations

from datetime import datetime
from typing import Any
from pydantic import BaseModel, Field


# --- Auth ---
class LoginRequest(BaseModel):
    username: str
    password: str


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: UserOut


class UserOut(BaseModel):
    id: str
    username: str
    role: str
    is_active: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class UserCreateRequest(BaseModel):
    username: str = Field(min_length=3, max_length=64)
    password: str = Field(min_length=6, max_length=128)
    role: str = Field(default="operator", pattern="^(admin|operator)$")


class ChangePasswordRequest(BaseModel):
    old_password: str
    new_password: str = Field(min_length=6, max_length=128)


# --- Groups ---
class DeviceGroupCreate(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    description: str = ""
    color: str = "#3b82f6"


class DeviceGroupOut(BaseModel):
    id: str
    name: str
    description: str
    color: str
    created_at: datetime
    phone_count: int = 0

    model_config = {"from_attributes": True}


# --- Cloud Phones ---
class PhoneCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=64)
    image_variant: str = Field(default="full", pattern="^(full|lite|vanilla|custom)$")
    custom_image: str | None = None
    width: int = Field(default=720, ge=360, le=2160)
    height: int = Field(default=1280, ge=640, le=3840)
    dpi: int = Field(default=320, ge=120, le=640)
    fps: int = Field(default=20, ge=5, le=60)
    mem_limit_mb: int = Field(default=2304, ge=1024, le=16384)
    cpu_cores: float = Field(default=2.0, ge=0.5, le=16.0)
    gpu_mode: str = Field(default="guest", pattern="^(guest|host|auto)$")
    device_model: str = "Pixel 7"
    device_brand: str = "google"
    device_serial: str = ""
    proxy_url: str = ""
    group_id: str | None = None
    auto_start: bool = True


class PhoneBatchCreateRequest(BaseModel):
    prefix: str = Field(default="phone", min_length=1, max_length=40)
    count: int = Field(default=2, ge=1, le=12)
    image_variant: str = Field(default="full", pattern="^(full|lite|vanilla|custom)$")
    custom_image: str | None = None
    width: int = Field(default=720, ge=360, le=2160)
    height: int = Field(default=1280, ge=640, le=3840)
    dpi: int = Field(default=320, ge=120, le=640)
    fps: int = Field(default=20, ge=5, le=60)
    mem_limit_mb: int = Field(default=2304, ge=1024, le=16384)
    cpu_cores: float = Field(default=2.0, ge=0.5, le=16.0)
    gpu_mode: str = Field(default="guest", pattern="^(guest|host|auto)$")
    device_model: str = "Pixel 7"
    device_brand: str = "google"
    group_id: str | None = None
    auto_start: bool = True


class PhoneUpdateRequest(BaseModel):
    name: str | None = None
    group_id: str | None = None
    proxy_url: str | None = None
    mem_limit_mb: int | None = None
    cpu_cores: float | None = None
    fps: int | None = None


class PhoneCloneRequest(BaseModel):
    new_name: str = Field(min_length=1, max_length=64)
    auto_start: bool = False


class PhoneShellRequest(BaseModel):
    command: str = Field(min_length=1)
    as_root: bool = False
    timeout: int = Field(default=30, ge=1, le=300)


class PhoneStats(BaseModel):
    cpu_percent: float = 0.0
    mem_usage_mb: float = 0.0
    mem_limit_mb: float = 0.0
    mem_percent: float = 0.0
    uptime_seconds: int = 0


class PhoneOut(BaseModel):
    id: str
    name: str
    driver: str
    image_variant: str
    image_name: str
    container_id: str
    container_name: str
    adb_host: str
    adb_port: int
    status: str
    width: int
    height: int
    dpi: int
    fps: int
    mem_limit_mb: int
    cpu_cores: float
    gpu_mode: str
    device_model: str
    device_brand: str
    device_serial: str
    proxy_url: str
    gsf_id: str
    magisk_status: str
    group_id: str | None
    created_at: datetime
    updated_at: datetime
    stats: PhoneStats | None = None

    model_config = {"from_attributes": True}


class BatchInstallRequest(BaseModel):
    apk_id: str
    phone_ids: list[str]


class BatchActionRequest(BaseModel):
    phone_ids: list[str]
    action: str = Field(pattern="^(start|stop|restart|delete)$")


# --- Scripts ---
class ScriptCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    description: str = ""
    mode: str = Field(default="python", pattern="^(python|shell|visual)$")
    code: str = ""
    flow_json: dict[str, Any] = Field(default_factory=dict)
    tags: str = ""
    default_params: dict[str, Any] = Field(default_factory=dict)


class ScriptUpdateRequest(BaseModel):
    name: str | None = None
    description: str | None = None
    mode: str | None = Field(default=None, pattern="^(python|shell|visual)$")
    code: str | None = None
    flow_json: dict[str, Any] | None = None
    tags: str | None = None
    default_params: dict[str, Any] | None = None


class ScriptOut(BaseModel):
    id: str
    name: str
    description: str
    mode: str
    code: str
    flow_json: dict[str, Any]
    tags: str
    default_params: dict[str, Any]
    is_builtin: bool
    created_at: datetime
    updated_at: datetime


class ScriptRunRequest(BaseModel):
    phone_ids: list[str] = Field(default_factory=list)
    group_id: str | None = None
    params: dict[str, Any] = Field(default_factory=dict)
    concurrency: int = Field(default=3, ge=1, le=20)
    stagger_ms: int = Field(default=300, ge=0, le=30000)


class AdhocRunRequest(BaseModel):
    name: str = "临时调试运行"
    mode: str = Field(default="python", pattern="^(python|shell|visual)$")
    code: str = ""
    flow_json: dict[str, Any] = Field(default_factory=dict)
    phone_ids: list[str] = Field(min_length=1)
    params: dict[str, Any] = Field(default_factory=dict)
    concurrency: int = Field(default=3, ge=1, le=20)
    stagger_ms: int = Field(default=200, ge=0, le=30000)


class TaskDeviceRunOut(BaseModel):
    id: str
    task_run_id: str
    phone_id: str
    phone_name: str
    status: str
    current_step: str
    logs: str
    screenshots: list[str]
    error_message: str
    started_at: datetime | None
    finished_at: datetime | None


class TaskRunOut(BaseModel):
    id: str
    script_id: str | None
    script_name: str
    script_mode: str
    trigger_type: str
    concurrency: int
    stagger_ms: int
    params: dict[str, Any]
    status: str
    total_devices: int
    succeeded_devices: int
    failed_devices: int
    started_at: datetime
    finished_at: datetime | None
    device_runs: list[TaskDeviceRunOut] = Field(default_factory=list)


# --- Schedules ---
class ScheduleCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=128)
    script_id: str
    target_phone_ids: list[str] = Field(default_factory=list)
    target_group_id: str | None = None
    cron_expr: str = Field(min_length=5, max_length=64)
    params: dict[str, Any] = Field(default_factory=dict)
    concurrency: int = Field(default=3, ge=1, le=20)
    stagger_ms: int = Field(default=500, ge=0, le=30000)
    enabled: bool = True


class ScheduleUpdateRequest(BaseModel):
    name: str | None = None
    cron_expr: str | None = None
    target_phone_ids: list[str] | None = None
    target_group_id: str | None = None
    params: dict[str, Any] | None = None
    concurrency: int | None = None
    stagger_ms: int | None = None
    enabled: bool | None = None


class ScheduleOut(BaseModel):
    id: str
    name: str
    script_id: str
    script_name: str = ""
    target_phone_ids: list[str]
    target_group_id: str | None
    cron_expr: str
    params: dict[str, Any]
    concurrency: int
    stagger_ms: int
    enabled: bool
    last_run_at: datetime | None
    next_run_at: datetime | None
    created_at: datetime


# --- APK ---
class ApkOut(BaseModel):
    id: str
    filename: str
    original_name: str
    size_bytes: int
    package_name: str
    uploaded_at: datetime

    model_config = {"from_attributes": True}
