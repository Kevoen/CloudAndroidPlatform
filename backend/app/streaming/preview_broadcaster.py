from __future__ import annotations

import asyncio
import base64
import logging
import time
from typing import Any

from fastapi import WebSocket
from sqlalchemy import select

from app.config import settings
from app.database import AsyncSessionLocal
from app.drivers.factory import get_driver
from app.models.tables import CloudPhone

logger = logging.getLogger(__name__)


class PreviewBroadcaster:
    """
    Low-CPU multiplexed screen thumbnail broadcaster for the Multi-Screen Wall (/ws/wall).
    Captures running phones at configurable wall FPS (default 2.0 FPS, 360px JPEG) and fans
    out to all connected dashboard clients over one WebSocket per browser tab.
    """

    def __init__(self) -> None:
        self._clients: dict[WebSocket, dict[str, Any]] = {}
        self._task: asyncio.Task | None = None
        self._urgent_phones: set[str] = set()
        self._wakeup = asyncio.Event()

    async def register(self, ws: WebSocket, fps: float = 2.0, phone_ids: list[str] | None = None) -> None:
        self._clients[ws] = {
            "fps": max(0.5, min(6.0, fps)),
            "phone_ids": set(phone_ids) if phone_ids else None,
        }
        if self._task is None or self._task.done():
            self._task = asyncio.create_task(self._loop())
        self._wakeup.set()

    def update_subscription(self, ws: WebSocket, fps: float | None = None, phone_ids: list[str] | None = None) -> None:
        info = self._clients.get(ws)
        if not info:
            return
        if fps is not None:
            info["fps"] = max(0.5, min(6.0, fps))
        if phone_ids is not None:
            info["phone_ids"] = set(phone_ids) if len(phone_ids) > 0 else None

    def unregister(self, ws: WebSocket) -> None:
        self._clients.pop(ws, None)

    def request_immediate_refresh(self, phone_ids: list[str]) -> None:
        self._urgent_phones.update(phone_ids)
        self._wakeup.set()

    async def _capture_and_send(self, phone: CloudPhone) -> None:
        driver = get_driver()
        try:
            jpg = await driver.capture_screenshot_jpeg(
                phone, max_width=settings.wall_thumb_width, quality=68
            )
            payload = {
                "type": "frame",
                "phone_id": phone.id,
                "width": phone.width,
                "height": phone.height,
                "ts": int(time.time() * 1000),
                "data": base64.b64encode(jpg).decode("ascii"),
            }
            dead: list[WebSocket] = []
            for ws, sub in list(self._clients.items()):
                wanted = sub.get("phone_ids")
                if wanted is not None and phone.id not in wanted:
                    continue
                try:
                    await ws.send_json(payload)
                except Exception:
                    dead.append(ws)
            for ws in dead:
                self._clients.pop(ws, None)
        except Exception as exc:
            logger.debug("Preview capture error for %s: %s", phone.name, exc)

    async def _loop(self) -> None:
        while self._clients:
            try:
                async with AsyncSessionLocal() as db:
                    phones = (
                        await db.execute(select(CloudPhone).where(CloudPhone.status == "running"))
                    ).scalars().all()

                if phones:
                    # Respect urgent refresh first if triggered by touch / group control
                    urgent = set(self._urgent_phones)
                    self._urgent_phones.clear()
                    target_phones = [p for p in phones if p.id in urgent] if urgent else phones
                    # Cap concurrent captures so CPU stays smooth on no-GPU x86_64 host
                    sem = asyncio.Semaphore(4)

                    async def _guarded(p: CloudPhone) -> None:
                        async with sem:
                            await self._capture_and_send(p)

                    await asyncio.gather(*(_guarded(p) for p in target_phones), return_exceptions=True)

                max_fps = max((c["fps"] for c in self._clients.values()), default=settings.wall_default_fps)
                interval = 1.0 / max_fps
                self._wakeup.clear()
                try:
                    await asyncio.wait_for(self._wakeup.wait(), timeout=interval)
                except asyncio.TimeoutError:
                    pass
            except Exception as exc:
                logger.warning("PreviewBroadcaster loop error: %s", exc)
                await asyncio.sleep(1.0)


preview_broadcaster = PreviewBroadcaster()
