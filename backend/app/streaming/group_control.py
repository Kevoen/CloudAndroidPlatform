from __future__ import annotations

import asyncio
import random
from typing import Any

from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.tables import CloudPhone
from app.streaming.preview_broadcaster import preview_broadcaster
from app.streaming.scrcpy_manager import scrcpy_manager


class GroupControlRouter:
    """
    Broadcasts normalized touch/swipe/key/text/scroll events from one Master phone
    concurrently to N selected Cloud Phones, adjusting coordinates to each phone's
    actual resolution and supporting optional anti-sync humanization jitter.
    """

    async def dispatch_event(
        self,
        target_phone_ids: list[str],
        event: dict[str, Any],
        jitter_ms: int = 0,
        jitter_px: int = 0,
    ) -> dict[str, Any]:
        if not target_phone_ids:
            return {"dispatched": 0, "errors": []}

        async with AsyncSessionLocal() as db:
            phones = (
                await db.execute(
                    select(CloudPhone).where(
                        CloudPhone.id.in_(target_phone_ids),
                        CloudPhone.status == "running",
                    )
                )
            ).scalars().all()

        if not phones:
            return {"dispatched": 0, "errors": ["无运行中的目标云手机"]}

        ev_type = event.get("type", "")
        errors: list[str] = []

        async def _send_one(phone: CloudPhone, is_master: bool) -> None:
            try:
                if not is_master and jitter_ms > 0 and ev_type in ("touch", "key", "text"):
                    # Keep move events responsive; only jitter discrete actions
                    if ev_type != "touch" or event.get("action") in ("down", "tap"):
                        await asyncio.sleep(random.uniform(0, jitter_ms / 1000.0))

                dx_j = 0 if (is_master or jitter_px <= 0) else random.randint(-jitter_px, jitter_px)
                dy_j = 0 if (is_master or jitter_px <= 0) else random.randint(-jitter_px, jitter_px)

                if ev_type == "touch":
                    nx = float(event.get("nx", 0.5))
                    ny = float(event.get("ny", 0.5))
                    px = max(0, min(phone.width - 1, int(nx * phone.width) + dx_j))
                    py = max(0, min(phone.height - 1, int(ny * phone.height) + dy_j))
                    action = str(event.get("action", "tap"))
                    pointer_id = int(event.get("pointer_id", 1))
                    await scrcpy_manager.inject_touch(phone, action, px, py, pointer_id=pointer_id)
                elif ev_type == "key":
                    await scrcpy_manager.inject_key(phone, str(event.get("key", "HOME")))
                elif ev_type == "text":
                    await scrcpy_manager.inject_text(phone, str(event.get("text", "")))
                elif ev_type == "scroll":
                    nx = float(event.get("nx", 0.5))
                    ny = float(event.get("ny", 0.5))
                    px = max(0, min(phone.width - 1, int(nx * phone.width)))
                    py = max(0, min(phone.height - 1, int(ny * phone.height)))
                    await scrcpy_manager.inject_scroll(
                        phone, px, py, float(event.get("dx", 0.0)), float(event.get("dy", 0.0))
                    )
            except Exception as exc:
                errors.append(f"{phone.name}: {exc}")

        master_id = target_phone_ids[0]
        await asyncio.gather(*(_send_one(p, p.id == master_id) for p in phones))

        # Trigger immediate wall frame update after discrete actions
        if ev_type != "touch" or event.get("action") in ("up", "tap"):
            preview_broadcaster.request_immediate_refresh([p.id for p in phones])

        return {"dispatched": len(phones), "errors": errors}


group_control_router = GroupControlRouter()
