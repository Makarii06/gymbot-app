from typing import List

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.future import select

from app.auth import get_current_user
from app.database import get_db
from app.models import Tag, User, UserTag
from app.schemas import TagCreate, TagResponse

router = APIRouter(prefix="/api/tags", tags=["Tags"])


@router.get("/", response_model=List[TagResponse])
async def get_tags(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    sys_result = await db.execute(select(Tag).where(Tag.is_system == True))
    system_tags = sys_result.scalars().all()

    user_result = await db.execute(
        select(Tag)
        .join(UserTag, UserTag.tag_id == Tag.id)
        .where(UserTag.user_id == current_user.id, Tag.is_system == False)
    )
    user_tags = user_result.scalars().all()

    seen_ids: set[int] = set()
    result = []
    for tag in list(system_tags) + list(user_tags):
        if tag.id not in seen_ids:
            seen_ids.add(tag.id)
            result.append(tag)

    return sorted(result, key=lambda t: (not t.is_system, t.name))


@router.post("/", response_model=TagResponse)
async def create_or_link_tag(
    payload: TagCreate,
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    tag_name = payload.name.strip().lower()
    if not tag_name:
        raise HTTPException(status_code=400, detail="Назва тегу не може бути порожньою")

    tag_result = await db.execute(select(Tag).where(Tag.name == tag_name))
    tag = tag_result.scalar_one_or_none()

    if not tag:
        tag = Tag(name=tag_name, is_system=False)
        db.add(tag)
        await db.flush()

    if not tag.is_system:
        ut_result = await db.execute(
            select(UserTag).where(
                UserTag.user_id == current_user.id,
                UserTag.tag_id == tag.id,
            )
        )
        if not ut_result.scalar_one_or_none():
            db.add(UserTag(user_id=current_user.id, tag_id=tag.id))

    await db.commit()
    await db.refresh(tag)
    return tag
