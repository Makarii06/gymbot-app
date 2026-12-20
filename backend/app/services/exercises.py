from datetime import datetime
from typing import Dict, List, Optional, Set

from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import selectinload

from app.models import (
    Exercise,
    ExerciseMedia,
    ExerciseMuscle,
    ExerciseTag,
    MuscleGroup,
    SessionExercise,
    Tag,
    TrainerRelationship,
    TrainingSession,
    User,
    UserExerciseNote,
    UserTag,
    WorkoutExercise,
)
from app.services.storage import StorageService

MUSCLE_HIERARCHY: dict[str, list[str]] = {
    "груди": ["верх грудей", "середина грудей", "низ грудей"],
    "спина": ["найширші", "трапеції", "поперек"],
    "плечі": ["передні дельти", "середні дельти", "задні дельти"],
    "руки": ["біцепс", "трицепс", "передпліччя"],
    "ноги": ["квадрицепс", "біцепс стегна", "сідниці", "ікри"],
    "прес": [],
}


async def seed_muscle_groups(db: AsyncSession) -> list[str]:
    """Ідемпотентно створює ієрархію груп м'язів (корені + підгрупи)."""
    added: list[str] = []
    existing_res = await db.execute(select(MuscleGroup))
    existing_by_name = {g.name: g for g in existing_res.scalars().all()}

    for parent_name, children_names in MUSCLE_HIERARCHY.items():
        parent = existing_by_name.get(parent_name)
        if not parent:
            parent = MuscleGroup(name=parent_name, parent_group_id=None)
            db.add(parent)
            await db.flush()
            existing_by_name[parent_name] = parent
            added.append(parent_name)

        for child_name in children_names:
            child = existing_by_name.get(child_name)
            if not child:
                child = MuscleGroup(name=child_name, parent_group_id=parent.id)
                db.add(child)
                await db.flush()
                existing_by_name[child_name] = child
                added.append(child_name)
            elif child.parent_group_id != parent.id:
                child.parent_group_id = parent.id

    await db.commit()
    return added


def exercise_detail_query():
    return select(Exercise).options(
        selectinload(Exercise.exercise_tags).selectinload(ExerciseTag.tag),
        selectinload(Exercise.muscles).selectinload(ExerciseMuscle.muscle_group),
        selectinload(Exercise.media),
    )


async def get_personal_notes_map(
    db: AsyncSession, user_id: int, exercise_ids: List[int]
) -> Dict[int, str]:
    if not exercise_ids:
        return {}
    res = await db.execute(
        select(UserExerciseNote).where(
            UserExerciseNote.user_id == user_id,
            UserExerciseNote.exercise_id.in_(exercise_ids),
        )
    )
    return {row.exercise_id: row.note for row in res.scalars().all()}


async def get_saved_source_ids(db: AsyncSession, user_id: int) -> Set[int]:
    res = await db.execute(
        select(Exercise.source_exercise_id).where(
            Exercise.owner_id == user_id,
            Exercise.archived_at.is_(None),
            Exercise.source_exercise_id.is_not(None),
        )
    )
    return {sid for sid in res.scalars().all() if sid is not None}


def build_exercise_dict(
    exercise: Exercise,
    personal_notes_map: Optional[Dict[int, str]] = None,
    saved_source_ids: Optional[Set[int]] = None,
) -> dict:
    return {
        "id": exercise.id,
        "owner_id": exercise.owner_id,
        "source_exercise_id": exercise.source_exercise_id,
        "name": exercise.name,
        "description": exercise.description,
        "is_system": exercise.is_system,
        "archived_at": exercise.archived_at,
        "created_at": exercise.created_at,
        "tags": [et.tag for et in exercise.exercise_tags if et.tag],
        "muscles": exercise.muscles,
        "media": sorted(exercise.media, key=lambda m: m.position),
        "personal_note": (personal_notes_map or {}).get(exercise.id),
        "already_saved": exercise.id in (saved_source_ids or set()),
    }


async def apply_tags_to_exercise(
    db: AsyncSession,
    exercise_id: int,
    tag_names: List[str],
    owner_id: Optional[int],
    *,
    is_system_exercise: bool = False,
) -> None:
    for raw_name in tag_names:
        tag_name = raw_name.strip().lower()
        if not tag_name:
            continue
        tag_res = await db.execute(select(Tag).where(Tag.name == tag_name))
        tag = tag_res.scalar_one_or_none()
        if not tag:
            tag = Tag(name=tag_name, is_system=is_system_exercise)
            db.add(tag)
            await db.flush()

        if owner_id is not None and not tag.is_system:
            ut_check = await db.execute(
                select(UserTag).where(UserTag.user_id == owner_id, UserTag.tag_id == tag.id)
            )
            if not ut_check.scalar_one_or_none():
                db.add(UserTag(user_id=owner_id, tag_id=tag.id))

        et_check = await db.execute(
            select(ExerciseTag).where(
                ExerciseTag.exercise_id == exercise_id,
                ExerciseTag.tag_id == tag.id,
            )
        )
        if not et_check.scalar_one_or_none():
            db.add(ExerciseTag(exercise_id=exercise_id, tag_id=tag.id))


async def soft_or_hard_delete_exercise(
    db: AsyncSession,
    exercise: Exercise,
    storage: StorageService,
) -> str:
    """
    Якщо вправа хоч раз використовується в сесіях чи шаблонах — робить soft-delete (archived_at),
    щоб зберегти історію тренувань і статистику. Інакше видаляє фізично разом з медіа.
    """
    in_sessions = await db.execute(
        select(SessionExercise.id).where(SessionExercise.exercise_id == exercise.id).limit(1)
    )
    in_workouts = await db.execute(
        select(WorkoutExercise.id).where(WorkoutExercise.exercise_id == exercise.id).limit(1)
    )

    if in_sessions.scalar_one_or_none() is not None or in_workouts.scalar_one_or_none() is not None:
        exercise.archived_at = datetime.utcnow()
        await db.commit()
        return "archived"

    for media in exercise.media:
        storage.delete_media(media.url)

    await db.delete(exercise)
    await db.commit()
    return "deleted"


async def ensure_exercise_accessible(
    db: AsyncSession,
    exercise_id: int,
    current_user: User,
    *,
    extra_allowed_owner_id: Optional[int] = None,
) -> Exercise:
    """
    Перевіряє, що користувач має право використовувати вправу у шаблоні чи сесії:
    системна, власна, власника цільової сесії (extra_allowed_owner_id),
    активного тренера або вже присутня в одній із сесій користувача.
    """
    res = await db.execute(
        select(Exercise).where(Exercise.id == exercise_id, Exercise.archived_at.is_(None))
    )
    exercise = res.scalar_one_or_none()
    if not exercise:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    if exercise.is_system or exercise.owner_id == current_user.id:
        return exercise
    if extra_allowed_owner_id is not None and exercise.owner_id == extra_allowed_owner_id:
        return exercise

    is_from_trainer = await db.execute(
        select(TrainerRelationship.id)
        .where(
            TrainerRelationship.trainer_id == exercise.owner_id,
            TrainerRelationship.student_id == current_user.id,
            TrainerRelationship.status == "ACTIVE",
        )
        .limit(1)
    )
    if is_from_trainer.scalar_one_or_none() is not None:
        return exercise

    in_my_session = await db.execute(
        select(SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == current_user.id,
            SessionExercise.exercise_id == exercise.id,
        )
        .limit(1)
    )
    if in_my_session.scalar_one_or_none() is not None:
        return exercise

    raise HTTPException(status_code=403, detail="Немає доступу до цієї вправи")


async def save_foreign_exercise(
    db: AsyncSession,
    source_id: int,
    current_user: User,
    storage: StorageService,
) -> Exercise:
    """
    Зберігає собі копію чужої (не системної) вправи (наприклад, вправи тренера з призначеної сесії).
    Фізично дублює медіафайли, щоб видалення оригіналу/копії не впливало одне на одного.
    """
    result = await db.execute(exercise_detail_query().where(Exercise.id == source_id))
    source = result.scalars().unique().one_or_none()
    if not source:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    if source.is_system:
        raise HTTPException(
            status_code=400,
            detail="Системні вправи вже доступні у вашій галереї і не потребують збереження",
        )
    if source.owner_id == current_user.id:
        raise HTTPException(status_code=400, detail="Це вже ваша власна вправа")

    # Перевіряємо право доступу до цієї чужої вправи:
    # 1) вправа є в одній із сесій поточного користувача, або
    # 2) власник вправи є активним тренером поточного користувача
    in_my_session = await db.execute(
        select(SessionExercise.id)
        .join(TrainingSession, SessionExercise.session_id == TrainingSession.id)
        .where(
            TrainingSession.owner_id == current_user.id,
            SessionExercise.exercise_id == source.id,
        )
        .limit(1)
    )
    is_from_trainer = await db.execute(
        select(TrainerRelationship.id)
        .where(
            TrainerRelationship.trainer_id == source.owner_id,
            TrainerRelationship.student_id == current_user.id,
            TrainerRelationship.status == "ACTIVE",
        )
        .limit(1)
    )
    if in_my_session.scalar_one_or_none() is None and is_from_trainer.scalar_one_or_none() is None:
        raise HTTPException(status_code=403, detail="Немає доступу для збереження цієї вправи")

    existing_copy = await db.execute(
        select(Exercise).where(
            Exercise.owner_id == current_user.id,
            Exercise.source_exercise_id == source.id,
            Exercise.archived_at.is_(None),
        )
    )
    if existing_copy.scalar_one_or_none():
        raise HTTPException(status_code=409, detail="Ви вже зберегли цю вправу")

    copied = Exercise(
        owner_id=current_user.id,
        source_exercise_id=source.id,
        name=source.name,
        description=source.description,
        is_system=False,
    )
    db.add(copied)
    await db.flush()

    for m in source.muscles:
        db.add(
            ExerciseMuscle(
                exercise_id=copied.id,
                muscle_group_id=m.muscle_group_id,
            )
        )

    tag_names = [et.tag.name for et in source.exercise_tags if et.tag]
    await apply_tags_to_exercise(db, copied.id, tag_names, current_user.id)

    for media in sorted(source.media, key=lambda x: x.position):
        new_url = storage.copy_media(media.url)
        db.add(
            ExerciseMedia(
                exercise_id=copied.id,
                url=new_url,
                media_type=media.media_type,
                position=media.position,
            )
        )

    await db.commit()
    refreshed = await db.execute(exercise_detail_query().where(Exercise.id == copied.id))
    return refreshed.scalars().unique().one()
