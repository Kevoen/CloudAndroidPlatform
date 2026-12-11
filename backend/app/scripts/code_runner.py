from __future__ import annotations

import traceback
from typing import Callable

from app.scripts.runtime_context import DeviceScriptContext, ScriptCancelledError


def run_python_script(
    code: str,
    ctx: DeviceScriptContext,
    on_step: Callable[[str], None],
) -> None:
    """Execute a user Python automation script with injected `ctx` and `print` bridged to live logs."""
    on_step("执行 Python 脚本")

    def _safe_print(*args, **kwargs):
        sep = kwargs.get("sep", " ")
        ctx.log(sep.join(str(a) for a in args))

    env: dict = {
        "__builtins__": __builtins__,
        "__name__": "__main__",
        "ctx": ctx,
        "device": ctx,
        "params": ctx.params,
        "print": _safe_print,
    }
    try:
        compiled = compile(code, "<cloudandroid_script>", "exec")
        exec(compiled, env, env)
    except ScriptCancelledError:
        raise
    except Exception as exc:
        tb = traceback.format_exc()
        ctx.log(f"[ERROR] 脚本异常:\n{tb}")
        try:
            ctx.screenshot("error")
        except Exception:
            pass
        raise RuntimeError(f"Python 脚本执行失败: {exc}") from exc


def run_shell_script(
    code: str,
    ctx: DeviceScriptContext,
    on_step: Callable[[str], None],
) -> None:
    """Execute ADB / Magisk Root shell lines sequentially with live output streaming."""
    lines = [ln.strip() for ln in code.splitlines() if ln.strip() and not ln.strip().startswith("#")]
    if not lines:
        ctx.log("脚本内容为空")
        return

    for idx, line in enumerate(lines, start=1):
        ctx._check_cancel()
        on_step(f"Shell [{idx}/{len(lines)}]: {line[:48]}")
        ctx.log(f"$ {line}")
        if line.startswith("su -c "):
            inner = line[6:].strip().strip("'\"")
            out = ctx.su(inner)
        else:
            out = ctx.shell(line)
        if out.strip():
            for out_line in out.strip().splitlines():
                ctx.log(f"  {out_line}")
