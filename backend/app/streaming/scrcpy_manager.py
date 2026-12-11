from __future__ import annotations

import asyncio
import logging
import os
import secrets
import socket
import struct
import time
from typing import Any

from fastapi import WebSocket

from app.config import settings
from app.drivers.factory import get_driver
from app.models.tables import CloudPhone
from app.streaming.scrcpy_protocol import (
    ACTION_DOWN,
    ACTION_MOVE,
    ACTION_UP,
    ANDROID_KEYCODES,
    KEY_ACTION_DOWN,
    KEY_ACTION_UP,
    encode_inject_keycode,
    encode_inject_scroll,
    encode_inject_text,
    encode_inject_touch,
    encode_set_clipboard,
    encode_ws_video_frame,
    parse_video_packet_header,
)

logger = logging.getLogger(__name__)


def _recv_exact(sock: socket.socket, n: int) -> bytes:
    buf = bytearray()
    while len(buf) < n:
        chunk = sock.recv(n - len(buf))
        if not chunk:
            raise ConnectionError("scrcpy socket EOF")
        buf.extend(chunk)
    return bytes(buf)


class _ScrcpyControlSession:
    """
    Persistent low-latency control-only connection to a Redroid container via
    scrcpy-server (video=false audio=false control=true) -> ZERO video encoding CPU overhead!
    """

    def __init__(self, phone: CloudPhone) -> None:
        self.phone = phone
        self.scid = secrets.randbelow(0x7FFFFFFF)
        self.sock: socket.socket | None = None
        self._shell_stream = None
        self._lock = asyncio.Lock()
        self.active = False

    async def ensure_connected(self) -> bool:
        if self.active and self.sock is not None:
            return True
        if settings.device_driver != "redroid" or not os.path.exists(settings.scrcpy_server_path):
            return False

        async with self._lock:
            if self.active and self.sock is not None:
                return True
            try:
                await asyncio.to_thread(self._connect_sync)
                self.active = True
                return True
            except Exception as exc:
                logger.warning("Control-only scrcpy connect failed for %s: %s", self.phone.name, exc)
                self.close()
                return False

    def _connect_sync(self) -> None:
        import adbutils

        adb = adbutils.AdbClient(host="127.0.0.1", port=5037)
        serial = f"{self.phone.adb_host}:{self.phone.adb_port}"
        adb.connect(serial, timeout=5.0)
        d = adb.device(serial=serial)

        remote_jar = "/data/local/tmp/scrcpy-server.jar"
        d.sync.push(settings.scrcpy_server_path, remote_jar)

        scid_hex = f"{self.scid:08x}"
        cmd = (
            f"CLASSPATH={remote_jar} app_process / com.genymobile.scrcpy.Server "
            f"{settings.scrcpy_server_version} "
            f"scid={scid_hex} log_level=error tunnel_forward=true "
            f"video=false audio=false control=true cleanup=true send_dummy_byte=true"
        )
        self._shell_stream = d.shell(cmd, stream=True)

        # Wait briefly for scrcpy-server to bind localabstract socket
        sock_name = f"scrcpy_{scid_hex}"
        last_err: Exception | None = None
        for _ in range(25):
            try:
                conn = d.create_connection(adbutils.Network.LOCAL_ABSTRACT, sock_name)
                conn.settimeout(5.0)
                _recv_exact(conn, 1)  # dummy byte
                conn.settimeout(None)
                self.sock = conn
                return
            except Exception as exc:
                last_err = exc
                time.sleep(0.12)
        raise RuntimeError(f"Timed out connecting to {sock_name}: {last_err}")

    async def send_bytes(self, data: bytes) -> bool:
        if not await self.ensure_connected():
            return False
        try:
            await asyncio.to_thread(self.sock.sendall, data)  # type: ignore[arg-type]
            return True
        except Exception as exc:
            logger.warning("scrcpy control send failed for %s: %s", self.phone.name, exc)
            self.close()
            return False

    def close(self) -> None:
        self.active = False
        if self.sock is not None:
            try:
                self.sock.close()
            except Exception:
                pass
            self.sock = None
        if self._shell_stream is not None:
            try:
                self._shell_stream.close()
            except Exception:
                pass
            self._shell_stream = None


class _DeviceStreamSession:
    """
    Shared streaming session for one cloud phone.
    - On Linux Redroid with scrcpy-server.jar: streams real H.264 Annex-B NALs over WebSocket
      AND shares the control socket directly (1 encoder shared across all viewers).
    - On MockDriver or fallback: streams responsive JPEG frames (12-15 FPS) so single-phone
      control & Master Group Control work identically on Windows/local dev!
    """

    def __init__(self, phone: CloudPhone) -> None:
        self.phone = phone
        self.viewers: set[WebSocket] = set()
        self.mode: str = "jpeg"  # "h264" | "jpeg"
        self.video_width: int = phone.width
        self.video_height: int = phone.height
        self._config_packet: bytes | None = None
        self._task: asyncio.Task | None = None
        self._stop_event = asyncio.Event()
        self._control_sock: socket.socket | None = None
        self._video_sock: socket.socket | None = None
        self._shell_stream = None
        self._refresh_event = asyncio.Event()

    async def add_viewer(self, ws: WebSocket) -> None:
        self.viewers.add(ws)
        if self._task is None or self._task.done():
            self._stop_event.clear()
            self._task = asyncio.create_task(self._run_loop())

        await ws.send_json(
            {
                "type": "meta",
                "phone_id": self.phone.id,
                "mode": self.mode,
                "width": self.video_width,
                "height": self.video_height,
            }
        )
        if self.mode == "h264" and self._config_packet:
            await ws.send_bytes(self._config_packet)

    async def remove_viewer(self, ws: WebSocket) -> None:
        self.viewers.discard(ws)
        if not self.viewers:
            self.stop()

    def trigger_refresh(self) -> None:
        self._refresh_event.set()

    def stop(self) -> None:
        self._stop_event.set()
        self._refresh_event.set()
        for s in (self._video_sock, self._control_sock, self._shell_stream):
            if s is not None:
                try:
                    s.close()
                except Exception:
                    pass
        self._video_sock = None
        self._control_sock = None
        self._shell_stream = None

    async def send_control_bytes(self, data: bytes) -> bool:
        if self._control_sock is None:
            return False
        try:
            await asyncio.to_thread(self._control_sock.sendall, data)
            return True
        except Exception:
            return False

    async def _broadcast_bytes(self, payload: bytes) -> None:
        dead: list[WebSocket] = []
        for ws in list(self.viewers):
            try:
                await ws.send_bytes(payload)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.viewers.discard(ws)

    async def _broadcast_meta(self) -> None:
        msg = {
            "type": "meta",
            "phone_id": self.phone.id,
            "mode": self.mode,
            "width": self.video_width,
            "height": self.video_height,
        }
        for ws in list(self.viewers):
            try:
                await ws.send_json(msg)
            except Exception:
                self.viewers.discard(ws)

    async def _run_loop(self) -> None:
        use_scrcpy = (
            settings.device_driver == "redroid"
            and os.path.exists(settings.scrcpy_server_path)
            and bool(self.phone.adb_host)
        )
        if use_scrcpy:
            try:
                await self._run_scrcpy_h264()
                return
            except Exception as exc:
                logger.warning(
                    "H.264 scrcpy failed for %s, falling back to JPEG stream: %s",
                    self.phone.name,
                    exc,
                )
        await self._run_jpeg_fallback()

    async def _run_scrcpy_h264(self) -> None:
        import adbutils

        scid = secrets.randbelow(0x7FFFFFFF)
        scid_hex = f"{scid:08x}"
        loop = asyncio.get_running_loop()

        def _bootstrap() -> tuple[socket.socket, socket.socket, int, int]:
            adb = adbutils.AdbClient(host="127.0.0.1", port=5037)
            serial = f"{self.phone.adb_host}:{self.phone.adb_port}"
            adb.connect(serial, timeout=5.0)
            d = adb.device(serial=serial)
            remote_jar = "/data/local/tmp/scrcpy-server.jar"
            d.sync.push(settings.scrcpy_server_path, remote_jar)

            max_fps = max(10, min(30, self.phone.fps or 20))
            cmd = (
                f"CLASSPATH={remote_jar} app_process / com.genymobile.scrcpy.Server "
                f"{settings.scrcpy_server_version} "
                f"scid={scid_hex} log_level=error tunnel_forward=true "
                f"video=true audio=false control=true max_fps={max_fps} "
                f"video_bit_rate=2000000 send_device_meta=true send_codec_meta=true "
                f"send_frame_meta=true send_dummy_byte=true cleanup=true"
            )
            self._shell_stream = d.shell(cmd, stream=True)
            sock_name = f"scrcpy_{scid_hex}"

            v_sock = None
            for _ in range(30):
                try:
                    v_sock = d.create_connection(adbutils.Network.LOCAL_ABSTRACT, sock_name)
                    break
                except Exception:
                    time.sleep(0.12)
            if v_sock is None:
                raise RuntimeError("Cannot open scrcpy video socket")

            c_sock = d.create_connection(adbutils.Network.LOCAL_ABSTRACT, sock_name)
            _recv_exact(v_sock, 1)  # dummy byte
            _recv_exact(v_sock, 64)  # device name
            codec_meta = _recv_exact(v_sock, 12)
            _codec_id, width, height = struct.unpack(">III", codec_meta)
            return v_sock, c_sock, width, height

        v_sock, c_sock, w, h = await asyncio.to_thread(_bootstrap)
        self._video_sock = v_sock
        self._control_sock = c_sock
        self.mode = "h264"
        self.video_width = w
        self.video_height = h
        await self._broadcast_meta()

        queue: asyncio.Queue[bytes | None] = asyncio.Queue(maxsize=48)

        def _reader_thread() -> None:
            try:
                while not self._stop_event.is_set():
                    hdr = _recv_exact(v_sock, 12)
                    pts, is_cfg, is_kf, size = parse_video_packet_header(hdr)
                    if size <= 0 or size > 8 * 1024 * 1024:
                        continue
                    data = _recv_exact(v_sock, size)
                    flags = (1 if is_cfg else 0) | (2 if is_kf else 0)
                    packet = encode_ws_video_frame(1, flags, pts, data)
                    if is_cfg:
                        self._config_packet = packet
                    if not queue.full():
                        loop.call_soon_threadsafe(queue.put_nowait, packet)
            except Exception:
                pass
            finally:
                loop.call_soon_threadsafe(queue.put_nowait, None)

        reader = asyncio.create_task(asyncio.to_thread(_reader_thread))
        try:
            while not self._stop_event.is_set() and self.viewers:
                pkt = await queue.get()
                if pkt is None:
                    break
                await self._broadcast_bytes(pkt)
        finally:
            self.stop()
            await reader

    async def _run_jpeg_fallback(self) -> None:
        self.mode = "jpeg"
        self.video_width = self.phone.width
        self.video_height = self.phone.height
        await self._broadcast_meta()
        driver = get_driver()
        interval = 1.0 / (12.0 if settings.device_driver == "mock" else 5.0)
        while not self._stop_event.is_set() and self.viewers:
            try:
                jpg = await driver.capture_screenshot_jpeg(self.phone, max_width=540, quality=78)
                pts = int(time.time() * 1_000_000)
                await self._broadcast_bytes(encode_ws_video_frame(2, 2, pts, jpg))
            except Exception as exc:
                logger.debug("JPEG stream capture error for %s: %s", self.phone.name, exc)
            self._refresh_event.clear()
            try:
                await asyncio.wait_for(self._refresh_event.wait(), timeout=interval)
            except asyncio.TimeoutError:
                pass


class ScrcpyManager:
    """Central registry for per-device H.264/JPEG streams and control-only sessions."""

    def __init__(self) -> None:
        self._streams: dict[str, _DeviceStreamSession] = {}
        self._controls: dict[str, _ScrcpyControlSession] = {}

    async def subscribe_stream(self, phone: CloudPhone, ws: WebSocket) -> _DeviceStreamSession:
        session = self._streams.get(phone.id)
        if session is None:
            session = _DeviceStreamSession(phone)
            self._streams[phone.id] = session
        else:
            session.phone = phone
        await session.add_viewer(ws)
        return session

    async def unsubscribe_stream(self, phone_id: str, ws: WebSocket) -> None:
        session = self._streams.get(phone_id)
        if session:
            await session.remove_viewer(ws)
            if not session.viewers:
                self._streams.pop(phone_id, None)

    def notify_activity(self, phone_id: str) -> None:
        session = self._streams.get(phone_id)
        if session:
            session.trigger_refresh()

    def close_device(self, phone_id: str) -> None:
        s = self._streams.pop(phone_id, None)
        if s:
            s.stop()
        c = self._controls.pop(phone_id, None)
        if c:
            c.close()

    async def _send_raw_control(self, phone: CloudPhone, packet: bytes) -> bool:
        # 1. Reuse active video+control session if present
        stream = self._streams.get(phone.id)
        if stream and stream.mode == "h264":
            if await stream.send_control_bytes(packet):
                return True
        # 2. Otherwise use zero-video-overhead control-only scrcpy session
        if settings.device_driver == "redroid":
            ctrl = self._controls.get(phone.id)
            if ctrl is None:
                ctrl = _ScrcpyControlSession(phone)
                self._controls[phone.id] = ctrl
            else:
                ctrl.phone = phone
            return await ctrl.send_bytes(packet)
        return False

    async def inject_touch(
        self, phone: CloudPhone, action: str, x: int, y: int, pointer_id: int = 1
    ) -> None:
        action_map = {"down": ACTION_DOWN, "up": ACTION_UP, "move": ACTION_MOVE}
        if action in action_map:
            pkt = encode_inject_touch(
                action_map[action], x, y, phone.width, phone.height, pointer_id=pointer_id
            )
            if await self._send_raw_control(phone, pkt):
                return
        elif action == "tap":
            down = encode_inject_touch(ACTION_DOWN, x, y, phone.width, phone.height, pointer_id=pointer_id)
            up = encode_inject_touch(ACTION_UP, x, y, phone.width, phone.height, pointer_id=pointer_id)
            if await self._send_raw_control(phone, down):
                await asyncio.sleep(0.03)
                await self._send_raw_control(phone, up)
                return

        await get_driver().send_touch(phone, action, x, y, pointer_id=pointer_id)
        self.notify_activity(phone.id)

    async def inject_key(self, phone: CloudPhone, key: str) -> None:
        code = ANDROID_KEYCODES.get(key.upper())
        if code is not None:
            pkt = encode_inject_keycode(KEY_ACTION_DOWN, code) + encode_inject_keycode(KEY_ACTION_UP, code)
            if await self._send_raw_control(phone, pkt):
                return
        await get_driver().send_key(phone, key)
        self.notify_activity(phone.id)

    async def inject_text(self, phone: CloudPhone, text: str) -> None:
        if not text:
            return
        # Use clipboard+paste for non-ASCII (Chinese/Unicode), direct inject_text for ASCII
        if all(ord(ch) < 128 for ch in text):
            pkt = encode_inject_text(text)
        else:
            pkt = encode_set_clipboard(text, paste=True, sequence=int(time.time() * 1000) & 0x7FFFFFFF)
        if await self._send_raw_control(phone, pkt):
            return
        await get_driver().send_text(phone, text)
        self.notify_activity(phone.id)

    async def inject_scroll(
        self, phone: CloudPhone, x: int, y: int, dx: float, dy: float
    ) -> None:
        pkt = encode_inject_scroll(x, y, phone.width, phone.height, dx, dy)
        if await self._send_raw_control(phone, pkt):
            return
        await get_driver().send_scroll(phone, x, y, dx, dy)
        self.notify_activity(phone.id)


scrcpy_manager = ScrcpyManager()
