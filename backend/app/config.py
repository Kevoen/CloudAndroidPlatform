from __future__ import annotations

import os
from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "CloudAndroid Platform"
    app_version: str = "1.0.0"

    # Auth
    admin_username: str = "admin"
    admin_password: str = "admin123"
    jwt_secret: str = "dev-cloudandroid-secret-change-in-production-32bytes"
    jwt_algorithm: str = "HS256"
    jwt_expire_minutes: int = 1440

    # Database
    database_url: str = f"sqlite+aiosqlite:///{(BASE_DIR / 'data' / 'cloudandroid.db').as_posix()}"

    # Driver mode: "mock" (Windows/local dev) or "redroid" (Linux x86_64 Docker server)
    device_driver: str = "mock"
    docker_network: str = "cloudandroid_net"

    # Storage paths
    # host_data_root is passed to Docker Engine when mounting sibling Redroid /data volumes
    host_data_root: str = ""
    data_root: str = str(BASE_DIR / "data" / "phone_data")
    apks_root: str = str(BASE_DIR / "data" / "apks")
    screenshots_root: str = str(BASE_DIR / "data" / "screenshots")
    scrcpy_server_path: str = str(BASE_DIR / "assets" / "scrcpy-server.jar")
    scrcpy_server_version: str = "2.7"

    # Redroid Image Templates (from heryandp/rooted-android-x86-docker + redroid-script)
    redroid_image_full: str = "redroid/redroid:12.0.0_64only_mindthegapps_ndk_magisk"
    redroid_image_lite: str = "redroid/redroid:12.0.0_64only_ndk_magisk"
    redroid_image_vanilla: str = "redroid/redroid:12.0.0_64only-latest"

    # Defaults tuned for x86_64 no-GPU server running 5-6 concurrent phones
    redroid_default_gpu_mode: str = "guest"
    redroid_default_width: int = 720
    redroid_default_height: int = 1280
    redroid_default_dpi: int = 320
    redroid_default_fps: int = 20
    redroid_default_mem_mb: int = 2304
    redroid_default_cpu_cores: float = 2.0

    # Multi-screen wall defaults
    wall_default_fps: float = 2.0
    wall_thumb_width: int = 360

    # CORS
    cors_origins: str = "*"

    def ensure_dirs(self) -> None:
        builtin_scrcpy = "/app/builtin_assets/scrcpy-server.jar"
        if not os.path.exists(self.scrcpy_server_path) and os.path.exists(builtin_scrcpy):
            self.scrcpy_server_path = builtin_scrcpy
        for p in [
            Path(self.data_root),
            Path(self.apks_root),
            Path(self.screenshots_root),
            Path(self.scrcpy_server_path).parent,
            BASE_DIR / "data",
        ]:
            p.mkdir(parents=True, exist_ok=True)

    @property
    def effective_host_data_root(self) -> str:
        return self.host_data_root.strip() or os.path.abspath(self.data_root)

    def resolve_image(self, variant: str, custom_image: str | None = None) -> str:
        if custom_image:
            return custom_image
        mapping = {
            "full": self.redroid_image_full,
            "lite": self.redroid_image_lite,
            "vanilla": self.redroid_image_vanilla,
        }
        return mapping.get(variant, self.redroid_image_full)


settings = Settings()
settings.ensure_dirs()
