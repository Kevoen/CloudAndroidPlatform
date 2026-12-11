from __future__ import annotations

from typing import Any

from app.drivers.base import BaseDeviceDriver, UiNode
from app.models.tables import CloudPhone
from app.schemas import PhoneStats


class AvdDriver(BaseDeviceDriver):
    """
    Reserved extension point for KVM-backed Android Virtual Device (AVD + rootAVD) hosts.
    Server-side multi-phone deployments should default to RedroidDriver for density and zero-KVM support.
    """

    name = "avd"

    def _unsupported(self) -> Any:
        raise NotImplementedError(
            "AvdDriver 需要宿主机开启 /dev/kvm 并配置 Android SDK AVD；当前服务器端推荐默认使用 RedroidDriver。"
        )

    async def create_instance(self, phone: CloudPhone, auto_start: bool = True) -> dict[str, Any]:
        return self._unsupported()

    async def start_instance(self, phone: CloudPhone) -> dict[str, Any]:
        return self._unsupported()

    async def stop_instance(self, phone: CloudPhone) -> None:
        return self._unsupported()

    async def restart_instance(self, phone: CloudPhone) -> dict[str, Any]:
        return self._unsupported()

    async def delete_instance(self, phone: CloudPhone) -> None:
        return self._unsupported()

    async def clone_instance(
        self, source: CloudPhone, target: CloudPhone, auto_start: bool = False
    ) -> dict[str, Any]:
        return self._unsupported()

    async def reset_data(self, phone: CloudPhone) -> dict[str, Any]:
        return self._unsupported()

    async def sync_status(self, phone: CloudPhone) -> str:
        return "stopped"

    async def get_stats(self, phone: CloudPhone) -> PhoneStats:
        return PhoneStats()

    async def exec_adb_shell(
        self, phone: CloudPhone, command: str, as_root: bool = False, timeout: int = 30
    ) -> tuple[int, str]:
        return self._unsupported()

    async def get_gsf_id(self, phone: CloudPhone) -> str:
        return self._unsupported()

    async def check_magisk(self, phone: CloudPhone) -> str:
        return self._unsupported()

    async def apply_proxy(self, phone: CloudPhone, proxy_url: str) -> None:
        return self._unsupported()

    async def install_apk(self, phone: CloudPhone, apk_path: str) -> str:
        return self._unsupported()

    async def capture_screenshot_jpeg(
        self, phone: CloudPhone, max_width: int | None = None, quality: int = 75
    ) -> bytes:
        return self._unsupported()

    async def get_ui_hierarchy(self, phone: CloudPhone) -> list[UiNode]:
        return self._unsupported()

    async def send_touch(
        self, phone: CloudPhone, action: str, x: int, y: int, pointer_id: int = 0
    ) -> None:
        return self._unsupported()

    async def send_swipe(
        self, phone: CloudPhone, x1: int, y1: int, x2: int, y2: int, duration_ms: int = 300
    ) -> None:
        return self._unsupported()

    async def send_key(self, phone: CloudPhone, key: str) -> None:
        return self._unsupported()

    async def send_text(self, phone: CloudPhone, text: str) -> None:
        return self._unsupported()

    async def send_scroll(
        self, phone: CloudPhone, x: int, y: int, dx: float, dy: float
    ) -> None:
        return self._unsupported()

    async def get_host_info(self) -> dict[str, Any]:
        return {"driver": self.name, "note": "Reserved KVM AVD extension"}
