from __future__ import annotations

import asyncio
import secrets
from pathlib import Path

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.config import settings
from app.database import get_db
from app.drivers.factory import get_driver
from app.models.tables import ApkFile, CloudPhone, User
from app.schemas import ApkOut, BatchInstallRequest

router = APIRouter(prefix="/api/apks", tags=["apks"])


@router.get("", response_model=list[ApkOut])
async def list_apks(_: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    rows = (await db.execute(select(ApkFile).order_by(ApkFile.uploaded_at.desc()))).scalars().all()
    return [ApkOut.model_validate(r) for r in rows]


@router.post("", response_model=ApkOut)
async def upload_apk(
    file: UploadFile = File(...),
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    original = file.filename or "app.apk"
    if not original.lower().endswith(".apk"):
        raise HTTPException(status_code=400, detail="仅支持上传 .apk 文件")
    safe_name = f"{secrets.token_hex(6)}_{Path(original).name}"
    dest = Path(settings.apks_root) / safe_name
    dest.parent.mkdir(parents=True, exist_ok=True)
    content = await file.read()
    dest.write_bytes(content)

    apk = ApkFile(
        filename=safe_name,
        original_name=original,
        size_bytes=len(content),
        package_name="",
    )
    db.add(apk)
    await db.commit()
    await db.refresh(apk)
    return ApkOut.model_validate(apk)


@router.delete("/{apk_id}")
async def delete_apk(
    apk_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    apk = await db.get(ApkFile, apk_id)
    if not apk:
        raise HTTPException(status_code=404, detail="APK 不存在")
    path = Path(settings.apks_root) / apk.filename
    if path.exists():
        path.unlink(missing_ok=True)
    await db.delete(apk)
    await db.commit()
    return {"ok": True}


@router.post("/batch-install")
async def batch_install_apk(
    payload: BatchInstallRequest,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    apk = await db.get(ApkFile, payload.apk_id)
    if not apk:
        raise HTTPException(status_code=404, detail="APK 不存在")
    apk_path = Path(settings.apks_root) / apk.filename
    if not apk_path.exists():
        raise HTTPException(status_code=404, detail="APK 文件已丢失")

    phones = (
        await db.execute(select(CloudPhone).where(CloudPhone.id.in_(payload.phone_ids)))
    ).scalars().all()
    driver = get_driver()

    async def _install_one(p: CloudPhone):
        if p.status != "running":
            return {"phone_id": p.id, "phone_name": p.name, "ok": False, "detail": "云手机未运行"}
        try:
            out = await driver.install_apk(p, str(apk_path))
            return {"phone_id": p.id, "phone_name": p.name, "ok": True, "detail": out}
        except Exception as exc:
            return {"phone_id": p.id, "phone_name": p.name, "ok": False, "detail": str(exc)}

    results = await asyncio.gather(*(_install_one(p) for p in phones))
    return {"apk": apk.original_name, "results": results}
