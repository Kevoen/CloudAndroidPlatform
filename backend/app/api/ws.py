from __future__ import annotations

from fastapi import APIRouter, Depends, Query, WebSocket, WebSocketDisconnect
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_ws_user
from app.database import AsyncSessionLocal, get_db
from app.models.tables import CloudPhone, User
from app.scripts.executor import task_executor
from app.streaming.group_control import group_control_router
from app.streaming.preview_broadcaster import preview_broadcaster
from app.streaming.scrcpy_manager import scrcpy_manager

router = APIRouter(tags=["websocket"])


@router.websocket("/ws/wall")
async def ws_wall(
    ws: WebSocket,
    fps: float = Query(default=2.0),
    user: User | None = Depends(get_ws_user),
):
    if not user:
        await ws.close(code=4401)
        return
    await ws.accept()
    await preview_broadcaster.register(ws, fps=fps)
    try:
        while True:
            msg = await ws.receive_json()
            mtype = msg.get("type")
            if mtype == "subscribe":
                preview_broadcaster.update_subscription(
                    ws,
                    fps=msg.get("fps"),
                    phone_ids=msg.get("phone_ids"),
                )
            elif mtype == "refresh":
                preview_broadcaster.request_immediate_refresh(msg.get("phone_ids") or [])
    except WebSocketDisconnect:
        pass
    finally:
        preview_broadcaster.unregister(ws)


@router.websocket("/ws/stream/{phone_id}")
async def ws_phone_stream(
    ws: WebSocket,
    phone_id: str,
    user: User | None = Depends(get_ws_user),
    db: AsyncSession = Depends(get_db),
):
    if not user:
        await ws.close(code=4401)
        return
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        await ws.close(code=4404)
        return

    await ws.accept()
    await scrcpy_manager.subscribe_stream(phone, ws)
    try:
        while True:
            msg = await ws.receive_json()
            ev_type = msg.get("type")
            if ev_type == "touch":
                nx = float(msg.get("nx", 0.5))
                ny = float(msg.get("ny", 0.5))
                px = max(0, min(phone.width - 1, int(nx * phone.width)))
                py = max(0, min(phone.height - 1, int(ny * phone.height)))
                await scrcpy_manager.inject_touch(
                    phone,
                    str(msg.get("action", "tap")),
                    px,
                    py,
                    pointer_id=int(msg.get("pointer_id", 1)),
                )
                if msg.get("action") in ("up", "tap"):
                    preview_broadcaster.request_immediate_refresh([phone.id])
            elif ev_type == "key":
                await scrcpy_manager.inject_key(phone, str(msg.get("key", "HOME")))
                preview_broadcaster.request_immediate_refresh([phone.id])
            elif ev_type == "text":
                await scrcpy_manager.inject_text(phone, str(msg.get("text", "")))
                preview_broadcaster.request_immediate_refresh([phone.id])
            elif ev_type == "scroll":
                nx = float(msg.get("nx", 0.5))
                ny = float(msg.get("ny", 0.5))
                px = max(0, min(phone.width - 1, int(nx * phone.width)))
                py = max(0, min(phone.height - 1, int(ny * phone.height)))
                await scrcpy_manager.inject_scroll(
                    phone, px, py, float(msg.get("dx", 0.0)), float(msg.get("dy", 0.0))
                )
    except WebSocketDisconnect:
        pass
    finally:
        await scrcpy_manager.unsubscribe_stream(phone_id, ws)


@router.websocket("/ws/group-control")
async def ws_group_control(
    ws: WebSocket,
    user: User | None = Depends(get_ws_user),
):
    if not user:
        await ws.close(code=4401)
        return
    await ws.accept()
    target_ids: list[str] = []
    jitter_ms = 0
    jitter_px = 0
    try:
        while True:
            msg = await ws.receive_json()
            mtype = msg.get("type")
            if mtype == "config":
                target_ids = list(dict.fromkeys(msg.get("phone_ids") or []))
                jitter_ms = max(0, min(500, int(msg.get("jitter_ms", 0))))
                jitter_px = max(0, min(10, int(msg.get("jitter_px", 0))))
                await ws.send_json(
                    {
                        "type": "configured",
                        "phone_ids": target_ids,
                        "jitter_ms": jitter_ms,
                        "jitter_px": jitter_px,
                    }
                )
            elif mtype in ("touch", "key", "text", "scroll"):
                ids = msg.get("phone_ids") or target_ids
                res = await group_control_router.dispatch_event(
                    ids, msg, jitter_ms=jitter_ms, jitter_px=jitter_px
                )
                if mtype != "touch" or msg.get("action") in ("up", "tap"):
                    await ws.send_json({"type": "ack", **res})
    except WebSocketDisconnect:
        pass


@router.websocket("/ws/runs/{run_id}")
async def ws_run_logs(
    ws: WebSocket,
    run_id: str,
    user: User | None = Depends(get_ws_user),
):
    if not user:
        await ws.close(code=4401)
        return
    await ws.accept()
    task_executor.subscribe(run_id, ws)
    try:
        while True:
            # Keep connection open until client closes
            await ws.receive_text()
    except WebSocketDisconnect:
        pass
    finally:
        task_executor.unsubscribe(run_id, ws)
