from __future__ import annotations

from abc import ABC, abstractmethod
from dataclasses import dataclass
from typing import Any

from app.models.tables import CloudPhone
from app.schemas import PhoneStats


@dataclass
class UiNode:
    text: str
    resource_id: str
    class_name: str
    bounds: tuple[int, int, int, int]  # (x1, y1, x2, y2)
    clickable: bool = True

    @property
    def center(self) -> tuple[int, int]:
        x1, y1, x2, y2 = self.bounds
        return ((x1 + x2) // 2, (y1 + y2) // 2)

    def to_dict(self) -> dict[str, Any]:
        cx, cy = self.center
        return {
            "text": self.text,
            "resource_id": self.resource_id,
            "class_name": self.class_name,
            "bounds": list(self.bounds),
            "center": [cx, cy],
            "clickable": self.clickable,
        }


class BaseDeviceDriver(ABC):
    name: str = "base"

    @abstractmethod
    async def create_instance(self, phone: CloudPhone, auto_start: bool = True) -> dict[str, Any]:
        """Provision container/VM and return updated fields (container_id, adb_host, status, data_dir...)."""

    @abstractmethod
    async def start_instance(self, phone: CloudPhone) -> dict[str, Any]:
        """Start an existing stopped instance."""

    @abstractmethod
    async def stop_instance(self, phone: CloudPhone) -> None:
        """Stop a running instance."""

    @abstractmethod
    async def restart_instance(self, phone: CloudPhone) -> dict[str, Any]:
        """Restart an instance."""

    @abstractmethod
    async def delete_instance(self, phone: CloudPhone) -> None:
        """Delete instance container/VM and persistent data."""

    @abstractmethod
    async def clone_instance(
        self, source: CloudPhone, target: CloudPhone, auto_start: bool = False
    ) -> dict[str, Any]:
        """Clone persistent /data from source to target and create new instance."""

    @abstractmethod
    async def reset_data(self, phone: CloudPhone) -> dict[str, Any]:
        """Wipe /data and recreate fresh Android storage."""

    @abstractmethod
    async def sync_status(self, phone: CloudPhone) -> str:
        """Return live status ('running'|'stopped'|'error')."""

    @abstractmethod
    async def get_stats(self, phone: CloudPhone) -> PhoneStats:
        """Return live CPU/memory metrics for this phone."""

    @abstractmethod
    async def exec_adb_shell(
        self, phone: CloudPhone, command: str, as_root: bool = False, timeout: int = 30
    ) -> tuple[int, str]:
        """Execute shell command on device and return (exit_code, output)."""

    @abstractmethod
    async def get_gsf_id(self, phone: CloudPhone) -> str:
        """Retrieve Google Services Framework Android ID for Play Protect certification."""

    @abstractmethod
    async def check_magisk(self, phone: CloudPhone) -> str:
        """Return Magisk / su version string."""

    @abstractmethod
    async def apply_proxy(self, phone: CloudPhone, proxy_url: str) -> None:
        """Configure or clear global HTTP proxy on the phone."""

    @abstractmethod
    async def install_apk(self, phone: CloudPhone, apk_path: str) -> str:
        """Install an APK onto the phone."""

    @abstractmethod
    async def capture_screenshot_jpeg(
        self, phone: CloudPhone, max_width: int | None = None, quality: int = 75
    ) -> bytes:
        """Capture current phone display as JPEG bytes."""

    @abstractmethod
    async def get_ui_hierarchy(self, phone: CloudPhone) -> list[UiNode]:
        """Return clickable/visible UI nodes on current screen."""

    @abstractmethod
    async def send_touch(
        self,
        phone: CloudPhone,
        action: str,  # down | move | up | tap
        x: int,
        y: int,
        pointer_id: int = 0,
    ) -> None:
        """Inject touch event."""

    @abstractmethod
    async def send_swipe(
        self, phone: CloudPhone, x1: int, y1: int, x2: int, y2: int, duration_ms: int = 300
    ) -> None:
        """Inject swipe gesture."""

    @abstractmethod
    async def send_key(self, phone: CloudPhone, key: str) -> None:
        """Inject Android key event (HOME, BACK, APP_SWITCH, POWER, VOLUME_UP, VOLUME_DOWN, ENTER, DEL...)."""

    @abstractmethod
    async def send_text(self, phone: CloudPhone, text: str) -> None:
        """Inject text input into focused field."""

    @abstractmethod
    async def send_scroll(
        self, phone: CloudPhone, x: int, y: int, dx: float, dy: float
    ) -> None:
        """Inject scroll wheel event."""

    @abstractmethod
    async def get_host_info(self) -> dict[str, Any]:
        """Return host server capabilities (CPU, RAM, disk, binderfs, KVM, GPU, Docker images)."""

    async def start_app(self, phone: CloudPhone, package_name: str) -> str:
        _, out = await self.exec_adb_shell(
            phone, f"monkey -p {package_name} -c android.intent.category.LAUNCHER 1"
        )
        return out

    async def stop_app(self, phone: CloudPhone, package_name: str) -> str:
        _, out = await self.exec_adb_shell(phone, f"am force-stop {package_name}")
        return out

    async def clear_app_data(self, phone: CloudPhone, package_name: str) -> str:
        _, out = await self.exec_adb_shell(phone, f"pm clear {package_name}")
        return out
