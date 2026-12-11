from __future__ import annotations

import asyncio
import io
import os
import platform
import re
import secrets
import shutil
import xml.etree.ElementTree as ET
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import psutil
from PIL import Image

from app.config import settings
from app.drivers.base import BaseDeviceDriver, UiNode
from app.models.tables import CloudPhone
from app.schemas import PhoneStats

KEYCODE_MAP: dict[str, int] = {
    "HOME": 3,
    "BACK": 4,
    "CALL": 5,
    "ENDCALL": 6,
    "UP": 19,
    "DOWN": 20,
    "LEFT": 21,
    "RIGHT": 22,
    "CENTER": 23,
    "VOLUME_UP": 24,
    "VOLUME_DOWN": 25,
    "POWER": 26,
    "CAMERA": 27,
    "CLEAR": 28,
    "TAB": 61,
    "SPACE": 62,
    "ENTER": 66,
    "DEL": 67,
    "BACKSPACE": 67,
    "MENU": 82,
    "SEARCH": 84,
    "APP_SWITCH": 187,
    "RECENT": 187,
    "WAKEUP": 224,
}


class RedroidDriver(BaseDeviceDriver):
    """Production Docker SDK + ADB driver for multi-instance Redroid on x86_64 Linux."""

    name = "redroid"

    def __init__(self) -> None:
        self._docker_client = None
        self._adb_client = None
        # Track active swipe/touch gestures when falling back to ADB input
        self._active_touches: dict[str, tuple[int, int, float]] = {}

    def _docker(self):
        if self._docker_client is None:
            import docker

            self._docker_client = docker.from_env()
        return self._docker_client

    def _adb(self):
        if self._adb_client is None:
            import adbutils

            self._adb_client = adbutils.AdbClient(host="127.0.0.1", port=5037)
        return self._adb_client

    def _ensure_network(self) -> None:
        client = self._docker()
        try:
            client.networks.get(settings.docker_network)
        except Exception:
            client.networks.create(settings.docker_network, driver="bridge")

    def _ensure_image(self, image_name: str) -> None:
        import docker.errors

        client = self._docker()
        try:
            client.images.get(image_name)
            return
        except docker.errors.ImageNotFound:
            pass

        for chunk in client.api.pull(image_name, stream=True, decode=True):
            if "error" in chunk or "errorDetail" in chunk:
                err = chunk.get("error") or chunk.get("errorDetail", {}).get("message", "unknown error")
                raise RuntimeError(f"拉取 Redroid 镜像 {image_name} 失败: {err}")

    def _build_redroid_command(self, phone: CloudPhone) -> list[str]:
        cmd = [
            f"androidboot.redroid_gpu_mode={phone.gpu_mode or settings.redroid_default_gpu_mode}",
            f"androidboot.redroid_width={phone.width}",
            f"androidboot.redroid_height={phone.height}",
            f"androidboot.redroid_dpi={phone.dpi}",
            f"androidboot.redroid_fps={phone.fps}",
            "androidboot.use_memfd=true",
            "ro.product.cpu.abilist=x86_64,arm64-v8a",
            "ro.product.cpu.abilist64=x86_64,arm64-v8a",
            "ro.dalvik.vm.isa.arm64=x86_64",
            "ro.enable.native.bridge.exec=1",
            "ro.vendor.enable.native.bridge.exec=1",
            "ro.vendor.enable.native.bridge.exec64=1",
            "ro.dalvik.vm.native.bridge=libndk_translation.so",
            "ro.ndk_translation.version=0.2.3",
        ]
        if phone.device_model:
            cmd.append(f"ro.product.model={phone.device_model}")
        if phone.device_brand:
            cmd.append(f"ro.product.brand={phone.device_brand}")
            cmd.append(f"ro.product.manufacturer={phone.device_brand}")
        if phone.device_serial:
            cmd.append(f"ro.serialno={phone.device_serial}")
        return cmd

    def _resolve_container_ip(self, container) -> str:
        container.reload()
        nets = container.attrs.get("NetworkSettings", {}).get("Networks", {})
        if settings.docker_network in nets:
            ip = nets[settings.docker_network].get("IPAddress", "")
            if ip:
                return ip
        for net_info in nets.values():
            if net_info.get("IPAddress"):
                return net_info["IPAddress"]
        return container.name

    def _get_adb_device(self, phone: CloudPhone):
        if not phone.adb_host:
            raise RuntimeError(f"云手机 {phone.name} 未分配 ADB 地址")
        serial = f"{phone.adb_host}:{phone.adb_port}"
        adb = self._adb()
        try:
            adb.connect(serial, timeout=5.0)
        except Exception:
            pass
        return adb.device(serial=serial)

    def _container_data_dir(self, phone_id: str) -> tuple[Path, str]:
        local_dir = Path(settings.data_root) / phone_id
        local_dir.mkdir(parents=True, exist_ok=True)
        host_dir = os.path.join(settings.effective_host_data_root, phone_id)
        return local_dir, host_dir

    async def create_instance(self, phone: CloudPhone, auto_start: bool = True) -> dict[str, Any]:
        def _create() -> dict[str, Any]:
            self._ensure_network()
            self._ensure_image(phone.image_name)
            client = self._docker()
            local_dir, host_dir = self._container_data_dir(phone.id)
            container_name = f"cloudandroid-{phone.id}"
            serial = phone.device_serial or f"CA12{secrets.token_hex(4).upper()}"
            phone.device_serial = serial

            # Clean up stale container with same name if any
            try:
                old = client.containers.get(container_name)
                old.remove(force=True)
            except Exception:
                pass

            container = client.containers.create(
                image=phone.image_name,
                name=container_name,
                privileged=True,
                detach=True,
                restart_policy={"Name": "unless-stopped"},
                mem_limit=f"{phone.mem_limit_mb}m",
                memswap_limit=f"{phone.mem_limit_mb + 1024}m",
                nano_cpus=int(phone.cpu_cores * 1_000_000_000),
                network=settings.docker_network,
                volumes={host_dir: {"bind": "/data", "mode": "rw"}},
                command=self._build_redroid_command(phone),
                labels={
                    "cloudandroid.managed": "true",
                    "cloudandroid.phone_id": phone.id,
                    "cloudandroid.name": phone.name,
                },
            )
            status = "stopped"
            ip = ""
            if auto_start:
                container.start()
                ip = self._resolve_container_ip(container)
                status = "running"

            return {
                "container_id": container.id,
                "container_name": container_name,
                "adb_host": ip,
                "adb_port": 5555,
                "status": status,
                "device_serial": serial,
                "data_dir": str(local_dir),
            }

        result = await asyncio.to_thread(_create)
        if auto_start and phone.proxy_url:
            asyncio.create_task(self._apply_proxy_delayed(phone, phone.proxy_url))
        return result

    async def _apply_proxy_delayed(self, phone: CloudPhone, proxy_url: str) -> None:
        await asyncio.sleep(15)
        try:
            await self.apply_proxy(phone, proxy_url)
        except Exception:
            pass

    async def start_instance(self, phone: CloudPhone) -> dict[str, Any]:
        def _start() -> dict[str, Any]:
            client = self._docker()
            c = client.containers.get(phone.container_id or phone.container_name)
            c.start()
            ip = self._resolve_container_ip(c)
            return {"status": "running", "adb_host": ip, "container_id": c.id}

        return await asyncio.to_thread(_start)

    async def stop_instance(self, phone: CloudPhone) -> None:
        def _stop() -> None:
            client = self._docker()
            try:
                c = client.containers.get(phone.container_id or phone.container_name)
                c.stop(timeout=15)
            except Exception:
                pass

        await asyncio.to_thread(_stop)

    async def restart_instance(self, phone: CloudPhone) -> dict[str, Any]:
        def _restart() -> dict[str, Any]:
            client = self._docker()
            c = client.containers.get(phone.container_id or phone.container_name)
            c.restart(timeout=15)
            ip = self._resolve_container_ip(c)
            return {"status": "running", "adb_host": ip}

        return await asyncio.to_thread(_restart)

    async def delete_instance(self, phone: CloudPhone) -> None:
        def _delete() -> None:
            client = self._docker()
            try:
                c = client.containers.get(phone.container_id or phone.container_name)
                c.remove(force=True)
            except Exception:
                pass
            local_dir = Path(settings.data_root) / phone.id
            if local_dir.exists():
                shutil.rmtree(local_dir, ignore_errors=True)

        await asyncio.to_thread(_delete)

    async def clone_instance(
        self, source: CloudPhone, target: CloudPhone, auto_start: bool = False
    ) -> dict[str, Any]:
        def _copy_data() -> None:
            src_dir = Path(settings.data_root) / source.id
            dst_dir = Path(settings.data_root) / target.id
            if dst_dir.exists():
                shutil.rmtree(dst_dir, ignore_errors=True)
            if src_dir.exists():
                shutil.copytree(src_dir, dst_dir, symlinks=True, ignore_dangling_symlinks=True)
            else:
                dst_dir.mkdir(parents=True, exist_ok=True)

        was_running = source.status == "running"
        if was_running:
            await self.stop_instance(source)
        try:
            await asyncio.to_thread(_copy_data)
        finally:
            if was_running:
                await self.start_instance(source)
        return await self.create_instance(target, auto_start=auto_start)

    async def reset_data(self, phone: CloudPhone) -> dict[str, Any]:
        was_running = phone.status == "running"
        await self.delete_instance(phone)
        return await self.create_instance(phone, auto_start=was_running)

    async def sync_status(self, phone: CloudPhone) -> str:
        def _sync() -> str:
            try:
                client = self._docker()
                c = client.containers.get(phone.container_id or phone.container_name)
                c.reload()
                if c.status == "running":
                    return "running"
                if c.status in ("exited", "created", "paused"):
                    return "stopped"
                return "error"
            except Exception:
                return "stopped"

        return await asyncio.to_thread(_sync)

    async def get_stats(self, phone: CloudPhone) -> PhoneStats:
        if phone.status != "running":
            return PhoneStats(mem_limit_mb=float(phone.mem_limit_mb))

        def _stats() -> PhoneStats:
            try:
                client = self._docker()
                c = client.containers.get(phone.container_id or phone.container_name)
                raw = c.stats(stream=False)
                cpu_delta = (
                    raw["cpu_stats"]["cpu_usage"]["total_usage"]
                    - raw["precpu_stats"]["cpu_usage"]["total_usage"]
                )
                sys_delta = raw["cpu_stats"].get("system_cpu_usage", 0) - raw["precpu_stats"].get(
                    "system_cpu_usage", 0
                )
                online_cpus = raw["cpu_stats"].get("online_cpus") or len(
                    raw["cpu_stats"]["cpu_usage"].get("percpu_usage", [1])
                )
                cpu_pct = (cpu_delta / sys_delta) * online_cpus * 100.0 if sys_delta > 0 else 0.0
                mem_usage = raw["memory_stats"].get("usage", 0) / (1024 * 1024)
                mem_limit = raw["memory_stats"].get("limit", phone.mem_limit_mb * 1024 * 1024) / (
                    1024 * 1024
                )
                started_str = c.attrs.get("State", {}).get("StartedAt", "")
                uptime = 0
                if started_str:
                    try:
                        ts = datetime.fromisoformat(started_str.replace("Z", "+00:00"))
                        uptime = max(0, int((datetime.now(timezone.utc) - ts).total_seconds()))
                    except Exception:
                        pass
                return PhoneStats(
                    cpu_percent=round(cpu_pct, 1),
                    mem_usage_mb=round(mem_usage, 1),
                    mem_limit_mb=round(mem_limit, 1),
                    mem_percent=round((mem_usage / mem_limit) * 100.0, 1) if mem_limit > 0 else 0.0,
                    uptime_seconds=uptime,
                )
            except Exception:
                return PhoneStats(mem_limit_mb=float(phone.mem_limit_mb))

        return await asyncio.to_thread(_stats)

    async def exec_adb_shell(
        self, phone: CloudPhone, command: str, as_root: bool = False, timeout: int = 30
    ) -> tuple[int, str]:
        def _exec() -> tuple[int, str]:
            d = self._get_adb_device(phone)
            cmd = f"su -c {self._shell_quote(command)}" if as_root else command
            output = d.shell(cmd, timeout=timeout)
            return 0, str(output or "")

        try:
            return await asyncio.to_thread(_exec)
        except Exception as exc:
            return 1, f"ADB 执行失败: {exc}"

    @staticmethod
    def _shell_quote(text: str) -> str:
        return "'" + text.replace("'", "'\\''") + "'"

    async def get_gsf_id(self, phone: CloudPhone) -> str:
        cmd = (
            "sqlite3 /data/data/com.google.android.gsf/databases/gservices.db "
            "\"select value from main where name = 'android_id';\" 2>/dev/null || "
            "content query --uri content://com.google.android.gsf.gservices "
            "--projection value --where \"name='android_id'\" 2>/dev/null"
        )
        code, out = await self.exec_adb_shell(phone, cmd, as_root=True, timeout=15)
        if code != 0:
            return ""
        match = re.search(r"(\d{15,22})", out)
        return match.group(1) if match else out.strip()

    async def check_magisk(self, phone: CloudPhone) -> str:
        code, out = await self.exec_adb_shell(phone, "su -v 2>/dev/null || magisk -v 2>/dev/null", timeout=10)
        if code == 0 and out.strip():
            return out.strip().splitlines()[0]
        return "not_detected"

    async def apply_proxy(self, phone: CloudPhone, proxy_url: str) -> None:
        cleaned = proxy_url.strip()
        if not cleaned:
            await self.exec_adb_shell(phone, "settings put global http_proxy :0", as_root=True)
        else:
            cleaned = re.sub(r"^https?://", "", cleaned)
            await self.exec_adb_shell(
                phone, f"settings put global http_proxy {cleaned}", as_root=True
            )

    async def install_apk(self, phone: CloudPhone, apk_path: str) -> str:
        def _install() -> str:
            d = self._get_adb_device(phone)
            d.install(apk_path, nolaunch=True, uninstall=False)
            return "Success"

        return await asyncio.to_thread(_install)

    async def capture_screenshot_jpeg(
        self, phone: CloudPhone, max_width: int | None = None, quality: int = 75
    ) -> bytes:
        def _cap() -> bytes:
            d = self._get_adb_device(phone)
            raw_png = d.shell("screencap -p", encoding=None, timeout=10)
            img = Image.open(io.BytesIO(raw_png)).convert("RGB")
            if max_width and img.width > max_width:
                ratio = max_width / img.width
                img = img.resize((max_width, int(img.height * ratio)), Image.Resampling.BILINEAR)
            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=quality, optimize=False)
            return buf.getvalue()

        return await asyncio.to_thread(_cap)

    async def get_ui_hierarchy(self, phone: CloudPhone) -> list[UiNode]:
        _, xml_out = await self.exec_adb_shell(
            phone,
            "uiautomator dump /sdcard/.ca_ui.xml >/dev/null 2>&1 && cat /sdcard/.ca_ui.xml",
            timeout=15,
        )
        nodes: list[UiNode] = []
        xml_start = xml_out.find("<?xml")
        if xml_start < 0:
            xml_start = xml_out.find("<hierarchy")
        if xml_start < 0:
            return nodes
        try:
            root = ET.fromstring(xml_out[xml_start:])
        except ET.ParseError:
            return nodes

        bounds_re = re.compile(r"\[(\d+),(\d+)\]\[(\d+),(\d+)\]")
        for elem in root.iter("node"):
            text = elem.attrib.get("text", "") or elem.attrib.get("content-desc", "")
            rid = elem.attrib.get("resource-id", "")
            cls = elem.attrib.get("class", "")
            clickable = elem.attrib.get("clickable", "false") == "true"
            m = bounds_re.match(elem.attrib.get("bounds", ""))
            if m and (text or rid or clickable):
                nodes.append(
                    UiNode(
                        text=text,
                        resource_id=rid,
                        class_name=cls,
                        bounds=(int(m[1]), int(m[2]), int(m[3]), int(m[4])),
                        clickable=clickable,
                    )
                )
        return nodes

    async def send_touch(
        self, phone: CloudPhone, action: str, x: int, y: int, pointer_id: int = 0
    ) -> None:
        key = f"{phone.id}:{pointer_id}"
        now = asyncio.get_running_loop().time()
        if action == "tap":
            await self.exec_adb_shell(phone, f"input tap {x} {y}", timeout=5)
        elif action == "down":
            self._active_touches[key] = (x, y, now)
        elif action == "up":
            start = self._active_touches.pop(key, None)
            if not start:
                await self.exec_adb_shell(phone, f"input tap {x} {y}", timeout=5)
                return
            sx, sy, st = start
            dist = ((x - sx) ** 2 + (y - sy) ** 2) ** 0.5
            dur = max(80, min(1500, int((now - st) * 1000)))
            if dist < 14:
                await self.exec_adb_shell(phone, f"input tap {x} {y}", timeout=5)
            else:
                await self.exec_adb_shell(phone, f"input swipe {sx} {sy} {x} {y} {dur}", timeout=5)

    async def send_swipe(
        self, phone: CloudPhone, x1: int, y1: int, x2: int, y2: int, duration_ms: int = 300
    ) -> None:
        await self.exec_adb_shell(
            phone, f"input swipe {x1} {y1} {x2} {y2} {duration_ms}", timeout=10
        )

    async def send_key(self, phone: CloudPhone, key: str) -> None:
        code = KEYCODE_MAP.get(key.upper(), key)
        await self.exec_adb_shell(phone, f"input keyevent {code}", timeout=5)

    async def send_text(self, phone: CloudPhone, text: str) -> None:
        # Escape spaces for adb input text
        escaped = text.replace(" ", "%s").replace('"', '\\"').replace("'", "\\'")
        await self.exec_adb_shell(phone, f'input text "{escaped}"', timeout=5)

    async def send_scroll(
        self, phone: CloudPhone, x: int, y: int, dx: float, dy: float
    ) -> None:
        step = int(max(-350, min(350, dy * 140)))
        if abs(step) < 10:
            return
        y2 = max(10, min(phone.height - 10, y - step))
        await self.send_swipe(phone, x, y, x, y2, duration_ms=180)

    async def get_host_info(self) -> dict[str, Any]:
        def _inspect() -> dict[str, Any]:
            vm = psutil.virtual_memory()
            disk = psutil.disk_usage("/")
            binder_ok = False
            if os.path.exists("/proc/filesystems"):
                with open("/proc/filesystems", encoding="utf-8", errors="ignore") as f:
                    binder_ok = "binder" in f.read()
            binder_ok = binder_ok or os.path.exists("/dev/binder")

            images_status = {}
            docker_ok = False
            docker_version = ""
            try:
                c = self._docker()
                docker_ok = True
                docker_version = c.version().get("Version", "")
                for variant, img_name in [
                    ("full", settings.redroid_image_full),
                    ("lite", settings.redroid_image_lite),
                    ("vanilla", settings.redroid_image_vanilla),
                ]:
                    try:
                        c.images.get(img_name)
                        images_status[variant] = {"image": img_name, "available": True}
                    except Exception:
                        images_status[variant] = {"image": img_name, "available": False}
            except Exception:
                pass

            return {
                "driver": self.name,
                "os": f"{platform.system()} {platform.release()}",
                "arch": platform.machine(),
                "cpu_cores": psutil.cpu_count(logical=True) or 1,
                "cpu_percent": psutil.cpu_percent(interval=0.1),
                "mem_total_gb": round(vm.total / (1024**3), 2),
                "mem_used_gb": round(vm.used / (1024**3), 2),
                "mem_percent": vm.percent,
                "disk_total_gb": round(disk.total / (1024**3), 2),
                "disk_used_gb": round(disk.used / (1024**3), 2),
                "disk_percent": disk.percent,
                "binderfs_ready": binder_ok,
                "kvm_available": os.path.exists("/dev/kvm"),
                "gpu_dri_available": os.path.exists("/dev/dri/renderD128"),
                "docker_ready": docker_ok,
                "docker_version": docker_version,
                "scrcpy_server_ready": os.path.exists(settings.scrcpy_server_path),
                "images": images_status,
            }

        return await asyncio.to_thread(_inspect)
