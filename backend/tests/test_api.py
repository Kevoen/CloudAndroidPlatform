from __future__ import annotations

import asyncio
import os
import tempfile
from pathlib import Path

import pytest
from httpx import ASGITransport, AsyncClient

# Ensure isolated test DB & mock driver before importing app
_TMP_DIR = tempfile.mkdtemp(prefix="cloudandroid_test_")
os.environ["DEVICE_DRIVER"] = "mock"
os.environ["DATABASE_URL"] = f"sqlite+aiosqlite:///{(Path(_TMP_DIR) / 'test.db').as_posix()}"
os.environ["DATA_ROOT"] = str(Path(_TMP_DIR) / "phone_data")
os.environ["APKS_ROOT"] = str(Path(_TMP_DIR) / "apks")
os.environ["SCREENSHOTS_ROOT"] = str(Path(_TMP_DIR) / "screenshots")
os.environ["ADMIN_USERNAME"] = "admin"
os.environ["ADMIN_PASSWORD"] = "testpass123"

from app.database import init_db  # noqa: E402
from app.main import app  # noqa: E402
from app.streaming.group_control import group_control_router  # noqa: E402
from app.streaming.scrcpy_protocol import (  # noqa: E402
    ACTION_DOWN,
    encode_inject_keycode,
    encode_inject_scroll,
    encode_inject_text,
    encode_inject_touch,
    encode_ws_video_frame,
    parse_video_packet_header,
)


@pytest.fixture(scope="module")
def event_loop():
    loop = asyncio.new_event_loop()
    yield loop
    loop.close()


@pytest.fixture(scope="module")
async def client():
    await init_db()
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as ac:
        yield ac


async def _auth_headers(client: AsyncClient) -> dict[str, str]:
    resp = await client.post("/api/auth/login", json={"username": "admin", "password": "testpass123"})
    assert resp.status_code == 200
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_scrcpy_binary_protocol():
    touch = encode_inject_touch(ACTION_DOWN, 360, 640, 720, 1280)
    assert len(touch) == 32
    key = encode_inject_keycode(0, 3)
    assert len(key) == 14
    scroll = encode_inject_scroll(360, 640, 720, 1280, 0.0, -0.5)
    assert len(scroll) == 21
    txt = encode_inject_text("hello")
    assert txt.endswith(b"hello")

    # Frame header parsing (config + keyframe bitflags)
    import struct

    hdr = struct.pack(">QI", (1 << 63) | (1 << 62) | 12345, 512)
    pts, is_cfg, is_kf, size = parse_video_packet_header(hdr)
    assert pts == 12345 and is_cfg and is_kf and size == 512
    env = encode_ws_video_frame(1, 3, 12345, b"\x00\x00\x00\x01")
    assert len(env) == 14


@pytest.mark.asyncio
async def test_auth_and_instances_lifecycle(client: AsyncClient):
    # Unauthenticated blocked
    r = await client.get("/api/instances")
    assert r.status_code == 401

    headers = await _auth_headers(client)

    # Seeded mock instances exist
    r = await client.get("/api/instances", headers=headers)
    assert r.status_code == 200
    phones = r.json()
    assert len(phones) >= 5

    # Create a new lite phone
    r = await client.post(
        "/api/instances",
        headers=headers,
        json={"name": "Test-Phone-06", "image_variant": "lite", "mem_limit_mb": 1536, "auto_start": True},
    )
    assert r.status_code == 200
    created = r.json()
    pid = created["id"]
    assert created["status"] == "running"

    # Shell, GSF, Magisk, Screenshot, UI hierarchy
    r_sh = await client.post(
        f"/api/instances/{pid}/shell",
        headers=headers,
        json={"command": "getprop ro.product.model", "as_root": True},
    )
    assert r_sh.status_code == 200 and "Pixel 7" in r_sh.json()["output"]

    r_mag = await client.get(f"/api/instances/{pid}/magisk", headers=headers)
    assert r_mag.status_code == 200 and "MAGISK" in r_mag.json()["magisk_status"]

    r_shot = await client.get(f"/api/instances/{pid}/screenshot", headers=headers)
    assert r_shot.status_code == 200 and r_shot.headers["content-type"] == "image/jpeg"
    assert r_shot.content[:2] == b"\xff\xd8"

    r_ui = await client.get(f"/api/instances/{pid}/ui-hierarchy", headers=headers)
    assert r_ui.status_code == 200 and len(r_ui.json()["nodes"]) > 0

    # Stop, restart, clone, delete
    assert (await client.post(f"/api/instances/{pid}/stop", headers=headers)).json()["status"] == "stopped"
    assert (await client.post(f"/api/instances/{pid}/start", headers=headers)).json()["status"] == "running"

    r_clone = await client.post(
        f"/api/instances/{pid}/clone",
        headers=headers,
        json={"new_name": "Test-Phone-06-Clone", "auto_start": False},
    )
    assert r_clone.status_code == 200
    clone_id = r_clone.json()["id"]

    assert (await client.delete(f"/api/instances/{clone_id}", headers=headers)).status_code == 200
    assert (await client.delete(f"/api/instances/{pid}", headers=headers)).status_code == 200


@pytest.mark.asyncio
async def test_group_control_and_dual_mode_scripts(client: AsyncClient):
    headers = await _auth_headers(client)
    phones = (await client.get("/api/instances", headers=headers)).json()
    target_ids = [phones[0]["id"], phones[1]["id"], phones[2]["id"]]

    # Group control broadcast
    res = await group_control_router.dispatch_event(
        target_ids, {"type": "touch", "action": "tap", "nx": 0.27, "ny": 0.53}, jitter_ms=10, jitter_px=1
    )
    assert res["dispatched"] == 3 and res["errors"] == []

    # List built-in scripts (python, shell, visual)
    scripts = (await client.get("/api/scripts", headers=headers)).json()
    modes = {s["mode"] for s in scripts}
    assert {"python", "shell", "visual"}.issubset(modes)

    # Run Python script on 2 phones
    py_script = next(s for s in scripts if s["mode"] == "python")
    r_run = await client.post(
        f"/api/scripts/{py_script['id']}/run",
        headers=headers,
        json={"phone_ids": target_ids[:2], "concurrency": 2, "stagger_ms": 0},
    )
    assert r_run.status_code == 200
    run_id = r_run.json()["run_id"]

    # Wait until completion
    for _ in range(30):
        tr = (await client.get(f"/api/tasks/{run_id}", headers=headers)).json()
        if tr["status"] in ("completed", "failed", "partial"):
            break
        await asyncio.sleep(0.15)
    assert tr["status"] == "completed"
    assert tr["succeeded_devices"] == 2
    assert all(len(dr["screenshots"]) >= 1 for dr in tr["device_runs"])

    # Run Visual Flow on 2 phones
    vis_script = next(s for s in scripts if s["mode"] == "visual")
    r_vrun = await client.post(
        f"/api/scripts/{vis_script['id']}/run",
        headers=headers,
        json={"phone_ids": target_ids[:2], "concurrency": 2, "stagger_ms": 0},
    )
    assert r_vrun.status_code == 200
    vrun_id = r_vrun.json()["run_id"]
    for _ in range(40):
        vtr = (await client.get(f"/api/tasks/{vrun_id}", headers=headers)).json()
        if vtr["status"] in ("completed", "failed", "partial"):
            break
        await asyncio.sleep(0.2)
    assert vtr["status"] == "completed"
    assert vtr["succeeded_devices"] == 2

    # Schedule creation with Cron validation
    r_sched = await client.post(
        "/api/schedules",
        headers=headers,
        json={
            "name": "每日定时签到",
            "script_id": vis_script["id"],
            "target_phone_ids": target_ids[:2],
            "cron_expr": "0 9 * * *",
            "enabled": True,
        },
    )
    assert r_sched.status_code == 200
    sched_id = r_sched.json()["id"]
    assert r_sched.json()["next_run_at"] is not None
    assert (await client.delete(f"/api/schedules/{sched_id}", headers=headers)).status_code == 200
