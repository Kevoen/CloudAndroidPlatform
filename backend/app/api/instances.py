from __future__ import annotations

import asyncio
import secrets

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.config import settings
from app.database import get_db
from app.drivers.factory import get_driver
from app.models.tables import CloudPhone, User
from app.schemas import (
    BatchActionRequest,
    PhoneBatchCreateRequest,
    PhoneCloneRequest,
    PhoneCreateRequest,
    PhoneOut,
    PhoneShellRequest,
    PhoneUpdateRequest,
)
from app.streaming.preview_broadcaster import preview_broadcaster
from app.streaming.scrcpy_manager import scrcpy_manager

router = APIRouter(prefix="/api/instances", tags=["instances"])


async def _to_phone_out(phone: CloudPhone, include_stats: bool = False) -> PhoneOut:
    data = PhoneOut.model_validate(phone)
    if include_stats:
        data.stats = await get_driver().get_stats(phone)
    return data


@router.get("", response_model=list[PhoneOut])
async def list_instances(
    include_stats: bool = Query(default=True),
    group_id: str | None = Query(default=None),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    stmt = select(CloudPhone).order_by(CloudPhone.created_at.asc())
    if group_id:
        stmt = stmt.where(CloudPhone.group_id == group_id)
    phones = (await db.execute(stmt)).scalars().all()
    driver = get_driver()

    # Sync live container statuses on redroid driver
    if settings.device_driver == "redroid" and phones:
        statuses = await asyncio.gather(*(driver.sync_status(p) for p in phones))
        changed = False
        for p, live_st in zip(phones, statuses):
            if p.status != live_st:
                p.status = live_st
                changed = True
        if changed:
            await db.commit()

    if include_stats and phones:
        stats_list = await asyncio.gather(*(driver.get_stats(p) for p in phones))
        out = []
        for p, st in zip(phones, stats_list):
            item = PhoneOut.model_validate(p)
            item.stats = st
            out.append(item)
        return out
    return [PhoneOut.model_validate(p) for p in phones]


@router.post("", response_model=PhoneOut)
async def create_instance(
    payload: PhoneCreateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exists = (
        await db.execute(select(CloudPhone).where(CloudPhone.name == payload.name))
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail=f"云手机名称 {payload.name} 已存在")

    driver = get_driver()
    phone = CloudPhone(
        name=payload.name,
        driver=driver.name,
        image_variant=payload.image_variant,
        image_name=settings.resolve_image(payload.image_variant, payload.custom_image),
        width=payload.width,
        height=payload.height,
        dpi=payload.dpi,
        fps=payload.fps,
        mem_limit_mb=payload.mem_limit_mb,
        cpu_cores=payload.cpu_cores,
        gpu_mode=payload.gpu_mode,
        device_model=payload.device_model,
        device_brand=payload.device_brand,
        device_serial=payload.device_serial or f"CA12{secrets.token_hex(4).upper()}",
        proxy_url=payload.proxy_url,
        group_id=payload.group_id or None,
        status="creating",
    )
    db.add(phone)
    await db.flush()

    try:
        meta = await driver.create_instance(phone, auto_start=payload.auto_start)
        for k, v in meta.items():
            if hasattr(phone, k):
                setattr(phone, k, v)
        await db.commit()
        await db.refresh(phone)
    except Exception as exc:
        await db.rollback()
        raise HTTPException(status_code=500, detail=f"创建云手机失败: {exc}") from exc

    return await _to_phone_out(phone, include_stats=True)


@router.post("/batch", response_model=list[PhoneOut])
async def batch_create_instances(
    payload: PhoneBatchCreateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    existing_names = set((await db.execute(select(CloudPhone.name))).scalars().all())
    created: list[PhoneOut] = []
    idx = 1
    for _ in range(payload.count):
        while f"{payload.prefix}-{idx:02d}" in existing_names:
            idx += 1
        name = f"{payload.prefix}-{idx:02d}"
        existing_names.add(name)
        single = PhoneCreateRequest(
            name=name,
            image_variant=payload.image_variant,
            custom_image=payload.custom_image,
            width=payload.width,
            height=payload.height,
            dpi=payload.dpi,
            fps=payload.fps,
            mem_limit_mb=payload.mem_limit_mb,
            cpu_cores=payload.cpu_cores,
            gpu_mode=payload.gpu_mode,
            device_model=payload.device_model,
            device_brand=payload.device_brand,
            group_id=payload.group_id,
            auto_start=payload.auto_start,
        )
        created.append(await create_instance(single, _, db))
        idx += 1
    return created


@router.post("/batch-action")
async def batch_action(
    payload: BatchActionRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phones = (
        await db.execute(select(CloudPhone).where(CloudPhone.id.in_(payload.phone_ids)))
    ).scalars().all()
    driver = get_driver()
    results = []
    for phone in phones:
        try:
            if payload.action == "start":
                meta = await driver.start_instance(phone)
                for k, v in meta.items():
                    if hasattr(phone, k):
                        setattr(phone, k, v)
                phone.status = "running"
            elif payload.action == "stop":
                scrcpy_manager.close_device(phone.id)
                await driver.stop_instance(phone)
                phone.status = "stopped"
            elif payload.action == "restart":
                scrcpy_manager.close_device(phone.id)
                meta = await driver.restart_instance(phone)
                for k, v in meta.items():
                    if hasattr(phone, k):
                        setattr(phone, k, v)
                phone.status = "running"
            elif payload.action == "delete":
                scrcpy_manager.close_device(phone.id)
                await driver.delete_instance(phone)
                await db.delete(phone)
            results.append({"phone_id": phone.id, "ok": True})
        except Exception as exc:
            results.append({"phone_id": phone.id, "ok": False, "error": str(exc)})
    await db.commit()
    return {"results": results}


@router.get("/{phone_id}", response_model=PhoneOut)
async def get_instance(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    return await _to_phone_out(phone, include_stats=True)


@router.patch("/{phone_id}", response_model=PhoneOut)
async def update_instance(
    phone_id: str,
    payload: PhoneUpdateRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    if payload.name is not None:
        phone.name = payload.name
    if payload.group_id is not None:
        phone.group_id = payload.group_id or None
    if payload.mem_limit_mb is not None:
        phone.mem_limit_mb = payload.mem_limit_mb
    if payload.cpu_cores is not None:
        phone.cpu_cores = payload.cpu_cores
    if payload.fps is not None:
        phone.fps = payload.fps
    if payload.proxy_url is not None:
        phone.proxy_url = payload.proxy_url
        if phone.status == "running":
            await get_driver().apply_proxy(phone, payload.proxy_url)
    await db.commit()
    await db.refresh(phone)
    return await _to_phone_out(phone, include_stats=True)


@router.post("/{phone_id}/start", response_model=PhoneOut)
async def start_instance(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    meta = await get_driver().start_instance(phone)
    for k, v in meta.items():
        if hasattr(phone, k):
            setattr(phone, k, v)
    phone.status = "running"
    await db.commit()
    await db.refresh(phone)
    preview_broadcaster.request_immediate_refresh([phone.id])
    return await _to_phone_out(phone, include_stats=True)


@router.post("/{phone_id}/stop", response_model=PhoneOut)
async def stop_instance(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    scrcpy_manager.close_device(phone.id)
    await get_driver().stop_instance(phone)
    phone.status = "stopped"
    await db.commit()
    await db.refresh(phone)
    return await _to_phone_out(phone, include_stats=True)


@router.post("/{phone_id}/restart", response_model=PhoneOut)
async def restart_instance(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    scrcpy_manager.close_device(phone.id)
    meta = await get_driver().restart_instance(phone)
    for k, v in meta.items():
        if hasattr(phone, k):
            setattr(phone, k, v)
    phone.status = "running"
    await db.commit()
    await db.refresh(phone)
    preview_broadcaster.request_immediate_refresh([phone.id])
    return await _to_phone_out(phone, include_stats=True)


@router.delete("/{phone_id}")
async def delete_instance(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    scrcpy_manager.close_device(phone.id)
    await get_driver().delete_instance(phone)
    await db.delete(phone)
    await db.commit()
    return {"ok": True}


@router.post("/{phone_id}/clone", response_model=PhoneOut)
async def clone_instance(
    phone_id: str,
    payload: PhoneCloneRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    source = await db.get(CloudPhone, phone_id)
    if not source:
        raise HTTPException(status_code=404, detail="源云手机不存在")
    exists = (
        await db.execute(select(CloudPhone).where(CloudPhone.name == payload.new_name))
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="目标名称已存在")

    target = CloudPhone(
        name=payload.new_name,
        driver=source.driver,
        image_variant=source.image_variant,
        image_name=source.image_name,
        width=source.width,
        height=source.height,
        dpi=source.dpi,
        fps=source.fps,
        mem_limit_mb=source.mem_limit_mb,
        cpu_cores=source.cpu_cores,
        gpu_mode=source.gpu_mode,
        device_model=source.device_model,
        device_brand=source.device_brand,
        device_serial=f"CA12{secrets.token_hex(4).upper()}",
        proxy_url=source.proxy_url,
        group_id=source.group_id,
        status="creating",
    )
    db.add(target)
    await db.flush()
    meta = await get_driver().clone_instance(source, target, auto_start=payload.auto_start)
    for k, v in meta.items():
        if hasattr(target, k):
            setattr(target, k, v)
    await db.commit()
    await db.refresh(target)
    return await _to_phone_out(target, include_stats=True)


@router.post("/{phone_id}/reset", response_model=PhoneOut)
async def reset_instance_data(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    scrcpy_manager.close_device(phone.id)
    meta = await get_driver().reset_data(phone)
    for k, v in meta.items():
        if hasattr(phone, k):
            setattr(phone, k, v)
    await db.commit()
    await db.refresh(phone)
    return await _to_phone_out(phone, include_stats=True)


@router.post("/{phone_id}/shell")
async def exec_shell(
    phone_id: str,
    payload: PhoneShellRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    if phone.status != "running":
        raise HTTPException(status_code=400, detail="云手机未运行")
    code, output = await get_driver().exec_adb_shell(
        phone, payload.command, as_root=payload.as_root, timeout=payload.timeout
    )
    return {"exit_code": code, "output": output}


@router.get("/{phone_id}/gsf-id")
async def fetch_gsf_id(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    if phone.status != "running":
        raise HTTPException(status_code=400, detail="云手机未运行")
    gsf_id = await get_driver().get_gsf_id(phone)
    if gsf_id:
        phone.gsf_id = gsf_id
        await db.commit()
    return {
        "gsf_id": gsf_id,
        "register_url": "https://www.google.com/android/uncertified/",
    }


@router.get("/{phone_id}/magisk")
async def fetch_magisk_status(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    if phone.status != "running":
        raise HTTPException(status_code=400, detail="云手机未运行")
    status_str = await get_driver().check_magisk(phone)
    phone.magisk_status = status_str
    await db.commit()
    return {"magisk_status": status_str}


@router.get("/{phone_id}/screenshot")
async def get_screenshot(
    phone_id: str,
    width: int | None = Query(default=540, ge=160, le=1440),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    jpg = await get_driver().capture_screenshot_jpeg(phone, max_width=width, quality=80)
    return Response(content=jpg, media_type="image/jpeg")


@router.get("/{phone_id}/ui-hierarchy")
async def get_ui_hierarchy(
    phone_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    phone = await db.get(CloudPhone, phone_id)
    if not phone:
        raise HTTPException(status_code=404, detail="云手机不存在")
    if phone.status != "running":
        raise HTTPException(status_code=400, detail="云手机未运行")
    nodes = await get_driver().get_ui_hierarchy(phone)
    return {
        "width": phone.width,
        "height": phone.height,
        "nodes": [n.to_dict() for n in nodes],
    }
