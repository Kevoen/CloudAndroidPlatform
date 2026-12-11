from __future__ import annotations

import json
import secrets
from typing import AsyncGenerator

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

from app.config import settings
from app.models.tables import Base, CloudPhone, DeviceGroup, Script, User

engine = create_async_engine(settings.database_url, echo=False, future=True)
AsyncSessionLocal = async_sessionmaker(engine, expire_on_commit=False, class_=AsyncSession)


async def get_db() -> AsyncGenerator[AsyncSession, None]:
    async with AsyncSessionLocal() as session:
        yield session


BUILTIN_PYTHON_HEALTH = '''"""检测云手机系统信息、Magisk Root 状态与 Google Play 服务健康检查"""
ctx.log("开始检测云手机环境...")
model = ctx.shell("getprop ro.product.model").strip()
android_ver = ctx.shell("getprop ro.build.version.release").strip()
ctx.log(f"设备型号: {model} | Android 版本: {android_ver}")

magisk_ver = ctx.su("magisk -v || su -v").strip()
ctx.log(f"Magisk / Root 状态: {magisk_ver or '未检测到 Root'}")

gsf_id = ctx.get_gsf_id()
ctx.log(f"Google Play GSF Android ID: {gsf_id or '尚未初始化 GApps'}")

ctx.screenshot("env_check")
ctx.log("环境检测与截图已完成")
'''

BUILTIN_PYTHON_CHECKIN = '''"""示例自动化脚本：打开应用、识别控件点击签到并截图存档"""
app_name = ctx.params.get("app_name", "每日签到")
ctx.log(f"准备启动应用: {app_name}")

ctx.keyevent("HOME")
ctx.sleep(0.5)

if ctx.click_text(app_name, timeout=5):
    ctx.log(f"已点击进入「{app_name}」")
    ctx.sleep(0.8)
else:
    ctx.log(f"桌面未找到「{app_name}」，尝试通过包名启动")
    ctx.start_app("com.demo.checkin")
    ctx.sleep(0.8)

if ctx.wait_text("立即签到", timeout=5):
    ctx.click_text("立即签到")
    ctx.sleep(0.6)
    ctx.screenshot("checkin_result")
    ctx.log("签到点击完成，已保存结果截图")
else:
    ctx.screenshot("checkin_already_done")
    ctx.log("未找到「立即签到」按钮（可能已完成签到）")
'''

BUILTIN_SHELL_ROOT = '''# 通过 ADB / Magisk Root 批量检查网络与系统属性
echo "=== 设备信息 ==="
getprop ro.product.model
getprop ro.serialno
echo "=== Magisk Root 检测 ==="
su -c "id && magisk -v"
echo "=== 内存占用 ==="
free -m | head -n 2
'''

BUILTIN_VISUAL_FLOW = {
    "nodes": [
        {
            "id": "start",
            "type": "start",
            "position": {"x": 80, "y": 140},
            "data": {"label": "开始", "nodeType": "start"},
        },
        {
            "id": "n1",
            "type": "action",
            "position": {"x": 280, "y": 140},
            "data": {"label": "回到桌面", "nodeType": "keyevent", "key": "HOME"},
        },
        {
            "id": "n2",
            "type": "action",
            "position": {"x": 500, "y": 140},
            "data": {"label": "点击「每日签到」", "nodeType": "click_text", "text": "每日签到", "timeout": 5},
        },
        {
            "id": "n3",
            "type": "action",
            "position": {"x": 730, "y": 140},
            "data": {"label": "等待 1 秒", "nodeType": "sleep", "seconds": 1},
        },
        {
            "id": "n4",
            "type": "condition",
            "position": {"x": 940, "y": 140},
            "data": {"label": "是否存在「立即签到」", "nodeType": "if_text_exists", "text": "立即签到"},
        },
        {
            "id": "n5",
            "type": "action",
            "position": {"x": 1200, "y": 60},
            "data": {"label": "点击「立即签到」", "nodeType": "click_text", "text": "立即签到", "timeout": 3},
        },
        {
            "id": "n6",
            "type": "action",
            "position": {"x": 1440, "y": 140},
            "data": {"label": "截图留证", "nodeType": "screenshot", "label_name": "flow_checkin"},
        },
    ],
    "edges": [
        {"id": "e0", "source": "start", "target": "n1"},
        {"id": "e1", "source": "n1", "target": "n2"},
        {"id": "e2", "source": "n2", "target": "n3"},
        {"id": "e3", "source": "n3", "target": "n4"},
        {"id": "e4", "source": "n4", "sourceHandle": "true", "target": "n5", "label": "是"},
        {"id": "e5", "source": "n4", "sourceHandle": "false", "target": "n6", "label": "否"},
        {"id": "e6", "source": "n5", "target": "n6"},
    ],
}


async def init_db() -> None:
    from app.auth.security import hash_password

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    async with AsyncSessionLocal() as db:
        # Seed default admin
        existing_admin = (
            await db.execute(select(User).where(User.username == settings.admin_username))
        ).scalar_one_or_none()
        if not existing_admin:
            db.add(
                User(
                    username=settings.admin_username,
                    password_hash=hash_password(settings.admin_password),
                    role="admin",
                    is_active=True,
                )
            )

        # Seed default device groups
        group_count = len((await db.execute(select(DeviceGroup))).scalars().all())
        default_group_id = None
        if group_count == 0:
            g1 = DeviceGroup(name="主力业务组", description="带 Google Play + Magisk 的全量云手机", color="#3b82f6")
            g2 = DeviceGroup(name="轻量自动化组", description="无 GApps 轻量高密度实例", color="#10b981")
            db.add_all([g1, g2])
            await db.flush()
            default_group_id = g1.id

        # Seed built-in scripts & visual workflow templates
        script_count = len((await db.execute(select(Script))).scalars().all())
        if script_count == 0:
            db.add_all(
                [
                    Script(
                        name="环境与 Magisk/Play 体检",
                        description="检查设备型号、Android 12 版本、Magisk Root 状态并提取 Play Protect GSF ID",
                        mode="python",
                        code=BUILTIN_PYTHON_HEALTH,
                        tags="内置,诊断,Magisk,GApps",
                        default_params_json="{}",
                        is_builtin=True,
                    ),
                    Script(
                        name="Python 自动签到示例",
                        description="基于控件文本自动打开应用、点击「立即签到」并保存截图",
                        mode="python",
                        code=BUILTIN_PYTHON_CHECKIN,
                        tags="内置,Python,UI自动化",
                        default_params_json=json.dumps({"app_name": "每日签到"}, ensure_ascii=False),
                        is_builtin=True,
                    ),
                    Script(
                        name="Root Shell 系统巡检",
                        description="使用 ADB + Magisk su 批量查看设备属性、Root 身份与内存使用",
                        mode="shell",
                        code=BUILTIN_SHELL_ROOT,
                        tags="内置,Shell,Root",
                        default_params_json="{}",
                        is_builtin=True,
                    ),
                    Script(
                        name="可视化自动签到流程",
                        description="拖拽式可视化工作流示例：返回桌面 -> 打开应用 -> 条件判断 -> 点击签到 -> 截图",
                        mode="visual",
                        code="",
                        flow_json=json.dumps(BUILTIN_VISUAL_FLOW, ensure_ascii=False),
                        tags="内置,可视化,流程编排",
                        default_params_json="{}",
                        is_builtin=True,
                    ),
                ]
            )

        # In mock mode, seed 5 realistic simulated phones so the wall is ready to explore immediately
        if settings.device_driver == "mock":
            phone_count = len((await db.execute(select(CloudPhone))).scalars().all())
            if phone_count == 0:
                presets = [
                    ("Pixel-A12-01", "full", "Pixel 7", "google", "running", default_group_id),
                    ("Pixel-A12-02", "full", "Pixel 7 Pro", "google", "running", default_group_id),
                    ("Pixel-A12-03", "full", "Pixel 6a", "google", "running", default_group_id),
                    ("Pixel-A12-04", "full", "Galaxy S22", "samsung", "running", default_group_id),
                    ("Lite-Bot-05", "lite", "OnePlus 10", "OnePlus", "running", None),
                ]
                for idx, (name, variant, model, brand, st, gid) in enumerate(presets, start=1):
                    serial = f"CA12MOCK{idx:04d}{secrets.token_hex(2).upper()}"
                    db.add(
                        CloudPhone(
                            name=name,
                            driver="mock",
                            image_variant=variant,
                            image_name=settings.resolve_image(variant),
                            container_id=f"mock-ctr-{idx:02d}-{secrets.token_hex(4)}",
                            container_name=f"cloudandroid-mock-{idx:02d}",
                            adb_host=f"172.28.0.{10 + idx}",
                            adb_port=5555,
                            status=st,
                            width=720,
                            height=1280,
                            dpi=320,
                            fps=20,
                            mem_limit_mb=2304 if variant == "full" else 1536,
                            cpu_cores=2.0,
                            gpu_mode="guest",
                            device_model=model,
                            device_brand=brand,
                            device_serial=serial,
                            gsf_id=f"389412098471203{idx:04d}" if variant == "full" else "",
                            magisk_status="27.0:MAGISKSU",
                            group_id=gid,
                        )
                    )

        await db.commit()
