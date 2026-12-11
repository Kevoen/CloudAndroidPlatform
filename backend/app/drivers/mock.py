from __future__ import annotations

import asyncio
import io
import math
import platform
import random
import secrets
import time
from dataclasses import dataclass, field
from datetime import datetime
from typing import Any

import psutil
from PIL import Image, ImageDraw, ImageFont

from app.config import settings
from app.drivers.base import BaseDeviceDriver, UiNode
from app.models.tables import CloudPhone
from app.schemas import PhoneStats


@dataclass
class _MockPhoneState:
    current_app: str = "home"  # home | play_store | magisk | settings | checkin | browser
    scroll_y: int = 0
    typed_text: str = ""
    toast: str = ""
    toast_until: float = 0.0
    checked_in: bool = False
    checkin_streak: int = 6
    started_at: float = field(default_factory=time.time)
    last_touches: list[tuple[int, int, float]] = field(default_factory=list)
    last_swipe: tuple[int, int, int, int, float] | None = None
    installed_apks: list[str] = field(
        default_factory=lambda: [
            "com.android.vending (Google Play)",
            "com.topjohnwu.magisk (Magisk)",
            "com.demo.checkin (每日签到)",
            "com.android.chrome (Chrome)",
        ]
    )


class MockDriver(BaseDeviceDriver):
    """
    Full-featured simulated Cloud Phone driver for local Windows/macOS development
    and end-to-end verification without Linux binder_linux.
    """

    name = "mock"

    def __init__(self) -> None:
        self._states: dict[str, _MockPhoneState] = {}
        self._active_drag: dict[str, tuple[int, int]] = {}
        self._font_cache: dict[int, ImageFont.FreeTypeFont | ImageFont.ImageFont] = {}

    def _state(self, phone_id: str) -> _MockPhoneState:
        if phone_id not in self._states:
            self._states[phone_id] = _MockPhoneState()
        return self._states[phone_id]

    def _font(self, size: int):
        if size in self._font_cache:
            return self._font_cache[size]
        candidates = [
            "C:/Windows/Fonts/msyh.ttc",
            "C:/Windows/Fonts/msyhbd.ttc",
            "C:/Windows/Fonts/simhei.ttf",
            "C:/Windows/Fonts/segoeui.ttf",
            "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ]
        for path in candidates:
            try:
                f = ImageFont.truetype(path, size)
                self._font_cache[size] = f
                return f
            except Exception:
                continue
        f = ImageFont.load_default()
        self._font_cache[size] = f
        return f

    def _ui_nodes_for_state(self, phone: CloudPhone, st: _MockPhoneState) -> list[UiNode]:
        w, h = phone.width, phone.height

        def rx(v: float) -> int:
            return int(w * v)

        def ry(v: float) -> int:
            return int(h * v)

        nav = [
            UiNode("返回", "nav_back", "ImageButton", (rx(0.12), ry(0.92), rx(0.32), ry(0.99))),
            UiNode("主页", "nav_home", "ImageButton", (rx(0.40), ry(0.92), rx(0.60), ry(0.99))),
            UiNode("多任务", "nav_recent", "ImageButton", (rx(0.68), ry(0.92), rx(0.88), ry(0.99))),
        ]

        if st.current_app == "home":
            return [
                UiNode("Google Play", "app_play_store", "TextView", (rx(0.08), ry(0.24), rx(0.46), ry(0.41))),
                UiNode("Magisk", "app_magisk", "TextView", (rx(0.54), ry(0.24), rx(0.92), ry(0.41))),
                UiNode("每日签到", "app_checkin", "TextView", (rx(0.08), ry(0.45), rx(0.46), ry(0.62))),
                UiNode("浏览器", "app_browser", "TextView", (rx(0.54), ry(0.45), rx(0.92), ry(0.62))),
                UiNode("系统设置", "app_settings", "TextView", (rx(0.08), ry(0.66), rx(0.46), ry(0.83))),
                *nav,
            ]
        if st.current_app == "checkin":
            nodes = [
                UiNode("每日签到", "title_checkin", "TextView", (rx(0.1), ry(0.10), rx(0.9), ry(0.18)), clickable=False),
            ]
            if not st.checked_in:
                nodes.append(
                    UiNode("立即签到", "btn_checkin", "Button", (rx(0.16), ry(0.46), rx(0.84), ry(0.57)))
                )
            else:
                nodes.append(
                    UiNode("今日已签到", "btn_checked", "Button", (rx(0.16), ry(0.46), rx(0.84), ry(0.57)))
                )
            nodes.append(UiNode("重置演示状态", "btn_reset_checkin", "Button", (rx(0.24), ry(0.62), rx(0.76), ry(0.70))))
            return [*nodes, *nav]
        if st.current_app == "magisk":
            return [
                UiNode("Magisk 27.0", "title_magisk", "TextView", (rx(0.1), ry(0.1), rx(0.9), ry(0.18)), clickable=False),
                UiNode("超级用户", "tab_su", "Button", (rx(0.1), ry(0.76), rx(0.48), ry(0.84))),
                UiNode("Zygisk 模块", "tab_modules", "Button", (rx(0.52), ry(0.76), rx(0.9), ry(0.84))),
                *nav,
            ]
        if st.current_app == "play_store":
            return [
                UiNode("Google Play 商店", "title_play", "TextView", (rx(0.1), ry(0.1), rx(0.9), ry(0.18)), clickable=False),
                UiNode("搜索应用和游戏", "play_search", "EditText", (rx(0.08), ry(0.20), rx(0.92), ry(0.28))),
                UiNode("获取热门应用", "play_install", "Button", (rx(0.16), ry(0.48), rx(0.84), ry(0.58))),
                *nav,
            ]
        if st.current_app == "browser":
            return [
                UiNode("地址栏", "url_bar", "EditText", (rx(0.08), ry(0.14), rx(0.92), ry(0.22))),
                UiNode("刷新页面", "btn_refresh", "Button", (rx(0.25), ry(0.45), rx(0.75), ry(0.54))),
                *nav,
            ]
        return [
            UiNode("系统设置", "title_settings", "TextView", (rx(0.1), ry(0.1), rx(0.9), ry(0.18)), clickable=False),
            UiNode("关于云手机", "row_about", "LinearLayout", (rx(0.08), ry(0.24), rx(0.92), ry(0.36))),
            *nav,
        ]

    def _handle_tap(self, phone: CloudPhone, x: int, y: int) -> None:
        st = self._state(phone.id)
        now = time.time()
        st.last_touches.append((x, y, now))
        st.last_touches = [t for t in st.last_touches if now - t[2] < 1.5][-6:]

        for node in self._ui_nodes_for_state(phone, st):
            x1, y1, x2, y2 = node.bounds
            if x1 <= x <= x2 and y1 <= y <= y2:
                rid = node.resource_id
                if rid == "nav_home":
                    st.current_app = "home"
                    st.toast = "已返回桌面"
                    st.toast_until = now + 2.0
                elif rid == "nav_back":
                    st.current_app = "home"
                    st.toast = "返回上一页"
                    st.toast_until = now + 2.0
                elif rid == "nav_recent":
                    st.toast = f"运行中应用: {st.current_app}"
                    st.toast_until = now + 2.0
                elif rid == "app_play_store":
                    st.current_app = "play_store"
                elif rid == "app_magisk":
                    st.current_app = "magisk"
                elif rid == "app_checkin":
                    st.current_app = "checkin"
                elif rid == "app_browser":
                    st.current_app = "browser"
                elif rid == "app_settings":
                    st.current_app = "settings"
                elif rid == "btn_checkin":
                    st.checked_in = True
                    st.checkin_streak += 1
                    st.toast = f"签到成功！连续 {st.checkin_streak} 天"
                    st.toast_until = now + 3.0
                elif rid == "btn_reset_checkin":
                    st.checked_in = False
                    st.toast = "已重置签到状态"
                    st.toast_until = now + 2.0
                elif rid in ("tab_su", "tab_modules", "play_install", "btn_refresh"):
                    st.toast = f"已点击: {node.text}"
                    st.toast_until = now + 2.0
                break

    async def create_instance(self, phone: CloudPhone, auto_start: bool = True) -> dict[str, Any]:
        serial = phone.device_serial or f"CA12MOCK{secrets.token_hex(3).upper()}"
        cid = f"mock-ctr-{secrets.token_hex(5)}"
        octet = 20 + (abs(hash(phone.id)) % 200)
        st = self._state(phone.id)
        st.started_at = time.time()
        return {
            "container_id": cid,
            "container_name": f"cloudandroid-{phone.id}",
            "adb_host": f"172.28.0.{octet}",
            "adb_port": 5555,
            "status": "running" if auto_start else "stopped",
            "device_serial": serial,
            "gsf_id": f"389412098{random.randint(1000000000, 9999999999)}"
            if phone.image_variant == "full"
            else "",
            "magisk_status": "27.0:MAGISKSU" if phone.image_variant != "vanilla" else "not_installed",
            "data_dir": f"mock://{phone.id}/data",
        }

    async def start_instance(self, phone: CloudPhone) -> dict[str, Any]:
        st = self._state(phone.id)
        st.started_at = time.time()
        return {"status": "running", "adb_host": phone.adb_host or "172.28.0.50"}

    async def stop_instance(self, phone: CloudPhone) -> None:
        return None

    async def restart_instance(self, phone: CloudPhone) -> dict[str, Any]:
        st = self._state(phone.id)
        st.current_app = "home"
        st.started_at = time.time()
        return {"status": "running"}

    async def delete_instance(self, phone: CloudPhone) -> None:
        self._states.pop(phone.id, None)

    async def clone_instance(
        self, source: CloudPhone, target: CloudPhone, auto_start: bool = False
    ) -> dict[str, Any]:
        src = self._state(source.id)
        res = await self.create_instance(target, auto_start=auto_start)
        dst = self._state(target.id)
        dst.current_app = src.current_app
        dst.checked_in = src.checked_in
        dst.checkin_streak = src.checkin_streak
        dst.installed_apks = list(src.installed_apks)
        return res

    async def reset_data(self, phone: CloudPhone) -> dict[str, Any]:
        self._states[phone.id] = _MockPhoneState()
        return {"status": phone.status}

    async def sync_status(self, phone: CloudPhone) -> str:
        return phone.status

    async def get_stats(self, phone: CloudPhone) -> PhoneStats:
        if phone.status != "running":
            return PhoneStats(mem_limit_mb=float(phone.mem_limit_mb))
        st = self._state(phone.id)
        seed = (abs(hash(phone.id)) % 17) + math.sin(time.time() / 3.0 + len(phone.name)) * 4.5
        cpu = round(max(4.2, min(48.0, 12.0 + seed)), 1)
        base_mem = 1480.0 if phone.image_variant == "full" else 920.0
        mem_used = round(base_mem + (abs(hash(phone.name)) % 220) + math.cos(time.time() / 5.0) * 30, 1)
        mem_limit = float(phone.mem_limit_mb)
        return PhoneStats(
            cpu_percent=cpu,
            mem_usage_mb=mem_used,
            mem_limit_mb=mem_limit,
            mem_percent=round(min(98.0, (mem_used / mem_limit) * 100.0), 1),
            uptime_seconds=max(1, int(time.time() - st.started_at)),
        )

    async def exec_adb_shell(
        self, phone: CloudPhone, command: str, as_root: bool = False, timeout: int = 30
    ) -> tuple[int, str]:
        st = self._state(phone.id)
        cmd = command.strip()
        if "ro.product.model" in cmd:
            return 0, f"{phone.device_model}\n"
        if "ro.build.version.release" in cmd:
            return 0, "12\n"
        if "ro.serialno" in cmd:
            return 0, f"{phone.device_serial}\n"
        if "magisk" in cmd or "su -v" in cmd:
            return 0, f"{phone.magisk_status or '27.0:MAGISKSU'}\n"
        if cmd.startswith("id") or "id &&" in cmd:
            return 0, "uid=0(root) gid=0(root) context=u:r:magisk:s0\n27.0:MAGISKSU\n"
        if "free" in cmd:
            return 0, f"              total        used        free\nMem:           {phone.mem_limit_mb}        1520         {max(100, phone.mem_limit_mb - 1520)}\n"
        if "pm list packages" in cmd:
            return 0, "\n".join(f"package:{p.split(' ')[0]}" for p in st.installed_apks) + "\n"
        if "monkey -p" in cmd:
            if "checkin" in cmd:
                st.current_app = "checkin"
            elif "vending" in cmd:
                st.current_app = "play_store"
            elif "magisk" in cmd:
                st.current_app = "magisk"
            return 0, "Events injected: 1\n"
        if "am force-stop" in cmd:
            st.current_app = "home"
            return 0, ""
        prefix = "[root@redroid]#" if as_root else "[shell@redroid]$"
        return 0, f"{prefix} executed: {cmd}\nOK\n"

    async def get_gsf_id(self, phone: CloudPhone) -> str:
        if phone.gsf_id:
            return phone.gsf_id
        if phone.image_variant == "full":
            return f"389412098{abs(hash(phone.id)) % 10**10:010d}"
        return ""

    async def check_magisk(self, phone: CloudPhone) -> str:
        return "27.0:MAGISKSU" if phone.image_variant != "vanilla" else "not_installed"

    async def apply_proxy(self, phone: CloudPhone, proxy_url: str) -> None:
        st = self._state(phone.id)
        st.toast = f"代理已更新: {proxy_url or '直连'}"
        st.toast_until = time.time() + 2.5

    async def install_apk(self, phone: CloudPhone, apk_path: str) -> str:
        st = self._state(phone.id)
        fname = apk_path.replace("\\", "/").split("/")[-1]
        st.installed_apks.append(f"com.custom.{fname.replace('.apk', '')} ({fname})")
        st.toast = f"已安装 APK: {fname}"
        st.toast_until = time.time() + 3.0
        return f"Success (installed {fname})"

    async def get_ui_hierarchy(self, phone: CloudPhone) -> list[UiNode]:
        return self._ui_nodes_for_state(phone, self._state(phone.id))

    async def send_touch(
        self, phone: CloudPhone, action: str, x: int, y: int, pointer_id: int = 0
    ) -> None:
        key = f"{phone.id}:{pointer_id}"
        st = self._state(phone.id)
        if action == "tap":
            self._handle_tap(phone, x, y)
        elif action == "down":
            self._active_drag[key] = (x, y)
        elif action == "move":
            if key in self._active_drag:
                sx, sy = self._active_drag[key]
                st.last_swipe = (sx, sy, x, y, time.time())
        elif action == "up":
            start = self._active_drag.pop(key, None)
            if not start:
                self._handle_tap(phone, x, y)
                return
            sx, sy = start
            dist = ((x - sx) ** 2 + (y - sy) ** 2) ** 0.5
            if dist < 18:
                self._handle_tap(phone, x, y)
            else:
                st.scroll_y = max(0, st.scroll_y + int((sy - y) * 0.5))
                st.last_swipe = (sx, sy, x, y, time.time())
                st.toast = f"滑动 ({sx},{sy}) -> ({x},{y})"
                st.toast_until = time.time() + 1.5

    async def send_swipe(
        self, phone: CloudPhone, x1: int, y1: int, x2: int, y2: int, duration_ms: int = 300
    ) -> None:
        st = self._state(phone.id)
        st.last_swipe = (x1, y1, x2, y2, time.time())
        st.scroll_y = max(0, st.scroll_y + int((y1 - y2) * 0.4))
        st.toast = f"滑动手势 ({x1},{y1}) -> ({x2},{y2})"
        st.toast_until = time.time() + 1.5

    async def send_key(self, phone: CloudPhone, key: str) -> None:
        st = self._state(phone.id)
        k = key.upper()
        if k in ("HOME", "BACK"):
            st.current_app = "home"
            st.toast = "主页" if k == "HOME" else "返回"
        elif k in ("APP_SWITCH", "RECENT"):
            st.toast = "打开最近任务"
        elif k == "BACKSPACE" or k == "DEL":
            st.typed_text = st.typed_text[:-1]
        elif k == "ENTER":
            st.toast = f"提交输入: {st.typed_text or '(空)'}"
        else:
            st.toast = f"按键: {k}"
        st.toast_until = time.time() + 2.0

    async def send_text(self, phone: CloudPhone, text: str) -> None:
        st = self._state(phone.id)
        st.typed_text = (st.typed_text + text)[-40:]
        st.toast = f"输入文本: {text}"
        st.toast_until = time.time() + 2.5

    async def send_scroll(
        self, phone: CloudPhone, x: int, y: int, dx: float, dy: float
    ) -> None:
        st = self._state(phone.id)
        st.scroll_y = max(0, st.scroll_y + int(dy * 40))

    async def capture_screenshot_jpeg(
        self, phone: CloudPhone, max_width: int | None = None, quality: int = 75
    ) -> bytes:
        def _render() -> bytes:
            st = self._state(phone.id)
            target_w = min(phone.width, max_width) if max_width else min(phone.width, 540)
            scale = target_w / phone.width
            target_h = int(phone.height * scale)

            img = Image.new("RGB", (target_w, target_h), (12, 17, 29))
            draw = ImageDraw.Draw(img)

            def sx(x: float) -> int:
                return int(x * scale)

            def sy(y: float) -> int:
                return int(y * scale)

            def fx(ratio: float) -> int:
                return int(target_w * ratio)

            def fy(ratio: float) -> int:
                return int(target_h * ratio)

            f_sm = self._font(max(11, int(13 * scale * 1.4)))
            f_md = self._font(max(13, int(17 * scale * 1.4)))
            f_lg = self._font(max(16, int(24 * scale * 1.4)))

            # Status bar
            draw.rectangle([0, 0, target_w, fy(0.055)], fill=(15, 23, 42))
            now_str = datetime.now().strftime("%H:%M:%S")
            draw.text((fx(0.05), fy(0.015)), now_str, fill=(226, 232, 240), font=f_sm)
            badge = "MAGISK | 5G" if phone.image_variant != "vanilla" else "A12 | 5G"
            draw.text((fx(0.56), fy(0.015)), badge, fill=(52, 211, 153), font=f_sm)

            if phone.status != "running":
                draw.text((fx(0.28), fy(0.46)), "云手机已关机", fill=(148, 163, 184), font=f_lg)
                buf = io.BytesIO()
                img.save(buf, format="JPEG", quality=quality)
                return buf.getvalue()

            if st.current_app == "home":
                # Wallpaper header card
                draw.rounded_rectangle(
                    [fx(0.06), fy(0.08), fx(0.94), fy(0.20)],
                    radius=12,
                    fill=(23, 37, 84),
                    outline=(59, 130, 246),
                    width=1,
                )
                draw.text((fx(0.10), fy(0.098)), phone.name, fill=(248, 250, 252), font=f_lg)
                sub = f"{phone.device_model} · Android 12 · {'GApps+Root' if phone.image_variant == 'full' else phone.image_variant}"
                draw.text((fx(0.10), fy(0.155)), sub, fill=(147, 197, 253), font=f_sm)

                # App grid matching UiNodes
                apps = [
                    ("Google Play", (34, 197, 94), (0.08, 0.24, 0.46, 0.41), "Play 商店"),
                    ("Magisk", (20, 184, 166), (0.54, 0.24, 0.92, 0.41), "Root 管理"),
                    ("每日签到", (245, 158, 11), (0.08, 0.45, 0.46, 0.62), "已签到" if st.checked_in else "待签到"),
                    ("浏览器", (59, 130, 246), (0.54, 0.45, 0.92, 0.62), "Chrome"),
                    ("系统设置", (100, 116, 139), (0.08, 0.66, 0.46, 0.83), "设备信息"),
                ]
                for title, color, (x1, y1, x2, y2), desc in apps:
                    draw.rounded_rectangle(
                        [fx(x1), fy(y1), fx(x2), fy(y2)],
                        radius=14,
                        fill=(30, 41, 59),
                        outline=(51, 65, 85),
                        width=1,
                    )
                    draw.rounded_rectangle(
                        [fx(x1 + 0.04), fy(y1 + 0.025), fx(x1 + 0.14), fy(y1 + 0.085)],
                        radius=8,
                        fill=color,
                    )
                    draw.text((fx(x1 + 0.04), fy(y1 + 0.098)), title, fill=(241, 245, 249), font=f_md)
                    draw.text((fx(x1 + 0.04), fy(y1 + 0.132)), desc, fill=(148, 163, 184), font=f_sm)

                # Live info pill
                if st.typed_text:
                    draw.rounded_rectangle(
                        [fx(0.54), fy(0.66), fx(0.92), fy(0.83)],
                        radius=14,
                        fill=(30, 41, 59),
                        outline=(99, 102, 241),
                    )
                    draw.text((fx(0.58), fy(0.69)), "最近输入", fill=(165, 180, 252), font=f_sm)
                    draw.text((fx(0.58), fy(0.74)), st.typed_text[:12], fill=(248, 250, 252), font=f_md)

            elif st.current_app == "checkin":
                draw.rectangle([0, fy(0.055), target_w, fy(0.16)], fill=(120, 53, 15))
                draw.text((fx(0.08), fy(0.09)), "每日签到任务", fill=(254, 243, 199), font=f_lg)
                draw.rounded_rectangle(
                    [fx(0.08), fy(0.20), fx(0.92), fy(0.40)],
                    radius=14,
                    fill=(30, 41, 59),
                    outline=(245, 158, 11),
                )
                draw.text((fx(0.14), fy(0.24)), f"连续签到天数：{st.checkin_streak} 天", fill=(253, 230, 138), font=f_lg)
                status_txt = "今日状态：已完成 ✓" if st.checked_in else "今日状态：尚未签到"
                draw.text((fx(0.14), fy(0.32)), status_txt, fill=(226, 232, 240), font=f_md)

                btn_color = (16, 185, 129) if st.checked_in else (245, 158, 11)
                btn_label = "今日已签到" if st.checked_in else "立即签到"
                draw.rounded_rectangle([fx(0.16), fy(0.46), fx(0.84), fy(0.57)], radius=14, fill=btn_color)
                draw.text((fx(0.36), fy(0.495)), btn_label, fill=(15, 23, 42), font=f_lg)

                draw.rounded_rectangle(
                    [fx(0.24), fy(0.62), fx(0.76), fy(0.70)],
                    radius=10,
                    fill=(51, 65, 85),
                )
                draw.text((fx(0.34), fy(0.645)), "重置演示状态", fill=(226, 232, 240), font=f_sm)

            elif st.current_app == "magisk":
                draw.rectangle([0, fy(0.055), target_w, fy(0.16)], fill=(17, 94, 89))
                draw.text((fx(0.08), fy(0.09)), "Magisk 27.0", fill=(204, 251, 241), font=f_lg)
                cards = [
                    ("Magisk 状态", f"已安装 ({phone.magisk_status}) · Ramdisk: 是"),
                    ("Zygisk", "已启用 · DenyList 已配置"),
                    ("超级用户授权", "Shell / 自动化脚本已授权 Root"),
                ]
                for i, (t, desc) in enumerate(cards):
                    y_top = 0.21 + i * 0.16
                    draw.rounded_rectangle(
                        [fx(0.08), fy(y_top), fx(0.92), fy(y_top + 0.13)],
                        radius=12,
                        fill=(30, 41, 59),
                        outline=(20, 184, 166),
                    )
                    draw.text((fx(0.13), fy(y_top + 0.02)), t, fill=(94, 234, 212), font=f_md)
                    draw.text((fx(0.13), fy(y_top + 0.07)), desc, fill=(226, 232, 240), font=f_sm)

            elif st.current_app == "play_store":
                draw.rectangle([0, fy(0.055), target_w, fy(0.16)], fill=(20, 83, 45))
                draw.text((fx(0.08), fy(0.09)), "Google Play 商店", fill=(220, 252, 231), font=f_lg)
                draw.rounded_rectangle(
                    [fx(0.08), fy(0.20), fx(0.92), fy(0.28)],
                    radius=20,
                    fill=(30, 41, 59),
                    outline=(74, 222, 128),
                )
                draw.text(
                    (fx(0.13), fy(0.225)),
                    st.typed_text or "搜索应用和游戏...",
                    fill=(226, 232, 240),
                    font=f_md,
                )
                draw.rounded_rectangle([fx(0.08), fy(0.33), fx(0.92), fy(0.45)], radius=12, fill=(30, 41, 59))
                draw.text((fx(0.12), fy(0.35)), "MindTheGapps + libndk ARM64", fill=(134, 239, 172), font=f_md)
                draw.text((fx(0.12), fy(0.40)), f"GSF ID: {phone.gsf_id or '未注册'}", fill=(148, 163, 184), font=f_sm)
                draw.rounded_rectangle([fx(0.16), fy(0.48), fx(0.84), fy(0.58)], radius=12, fill=(34, 197, 94))
                draw.text((fx(0.33), fy(0.515)), "获取热门应用", fill=(15, 23, 42), font=f_md)

            else:
                draw.rectangle([0, fy(0.055), target_w, fy(0.16)], fill=(30, 58, 138))
                title = "Chrome 浏览器" if st.current_app == "browser" else "系统设置"
                draw.text((fx(0.08), fy(0.09)), title, fill=(219, 234, 254), font=f_lg)
                info_lines = [
                    f"实例名称：{phone.name}",
                    f"分辨率：{phone.width}x{phone.height} @ {phone.fps} FPS",
                    f"内网 ADB：{phone.adb_host}:{phone.adb_port}",
                    f"设备序列号：{phone.device_serial}",
                    f"输入文本：{st.typed_text or '无'}",
                    f"已装应用数：{len(st.installed_apks)}",
                ]
                for i, line in enumerate(info_lines):
                    draw.text((fx(0.10), fy(0.22 + i * 0.08)), line, fill=(226, 232, 240), font=f_md)

            # Bottom navigation bar
            draw.rectangle([0, fy(0.92), target_w, target_h], fill=(15, 23, 42))
            draw.text((fx(0.18), fy(0.945)), "◀ 返回", fill=(148, 163, 184), font=f_sm)
            draw.text((fx(0.44), fy(0.945)), "● 主页", fill=(226, 232, 240), font=f_sm)
            draw.text((fx(0.72), fy(0.945)), "■ 任务", fill=(148, 163, 184), font=f_sm)

            # Toast notification
            now = time.time()
            if st.toast and now < st.toast_until:
                draw.rounded_rectangle(
                    [fx(0.10), fy(0.84), fx(0.90), fy(0.90)],
                    radius=14,
                    fill=(15, 118, 110),
                )
                draw.text((fx(0.15), fy(0.858)), st.toast, fill=(240, 253, 250), font=f_sm)

            # Visual touch ripples & swipe trail (super clear feedback for Group Control!)
            for tx, ty, ts in st.last_touches:
                age = now - ts
                if age < 1.2:
                    r = int((10 + age * 26) * scale)
                    cx, cy = sx(tx), sy(ty)
                    draw.ellipse([cx - r, cy - r, cx + r, cy + r], outline=(56, 189, 248), width=2)
                    draw.ellipse([cx - 3, cy - 3, cx + 3, cy + 3], fill=(56, 189, 248))

            if st.last_swipe and now - st.last_swipe[4] < 1.2:
                x1, y1, x2, y2, _ = st.last_swipe
                draw.line([sx(x1), sy(y1), sx(x2), sy(y2)], fill=(251, 191, 36), width=3)

            buf = io.BytesIO()
            img.save(buf, format="JPEG", quality=quality)
            return buf.getvalue()

        return await asyncio.to_thread(_render)

    async def get_host_info(self) -> dict[str, Any]:
        vm = psutil.virtual_memory()
        disk = psutil.disk_usage("/")
        return {
            "driver": self.name,
            "os": f"{platform.system()} {platform.release()} (Mock 演示模式)",
            "arch": platform.machine(),
            "cpu_cores": psutil.cpu_count(logical=True) or 1,
            "cpu_percent": psutil.cpu_percent(interval=None),
            "mem_total_gb": round(vm.total / (1024**3), 2),
            "mem_used_gb": round(vm.used / (1024**3), 2),
            "mem_percent": vm.percent,
            "disk_total_gb": round(disk.total / (1024**3), 2),
            "disk_used_gb": round(disk.used / (1024**3), 2),
            "disk_percent": disk.percent,
            "binderfs_ready": True,
            "kvm_available": False,
            "gpu_dri_available": False,
            "docker_ready": True,
            "docker_version": "mock-simulated",
            "scrcpy_server_ready": True,
            "images": {
                "full": {"image": settings.redroid_image_full, "available": True},
                "lite": {"image": settings.redroid_image_lite, "available": True},
                "vanilla": {"image": settings.redroid_image_vanilla, "available": True},
            },
        }
