from __future__ import annotations

import asyncio
import json
import threading
from datetime import datetime, timezone
from typing import Any

from fastapi import WebSocket
from sqlalchemy import select

from app.database import AsyncSessionLocal
from app.models.tables import CloudPhone, Script, TaskDeviceRun, TaskRun
from app.scripts.code_runner import run_python_script, run_shell_script
from app.scripts.flow_runner import run_visual_flow
from app.scripts.runtime_context import DeviceScriptContext, ScriptCancelledError


class TaskExecutor:
    """
    Executes Code Scripts (Python/Shell) and Visual Flows across 1 or N cloud phones
    with configurable concurrency, stagger delay, cancellation, DB persistence, and live WS logs.
    """

    def __init__(self) -> None:
        self._cancel_flags: dict[str, threading.Event] = {}
        self._subscribers: dict[str, set[WebSocket]] = {}
        self._bg_tasks: dict[str, asyncio.Task] = {}

    def subscribe(self, run_id: str, ws: WebSocket) -> None:
        self._subscribers.setdefault(run_id, set()).add(ws)

    def unsubscribe(self, run_id: str, ws: WebSocket) -> None:
        subs = self._subscribers.get(run_id)
        if subs:
            subs.discard(ws)
            if not subs:
                self._subscribers.pop(run_id, None)

    async def _emit(self, run_id: str, event: dict[str, Any]) -> None:
        subs = list(self._subscribers.get(run_id, set()))
        dead: list[WebSocket] = []
        for ws in subs:
            try:
                await ws.send_json(event)
            except Exception:
                dead.append(ws)
        for ws in dead:
            self.unsubscribe(run_id, ws)

    def cancel_run(self, run_id: str) -> bool:
        flag = self._cancel_flags.get(run_id)
        if flag:
            flag.set()
            return True
        return False

    async def start_run(
        self,
        *,
        script_id: str | None,
        script_name: str,
        script_mode: str,
        code: str,
        flow_json: dict[str, Any],
        phone_ids: list[str],
        params: dict[str, Any],
        concurrency: int = 3,
        stagger_ms: int = 300,
        trigger_type: str = "manual",
    ) -> str:
        async with AsyncSessionLocal() as db:
            phones = (
                await db.execute(select(CloudPhone).where(CloudPhone.id.in_(phone_ids)))
            ).scalars().all()
            if not phones:
                raise ValueError("未找到任何有效的目标云手机")

            task_run = TaskRun(
                script_id=script_id,
                script_name=script_name,
                script_mode=script_mode,
                trigger_type=trigger_type,
                concurrency=concurrency,
                stagger_ms=stagger_ms,
                params_json=json.dumps(params, ensure_ascii=False),
                status="running",
                total_devices=len(phones),
                succeeded_devices=0,
                failed_devices=0,
            )
            db.add(task_run)
            await db.flush()

            device_run_map: list[tuple[str, CloudPhone]] = []
            for p in phones:
                dr = TaskDeviceRun(
                    task_run_id=task_run.id,
                    phone_id=p.id,
                    phone_name=p.name,
                    status="pending",
                )
                db.add(dr)
                await db.flush()
                device_run_map.append((dr.id, p))

            await db.commit()
            run_id = task_run.id

        cancel_flag = threading.Event()
        self._cancel_flags[run_id] = cancel_flag

        task = asyncio.create_task(
            self._execute_batch(
                run_id=run_id,
                script_mode=script_mode,
                code=code,
                flow_json=flow_json,
                device_runs=device_run_map,
                params=params,
                concurrency=max(1, concurrency),
                stagger_ms=max(0, stagger_ms),
                cancel_flag=cancel_flag,
            )
        )
        self._bg_tasks[run_id] = task
        return run_id

    async def start_script_by_id(
        self,
        script_id: str,
        phone_ids: list[str],
        group_id: str | None = None,
        params: dict[str, Any] | None = None,
        concurrency: int = 3,
        stagger_ms: int = 300,
        trigger_type: str = "manual",
    ) -> str:
        async with AsyncSessionLocal() as db:
            script = (await db.execute(select(Script).where(Script.id == script_id))).scalar_one_or_none()
            if not script:
                raise ValueError("脚本不存在")
            target_ids = list(phone_ids)
            if group_id:
                group_phones = (
                    await db.execute(select(CloudPhone.id).where(CloudPhone.group_id == group_id))
                ).scalars().all()
                target_ids.extend(group_phones)
            target_ids = list(dict.fromkeys(target_ids))
            if not target_ids:
                raise ValueError("请至少选择一台目标云手机或包含设备的分组")

            merged_params = json.loads(script.default_params_json or "{}")
            if params:
                merged_params.update(params)

            flow_dict = json.loads(script.flow_json or "{}") if script.mode == "visual" else {}

        return await self.start_run(
            script_id=script.id,
            script_name=script.name,
            script_mode=script.mode,
            code=script.code,
            flow_json=flow_dict,
            phone_ids=target_ids,
            params=merged_params,
            concurrency=concurrency,
            stagger_ms=stagger_ms,
            trigger_type=trigger_type,
        )

    async def _execute_batch(
        self,
        *,
        run_id: str,
        script_mode: str,
        code: str,
        flow_json: dict[str, Any],
        device_runs: list[tuple[str, CloudPhone]],
        params: dict[str, Any],
        concurrency: int,
        stagger_ms: int,
        cancel_flag: threading.Event,
    ) -> None:
        loop = asyncio.get_running_loop()
        sem = asyncio.Semaphore(concurrency)
        succeeded = 0
        failed = 0

        async def _run_one(idx: int, dr_id: str, phone: CloudPhone) -> None:
            nonlocal succeeded, failed
            if stagger_ms > 0 and idx > 0:
                await asyncio.sleep((stagger_ms * idx) / 1000.0)

            async with sem:
                logs_buf: list[str] = []
                shots_buf: list[str] = []
                now_start = datetime.now(timezone.utc)

                async with AsyncSessionLocal() as db:
                    dr = await db.get(TaskDeviceRun, dr_id)
                    if dr:
                        dr.status = "running"
                        dr.started_at = now_start
                        await db.commit()

                await self._emit(
                    run_id,
                    {"type": "device_status", "phone_id": phone.id, "phone_name": phone.name, "status": "running"},
                )

                def _on_log(msg: str) -> None:
                    ts = datetime.now().strftime("%H:%M:%S")
                    line = f"[{ts}] {msg}"
                    logs_buf.append(line)
                    asyncio.run_coroutine_threadsafe(
                        self._emit(run_id, {"type": "log", "phone_id": phone.id, "line": line}),
                        loop,
                    )

                def _on_step(step_name: str) -> None:
                    asyncio.run_coroutine_threadsafe(
                        self._emit(run_id, {"type": "step", "phone_id": phone.id, "step": step_name}),
                        loop,
                    )

                def _on_shot(url: str) -> None:
                    shots_buf.append(url)
                    asyncio.run_coroutine_threadsafe(
                        self._emit(run_id, {"type": "screenshot", "phone_id": phone.id, "url": url}),
                        loop,
                    )

                status = "succeeded"
                error_msg = ""

                if phone.status != "running":
                    status = "failed"
                    error_msg = f"云手机 {phone.name} 当前未处于运行状态 ({phone.status})"
                    _on_log(f"[ERROR] {error_msg}")
                else:
                    ctx = DeviceScriptContext(
                        phone=phone,
                        loop=loop,
                        params=params,
                        on_log=_on_log,
                        on_screenshot=_on_shot,
                        cancel_event=cancel_flag,
                    )
                    try:
                        if script_mode == "python":
                            await asyncio.to_thread(run_python_script, code, ctx, _on_step)
                        elif script_mode == "shell":
                            await asyncio.to_thread(run_shell_script, code, ctx, _on_step)
                        elif script_mode == "visual":
                            await asyncio.to_thread(run_visual_flow, flow_json, ctx, _on_step)
                        else:
                            raise ValueError(f"不支持的脚本模式: {script_mode}")
                    except ScriptCancelledError as exc:
                        status = "cancelled"
                        error_msg = str(exc)
                        _on_log(f"[CANCELLED] {error_msg}")
                    except Exception as exc:
                        status = "failed"
                        error_msg = str(exc)
                        _on_log(f"[FAILED] {error_msg}")

                if status == "succeeded":
                    succeeded += 1
                else:
                    failed += 1

                async with AsyncSessionLocal() as db:
                    dr = await db.get(TaskDeviceRun, dr_id)
                    if dr:
                        dr.status = status
                        dr.logs = "\n".join(logs_buf)
                        dr.screenshots_json = json.dumps(shots_buf, ensure_ascii=False)
                        dr.error_message = error_msg
                        dr.finished_at = datetime.now(timezone.utc)
                        await db.commit()

                await self._emit(
                    run_id,
                    {
                        "type": "device_status",
                        "phone_id": phone.id,
                        "phone_name": phone.name,
                        "status": status,
                        "error": error_msg,
                    },
                )

        try:
            await asyncio.gather(*(_run_one(i, dr_id, p) for i, (dr_id, p) in enumerate(device_runs)))
            if cancel_flag.is_set():
                final_status = "cancelled"
            elif failed == 0:
                final_status = "completed"
            elif succeeded > 0:
                final_status = "partial"
            else:
                final_status = "failed"
        except Exception:
            final_status = "failed"
        finally:
            async with AsyncSessionLocal() as db:
                tr = await db.get(TaskRun, run_id)
                if tr:
                    tr.status = final_status
                    tr.succeeded_devices = succeeded
                    tr.failed_devices = failed
                    tr.finished_at = datetime.now(timezone.utc)
                    await db.commit()

            await self._emit(
                run_id,
                {
                    "type": "run_finished",
                    "status": final_status,
                    "succeeded": succeeded,
                    "failed": failed,
                },
            )
            self._cancel_flags.pop(run_id, None)
            self._bg_tasks.pop(run_id, None)


task_executor = TaskExecutor()
