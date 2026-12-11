from __future__ import annotations

import asyncio
import secrets
import threading
import time
from pathlib import Path
from typing import Any, Callable

from app.config import settings
from app.drivers.base import UiNode
from app.drivers.factory import get_driver
from app.models.tables import CloudPhone
from app.streaming.preview_broadcaster import preview_broadcaster
from app.streaming.scrcpy_manager import scrcpy_manager


class ScriptCancelledError(Exception):
    pass


class DeviceScriptContext:
    """
    Synchronous-friendly automation context injected as `ctx` into user Python scripts
    and also used internally by the Visual Flow Runner.
    Bridges calls onto the main FastAPI asyncio loop so both RedroidDriver and MockDriver
    work identically and support instant cancellation & live logging.
    """

    def __init__(
        self,
        phone: CloudPhone,
        loop: asyncio.AbstractEventLoop,
        params: dict[str, Any],
        on_log: Callable[[str], None],
        on_screenshot: Callable[[str], None],
        cancel_event: threading.Event,
    ) -> None:
        self.phone = phone
        self.phone_id = phone.id
        self.phone_name = phone.name
        self.width = phone.width
        self.height = phone.height
        self.params = params
        self._loop = loop
        self._on_log = on_log
        self._on_screenshot = on_screenshot
        self._cancel = cancel_event
        self._u2_device = None

    def _check_cancel(self) -> None:
        if self._cancel.is_set():
            raise ScriptCancelledError("任务已被手动取消")

    def _run(self, coro, timeout: float = 60.0):
        self._check_cancel()
        fut = asyncio.run_coroutine_threadsafe(coro, self._loop)
        return fut.result(timeout=timeout)

    def log(self, message: str) -> None:
        self._on_log(str(message))

    def sleep(self, seconds: float) -> None:
        deadline = time.time() + max(0.0, float(seconds))
        while time.time() < deadline:
            self._check_cancel()
            time.sleep(min(0.15, max(0.01, deadline - time.time())))

    @property
    def u2(self):
        """Lazy access to raw uiautomator2 device on real Redroid containers."""
        if self._u2_device is None and settings.device_driver == "redroid":
            import uiautomator2 as u2

            self._u2_device = u2.connect(f"{self.phone.adb_host}:{self.phone.adb_port}")
        return self._u2_device

    def shell(self, command: str, timeout: int = 30) -> str:
        code, out = self._run(
            get_driver().exec_adb_shell(self.phone, command, as_root=False, timeout=timeout),
            timeout=timeout + 5,
        )
        if code != 0:
            self.log(f"[WARN] shell exit={code}: {out.strip()}")
        return out

    def su(self, command: str, timeout: int = 30) -> str:
        code, out = self._run(
            get_driver().exec_adb_shell(self.phone, command, as_root=True, timeout=timeout),
            timeout=timeout + 5,
        )
        if code != 0:
            self.log(f"[WARN] su exit={code}: {out.strip()}")
        return out

    def get_gsf_id(self) -> str:
        return self._run(get_driver().get_gsf_id(self.phone), timeout=20)

    def check_magisk(self) -> str:
        return self._run(get_driver().check_magisk(self.phone), timeout=15)

    def click(self, x: float, y: float) -> None:
        px = int(x * self.width) if 0.0 < x <= 1.0 else int(x)
        py = int(y * self.height) if 0.0 < y <= 1.0 else int(y)
        self._run(scrcpy_manager.inject_touch(self.phone, "tap", px, py))
        preview_broadcaster.request_immediate_refresh([self.phone.id])

    def swipe(self, x1: float, y1: float, x2: float, y2: float, duration_ms: int = 300) -> None:
        px1 = int(x1 * self.width) if 0.0 < x1 <= 1.0 else int(x1)
        py1 = int(y1 * self.height) if 0.0 < y1 <= 1.0 else int(y1)
        px2 = int(x2 * self.width) if 0.0 < x2 <= 1.0 else int(x2)
        py2 = int(y2 * self.height) if 0.0 < y2 <= 1.0 else int(y2)
        self._run(get_driver().send_swipe(self.phone, px1, py1, px2, py2, duration_ms=duration_ms))
        preview_broadcaster.request_immediate_refresh([self.phone.id])

    def keyevent(self, key: str) -> None:
        self._run(scrcpy_manager.inject_key(self.phone, key))
        preview_broadcaster.request_immediate_refresh([self.phone.id])

    def input_text(self, text: str) -> None:
        self._run(scrcpy_manager.inject_text(self.phone, text))
        preview_broadcaster.request_immediate_refresh([self.phone.id])

    def start_app(self, package_name: str) -> str:
        out = self._run(get_driver().start_app(self.phone, package_name))
        preview_broadcaster.request_immediate_refresh([self.phone.id])
        return out

    def stop_app(self, package_name: str) -> str:
        out = self._run(get_driver().stop_app(self.phone, package_name))
        preview_broadcaster.request_immediate_refresh([self.phone.id])
        return out

    def clear_app(self, package_name: str) -> str:
        return self._run(get_driver().clear_app_data(self.phone, package_name))

    def ui_nodes(self) -> list[UiNode]:
        return self._run(get_driver().get_ui_hierarchy(self.phone), timeout=20)

    def find_text(self, text: str, exact: bool = False) -> UiNode | None:
        for node in self.ui_nodes():
            if exact:
                if node.text == text:
                    return node
            else:
                if text and text in node.text:
                    return node
        return None

    def find_id(self, resource_id: str) -> UiNode | None:
        for node in self.ui_nodes():
            if resource_id and resource_id in node.resource_id:
                return node
        return None

    def text_exists(self, text: str, exact: bool = False) -> bool:
        return self.find_text(text, exact=exact) is not None

    def wait_text(self, text: str, timeout: float = 10.0, exact: bool = False) -> bool:
        deadline = time.time() + max(0.2, float(timeout))
        while time.time() < deadline:
            self._check_cancel()
            if self.find_text(text, exact=exact) is not None:
                return True
            self.sleep(0.4)
        return False

    def click_text(self, text: str, timeout: float = 5.0, exact: bool = False) -> bool:
        deadline = time.time() + max(0.2, float(timeout))
        while time.time() < deadline:
            self._check_cancel()
            node = self.find_text(text, exact=exact)
            if node is not None:
                cx, cy = node.center
                self.click(cx, cy)
                return True
            self.sleep(0.4)
        return False

    def click_id(self, resource_id: str, timeout: float = 5.0) -> bool:
        deadline = time.time() + max(0.2, float(timeout))
        while time.time() < deadline:
            self._check_cancel()
            node = self.find_id(resource_id)
            if node is not None:
                cx, cy = node.center
                self.click(cx, cy)
                return True
            self.sleep(0.4)
        return False

    def screenshot(self, label: str = "capture") -> str:
        jpg = self._run(
            get_driver().capture_screenshot_jpeg(self.phone, max_width=540, quality=80),
            timeout=20,
        )
        safe_label = "".join(c if c.isalnum() or c in "-_" else "_" for c in label)[:32] or "cap"
        fname = f"{self.phone.id}_{int(time.time())}_{safe_label}_{secrets.token_hex(3)}.jpg"
        out_path = Path(settings.screenshots_root) / fname
        out_path.parent.mkdir(parents=True, exist_ok=True)
        out_path.write_bytes(jpg)
        url = f"/screenshots/{fname}"
        self._on_screenshot(url)
        return url
