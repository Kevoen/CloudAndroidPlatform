from __future__ import annotations

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.security import get_current_user
from app.database import get_db
from app.models.tables import CloudPhone, DeviceGroup, User
from app.schemas import DeviceGroupCreate, DeviceGroupOut

router = APIRouter(prefix="/api/groups", tags=["groups"])


@router.get("", response_model=list[DeviceGroupOut])
async def list_groups(_: User = Depends(get_current_user), db: AsyncSession = Depends(get_db)):
    groups = (await db.execute(select(DeviceGroup).order_by(DeviceGroup.created_at.asc()))).scalars().all()
    counts_rows = (
        await db.execute(
            select(CloudPhone.group_id, func.count(CloudPhone.id)).group_by(CloudPhone.group_id)
        )
    ).all()
    counts = {gid: cnt for gid, cnt in counts_rows if gid}
    return [
        DeviceGroupOut(
            id=g.id,
            name=g.name,
            description=g.description,
            color=g.color,
            created_at=g.created_at,
            phone_count=counts.get(g.id, 0),
        )
        for g in groups
    ]


@router.post("", response_model=DeviceGroupOut)
async def create_group(
    payload: DeviceGroupCreate,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    exists = (
        await db.execute(select(DeviceGroup).where(DeviceGroup.name == payload.name))
    ).scalar_one_or_none()
    if exists:
        raise HTTPException(status_code=409, detail="分组名称已存在")
    g = DeviceGroup(name=payload.name, description=payload.description, color=payload.color)
    db.add(g)
    await db.commit()
    await db.refresh(g)
    return DeviceGroupOut(
        id=g.id,
        name=g.name,
        description=g.description,
        color=g.color,
        created_at=g.created_at,
        phone_count=0,
    )


@router.delete("/{group_id}")
async def delete_group(
    group_id: str,
    _: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    g = await db.get(DeviceGroup, group_id)
    if not g:
        raise HTTPException(status_code=404, detail="分组不存在")
    await db.delete(g)
    await db.commit()
    return {"ok": True}
