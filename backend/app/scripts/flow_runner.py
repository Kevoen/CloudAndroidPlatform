from __future__ import annotations

from typing import Any, Callable

from app.scripts.runtime_context import DeviceScriptContext


def run_visual_flow(
    flow_data: dict[str, Any],
    ctx: DeviceScriptContext,
    on_step: Callable[[str], None],
) -> None:
    """
    Execute a React Flow visual automation graph (nodes + edges) on a single device.
    Supports action nodes, conditional branches (`if_text_exists`), and loops (`loop`).
    """
    nodes_list = flow_data.get("nodes") or []
    edges_list = flow_data.get("edges") or []
    if not nodes_list:
        ctx.log("可视化流程为空，跳过执行")
        return

    node_map: dict[str, dict[str, Any]] = {str(n["id"]): n for n in nodes_list}
    incoming: set[str] = {str(e["target"]) for e in edges_list if e.get("target")}

    # Pick explicit start node, or fallback to first root node
    current_id: str | None = None
    for n in nodes_list:
        if (n.get("data") or {}).get("nodeType") == "start":
            current_id = str(n["id"])
            break
    if current_id is None:
        roots = [str(n["id"]) for n in nodes_list if str(n["id"]) not in incoming]
        current_id = roots[0] if roots else str(nodes_list[0]["id"])

    def _next_target(src_id: str, handle: str | None = None) -> str | None:
        if handle is not None:
            for e in edges_list:
                if str(e.get("source")) == src_id and str(e.get("sourceHandle") or "") == handle:
                    return str(e["target"])
        for e in edges_list:
            if str(e.get("source")) == src_id and (handle is None or not e.get("sourceHandle")):
                return str(e["target"])
        return None

    loop_counters: dict[str, int] = {}
    max_steps = 500
    step_count = 0

    while current_id is not None:
        ctx._check_cancel()
        step_count += 1
        if step_count > max_steps:
            raise RuntimeError(f"可视化流程超过最大执行步数限制 ({max_steps})，可能存在死循环")

        node = node_map.get(current_id)
        if node is None:
            break

        data = node.get("data") or {}
        ntype = str(data.get("nodeType") or node.get("type") or "action")
        label = str(data.get("label") or ntype)
        on_step(f"[{current_id}] {label}")
        ctx.log(f"▶ 节点 {label} ({ntype})")

        if ntype == "start":
            current_id = _next_target(current_id)
            continue

        if ntype == "sleep":
            secs = float(data.get("seconds", 1.0))
            ctx.sleep(secs)
            current_id = _next_target(current_id)

        elif ntype == "click_xy":
            x = float(data.get("x", 0.5))
            y = float(data.get("y", 0.5))
            ctx.click(x, y)
            ctx.log(f"  已点击坐标 ({x}, {y})")
            current_id = _next_target(current_id)

        elif ntype == "click_text":
            text = str(data.get("text", ""))
            timeout = float(data.get("timeout", 5.0))
            ok = ctx.click_text(text, timeout=timeout)
            if not ok and data.get("fail_on_miss", False):
                raise RuntimeError(f"未找到文本控件: {text}")
            ctx.log(f"  点击文本「{text}」: {'成功' if ok else '未找到(已跳过)'}")
            current_id = _next_target(current_id)

        elif ntype == "click_id":
            rid = str(data.get("resource_id", ""))
            timeout = float(data.get("timeout", 5.0))
            ok = ctx.click_id(rid, timeout=timeout)
            if not ok and data.get("fail_on_miss", False):
                raise RuntimeError(f"未找到控件 ID: {rid}")
            ctx.log(f"  点击控件 ID「{rid}」: {'成功' if ok else '未找到(已跳过)'}")
            current_id = _next_target(current_id)

        elif ntype == "swipe":
            ctx.swipe(
                float(data.get("x1", 0.5)),
                float(data.get("y1", 0.75)),
                float(data.get("x2", 0.5)),
                float(data.get("y2", 0.25)),
                int(data.get("duration_ms", 300)),
            )
            ctx.log("  已执行滑动")
            current_id = _next_target(current_id)

        elif ntype == "input_text":
            txt = str(data.get("text", ""))
            ctx.input_text(txt)
            ctx.log(f"  已输入文本: {txt}")
            current_id = _next_target(current_id)

        elif ntype == "keyevent":
            key = str(data.get("key", "HOME"))
            ctx.keyevent(key)
            ctx.log(f"  已发送按键: {key}")
            current_id = _next_target(current_id)

        elif ntype == "start_app":
            pkg = str(data.get("package_name", ""))
            ctx.start_app(pkg)
            ctx.log(f"  启动应用: {pkg}")
            current_id = _next_target(current_id)

        elif ntype == "stop_app":
            pkg = str(data.get("package_name", ""))
            ctx.stop_app(pkg)
            ctx.log(f"  停止应用: {pkg}")
            current_id = _next_target(current_id)

        elif ntype == "clear_app":
            pkg = str(data.get("package_name", ""))
            ctx.clear_app(pkg)
            ctx.log(f"  清理应用数据: {pkg}")
            current_id = _next_target(current_id)

        elif ntype == "wait_text":
            text = str(data.get("text", ""))
            timeout = float(data.get("timeout", 10.0))
            found = ctx.wait_text(text, timeout=timeout)
            ctx.log(f"  等待文本「{text}」: {'已出现' if found else '超时'}")
            if not found and data.get("fail_on_timeout", False):
                raise RuntimeError(f"等待文本超时: {text}")
            current_id = _next_target(current_id)

        elif ntype == "if_text_exists":
            text = str(data.get("text", ""))
            exists = ctx.text_exists(text)
            ctx.log(f"  条件判断「{text}」存在? -> {'是 (True)' if exists else '否 (False)'}")
            branch = "true" if exists else "false"
            current_id = _next_target(current_id, handle=branch)

        elif ntype == "loop":
            target_count = max(1, int(data.get("count", 3)))
            used = loop_counters.get(current_id, 0)
            if used < target_count:
                loop_counters[current_id] = used + 1
                ctx.log(f"  循环第 {used + 1}/{target_count} 次")
                current_id = _next_target(current_id, handle="body")
            else:
                loop_counters[current_id] = 0
                ctx.log("  循环结束")
                current_id = _next_target(current_id, handle="done")

        elif ntype == "shell":
            cmd = str(data.get("command", ""))
            as_root = bool(data.get("as_root", False))
            out = ctx.su(cmd) if as_root else ctx.shell(cmd)
            ctx.log(f"  命令输出: {out.strip()[:300]}")
            current_id = _next_target(current_id)

        elif ntype == "screenshot":
            label_name = str(data.get("label_name", "step"))
            url = ctx.screenshot(label_name)
            ctx.log(f"  已保存截图: {url}")
            current_id = _next_target(current_id)

        else:
            ctx.log(f"  [WARN] 未知节点类型 {ntype}，自动跳过")
            current_id = _next_target(current_id)

    ctx.log("✓ 可视化流程执行完毕")
