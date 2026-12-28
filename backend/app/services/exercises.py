from datetime import datetime
from decimal import Decimal
from typing import Dict, List, Optional, Sequence, Set, Tuple

from fastapi import HTTPException
from sqlalchemy import delete, select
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

DEFAULT_ROLE_WEIGHTS: dict[str, Decimal] = {
    "primary": Decimal("1.00"),
    "secondary": Decimal("0.50"),
    "stabilizer": Decimal("0.25"),
}

L1_ORDER: list[str] = ["chest", "back", "shoulders", "arms", "core", "glutes", "legs"]

# 44 вузли: 7 L1 + 6 L2 проміжних + 31 листок (slug точно збігається з gemini-svg.svg)
# Формат кортежу: (slug, name, body_region, view_side, parent_slug)
MUSCLE_HIERARCHY: list[tuple[str, str, str, str, Optional[str]]] = [
    # 1. Груди (L1 + 2 листки)
    ("chest", "Груди", "upper", "front", None),
    ("upper_chest", "Верх грудей", "upper", "front", "chest"),
    ("mid_lower_chest", "Середина та низ грудей", "upper", "front", "chest"),
    # 2. Спина (L1 + 1 L2 проміжний + 5 листків)
    ("back", "Спина", "upper", "back", None),
    ("latissimus_dorsi", "Найширші", "upper", "back", "back"),
    ("trapezius", "Трапеція", "upper", "both", "back"),
    ("upper_trapezius", "Верхня трапеція", "upper", "both", "trapezius"),
    ("mid_lower_trapezius", "Середня та нижня трапеція", "upper", "back", "trapezius"),
    ("rhomboids", "Ромбоподібні", "upper", "back", "back"),
    ("erector_spinae", "Розгиначі спини", "upper", "back", "back"),
    # 3. Плечі (L1 + 1 L2 проміжний + 4 листки)
    ("shoulders", "Плечі", "upper", "both", None),
    ("deltoids", "Дельтоподібні", "upper", "both", "shoulders"),
    ("front_deltoid", "Передні дельти", "upper", "front", "deltoids"),
    ("side_deltoid", "Середні дельти", "upper", "both", "deltoids"),
    ("rear_deltoid", "Задні дельти", "upper", "back", "deltoids"),
    ("rotator_cuff", "Ротаторна манжета", "upper", "back", "shoulders"),
    # 4. Руки (L1 + 3 L2 проміжних + 7 листків)
    ("arms", "Руки", "upper", "both", None),
    ("biceps", "Біцепс", "upper", "front", "arms"),
    ("biceps_brachii", "Біцепс (двоголовий)", "upper", "front", "biceps"),
    ("brachialis", "Брахіаліс", "upper", "front", "biceps"),
    ("triceps", "Трицепс", "upper", "back", "arms"),
    ("triceps_long_head", "Довга головка трицепса", "upper", "back", "triceps"),
    ("triceps_lateral_medial", "Латеральна та медіальна головки", "upper", "back", "triceps"),
    ("forearms", "Передпліччя", "upper", "both", "arms"),
    ("brachioradialis", "Плечопроменевий", "upper", "front", "forearms"),
    ("wrist_flexors", "Згиначі зап'ястя", "upper", "front", "forearms"),
    ("wrist_extensors", "Розгиначі зап'ястя", "upper", "back", "forearms"),
    # 5. Кор (L1 + 4 листки)
    ("core", "Кор", "core", "front", None),
    ("rectus_abdominis", "Прямий м'яз живота", "core", "front", "core"),
    ("obliques", "Косі м'язи живота", "core", "both", "core"),
    ("transverse_abdominis", "Поперечний м'яз живота", "core", "front", "core"),
    ("serratus_anterior", "Передній зубчастий", "core", "front", "core"),
    # 6. Сідниці (L1 + 2 листки)
    ("glutes", "Сідниці", "lower", "back", None),
    ("gluteus_maximus", "Великий сідничний", "lower", "back", "glutes"),
    ("gluteus_medius_minimus", "Середній та малий сідничні", "lower", "back", "glutes"),
    # 7. Ноги (L1 + 1 L2 проміжний + 7 листків)
    ("legs", "Ноги", "lower", "both", None),
    ("quadriceps", "Квадрицепс", "lower", "front", "legs"),
    ("hamstrings", "Біцепс стегна", "lower", "back", "legs"),
    ("adductors", "Привідні м'язи стегна", "lower", "both", "legs"),
    ("hip_flexors", "Згиначі стегна", "lower", "front", "legs"),
    ("calves", "Гомілки", "lower", "both", "legs"),
    ("gastrocnemius", "Литковий м'яз", "lower", "both", "calves"),
    ("soleus", "Камбалоподібний м'яз", "lower", "back", "calves"),
    ("tibialis_anterior", "Передній великогомілковий", "lower", "front", "calves"),
]


async def seed_muscle_groups(db: AsyncSession) -> list[str]:
    """Ідемпотентно синхронізує 44-вузлову (31 листок) ієрархію груп м'язів за slug."""
    added: list[str] = []
    valid_slugs = {item[0] for item in MUSCLE_HIERARCHY}

    existing_res = await db.execute(select(MuscleGroup))
    existing_rows = existing_res.scalars().all()
    existing_by_slug: dict[str, MuscleGroup] = {}
    to_remove_ids: list[int] = []

    for g in existing_rows:
        if g.slug in valid_slugs:
            existing_by_slug[g.slug] = g
        else:
            to_remove_ids.append(g.id)

    if to_remove_ids:
        await db.execute(delete(ExerciseMuscle).where(ExerciseMuscle.muscle_group_id.in_(to_remove_ids)))
        await db.execute(delete(MuscleGroup).where(MuscleGroup.id.in_(to_remove_ids)))
        await db.flush()

    # Додаємо/оновлюємо по рівнях (L1 -> L2 -> L3)
    pending = list(MUSCLE_HIERARCHY)
    while pending:
        next_pending = []
        progressed = False
        for slug, name, body_region, view_side, parent_slug in pending:
            if parent_slug is not None and parent_slug not in existing_by_slug:
                next_pending.append((slug, name, body_region, view_side, parent_slug))
                continue

            parent_id = existing_by_slug[parent_slug].id if parent_slug is not None else None
            node = existing_by_slug.get(slug)
            if node is None:
                node = MuscleGroup(
                    slug=slug,
                    name=name,
                    parent_group_id=parent_id,
                    body_region=body_region,
                    view_side=view_side,
                )
                db.add(node)
                await db.flush()
                existing_by_slug[slug] = node
                added.append(slug)
            else:
                node.name = name
                node.parent_group_id = parent_id
                node.body_region = body_region
                node.view_side = view_side
            progressed = True

        await db.flush()
        if not progressed:
            break
        pending = next_pending

    await db.commit()
    return added


async def validate_and_normalize_exercise_muscles(
    db: AsyncSession,
    muscles_input: Optional[Sequence],
    muscle_group_ids: Optional[Sequence[int]],
) -> List[Tuple[int, str, Decimal]]:
    """
    Нормалізує список м'язів вправи до (muscle_group_id, role, activation_weight).
    Дозволяє прив'язку виключно до листків ієрархії (31 м'яз).
    """
    normalized_map: dict[int, Tuple[str, Decimal]] = {}

    if muscles_input is not None:
        for item in muscles_input:
            role = item.role
            if role not in DEFAULT_ROLE_WEIGHTS:
                raise HTTPException(status_code=400, detail=f"Некоректна роль м'яза: {role}")
            raw_weight = item.activation_weight
            weight = Decimal(str(raw_weight)).quantize(Decimal("0.01")) if raw_weight is not None else DEFAULT_ROLE_WEIGHTS[role]
            if weight < Decimal("0.05") or weight > Decimal("1.00"):
                raise HTTPException(status_code=400, detail="Коефіцієнт активації має бути в діапазоні 0.05..1.00")
            normalized_map[item.muscle_group_id] = (role, weight)
    elif muscle_group_ids is not None:
        for mg_id in muscle_group_ids:
            if mg_id not in normalized_map:
                normalized_map[mg_id] = ("primary", DEFAULT_ROLE_WEIGHTS["primary"])

    if not normalized_map:
        return []

    all_groups_res = await db.execute(select(MuscleGroup))
    all_groups = all_groups_res.scalars().all()
    groups_by_id = {g.id: g for g in all_groups}
    parent_ids = {g.parent_group_id for g in all_groups if g.parent_group_id is not None}

    result: List[Tuple[int, str, Decimal]] = []
    for mg_id, (role, weight) in normalized_map.items():
        if mg_id not in groups_by_id:
            raise HTTPException(status_code=400, detail=f"Групу м'язів з id={mg_id} не знайдено")
        if mg_id in parent_ids:
            raise HTTPException(
                status_code=400,
                detail="Вправу можна прив'язати лише до конкретного м'яза (листка ієрархії)",
            )
        result.append((mg_id, role, weight))

    return result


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
        "details": exercise.details,
        "tracking_type": exercise.tracking_type,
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
        details=source.details,
        tracking_type=source.tracking_type,
        is_system=False,
    )
    db.add(copied)
    await db.flush()

    for m in source.muscles:
        db.add(
            ExerciseMuscle(
                exercise_id=copied.id,
                muscle_group_id=m.muscle_group_id,
                role=m.role,
                activation_weight=m.activation_weight,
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
