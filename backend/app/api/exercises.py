from typing import List, Optional

from fastapi import APIRouter, Depends, File, HTTPException, UploadFile, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth import get_current_user
from app.config import settings
from app.database import get_db
from app.models import (
    Exercise,
    ExerciseMedia,
    ExerciseMuscle,
    MuscleGroup,
    User,
    UserExerciseNote,
)
from app.schemas import (
    ExerciseCreate,
    ExerciseMediaResponse,
    ExerciseNoteResponse,
    ExerciseNoteUpsert,
    ExerciseResponse,
    ExerciseUpdate,
)
from app.services.exercises import (
    apply_tags_to_exercise,
    build_exercise_dict,
    exercise_detail_query,
    get_personal_notes_map,
    get_saved_source_ids,
    save_foreign_exercise,
    seed_muscle_groups as seed_muscle_groups_service,
    soft_or_hard_delete_exercise,
    validate_and_normalize_exercise_muscles,
)
from app.services.realtime import cache_service
from app.services.storage import StorageService, get_storage

router = APIRouter(prefix="/api/exercises", tags=["Exercises"])

CACHE_KEY_MUSCLE_GROUPS = "muscle_groups:all:v2"


def _can_manage_exercise(exercise: Exercise, user: User) -> bool:
    if exercise.is_system:
        return user.tg_id in settings.admin_tg_ids
    return exercise.owner_id == user.id


# ==========================================
# ГРУПИ М'ЯЗІВ
# ==========================================

@router.get("/muscle-groups", response_model=list)
async def get_muscle_groups(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Повертає всі групи м'язів (з кешем Redis)."""
    cached = await cache_service.get_json(CACHE_KEY_MUSCLE_GROUPS)
    if cached is not None:
        return cached

    result = await db.execute(select(MuscleGroup).order_by(MuscleGroup.id))
    groups = result.scalars().all()
    payload = [
        {
            "id": g.id,
            "slug": g.slug,
            "name": g.name,
            "parent_group_id": g.parent_group_id,
            "body_region": g.body_region,
            "view_side": g.view_side,
        }
        for g in groups
    ]
    await cache_service.set_json(CACHE_KEY_MUSCLE_GROUPS, payload, ttl_seconds=3600)
    return payload


@router.post("/muscle-groups/seed", status_code=200)
async def seed_muscle_groups(
    db: AsyncSession = Depends(get_db),
    current_user: User = Depends(get_current_user),
):
    """Додає ієрархічні групи м'язів (idempotent)."""
    added = await seed_muscle_groups_service(db)
    await cache_service.delete(CACHE_KEY_MUSCLE_GROUPS)
    return {"added": added, "message": f"Додано {len(added)} груп м'язів"}


# ==========================================
# CRUD ДЛЯ ВПРАВ
# ==========================================

@router.get("/", response_model=List[ExerciseResponse])
async def get_exercises(
    muscle_group_id: Optional[int] = None,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    query = (
        exercise_detail_query()
        .where(
            Exercise.archived_at.is_(None),
            (Exercise.owner_id == current_user.id) | (Exercise.is_system == True),
        )
        .order_by(Exercise.is_system.desc(), Exercise.name.asc())
    )
    if muscle_group_id:
        all_groups_res = await db.execute(select(MuscleGroup.id, MuscleGroup.parent_group_id))
        children_by_parent: dict[int, list[int]] = {}
        for gid, pid in all_groups_res.all():
            if pid is not None:
                children_by_parent.setdefault(pid, []).append(gid)
        matching_ids: set[int] = set()
        stack = [muscle_group_id]
        while stack:
            cur = stack.pop()
            if cur in matching_ids:
                continue
            matching_ids.add(cur)
            stack.extend(children_by_parent.get(cur, []))
        query = query.join(ExerciseMuscle).where(ExerciseMuscle.muscle_group_id.in_(matching_ids))

    result = await db.execute(query)
    exercises = result.scalars().unique().all()

    ex_ids = [ex.id for ex in exercises]
    notes_map = await get_personal_notes_map(db, current_user.id, ex_ids)
    saved_ids = await get_saved_source_ids(db, current_user.id)
    return [build_exercise_dict(ex, notes_map, saved_ids) for ex in exercises]


@router.post("/", response_model=ExerciseResponse, status_code=status.HTTP_201_CREATED)
async def create_exercise(
    payload: ExerciseCreate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    is_system = bool(payload.is_system and current_user.tg_id in settings.admin_tg_ids)
    if payload.is_system and not is_system:
        raise HTTPException(status_code=403, detail="Тільки адміністратор може створювати системні вправи")

    normalized_muscles = await validate_and_normalize_exercise_muscles(
        db, payload.muscles, payload.muscle_group_ids
    )

    new_exercise = Exercise(
        owner_id=None if is_system else current_user.id,
        name=payload.name,
        description=payload.description,
        details=payload.details,
        tracking_type=payload.tracking_type,
        is_system=is_system,
    )
    db.add(new_exercise)
    await db.flush()

    for mg_id, role, weight in normalized_muscles:
        db.add(
            ExerciseMuscle(
                exercise_id=new_exercise.id,
                muscle_group_id=mg_id,
                role=role,
                activation_weight=weight,
            )
        )

    await apply_tags_to_exercise(
        db,
        new_exercise.id,
        payload.tag_names,
        None if is_system else current_user.id,
        is_system_exercise=is_system,
    )

    await db.commit()
    result = await db.execute(exercise_detail_query().where(Exercise.id == new_exercise.id))
    exercise = result.scalars().unique().one()
    return build_exercise_dict(exercise)


@router.put("/{exercise_id}", response_model=ExerciseResponse)
async def update_exercise(
    exercise_id: int,
    payload: ExerciseUpdate,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    result = await db.execute(exercise_detail_query().where(Exercise.id == exercise_id))
    exercise = result.scalars().unique().one_or_none()
    if not exercise or exercise.archived_at is not None:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")
    if not _can_manage_exercise(exercise, current_user):
        raise HTTPException(status_code=403, detail="Немає прав для редагування")

    update_data = payload.model_dump(exclude_unset=True)
    if "name" in update_data and update_data["name"] is not None:
        exercise.name = update_data["name"]
    if "description" in update_data:
        exercise.description = update_data["description"]
    if "details" in update_data:
        exercise.details = update_data["details"]
    if "tracking_type" in update_data and update_data["tracking_type"] is not None:
        exercise.tracking_type = update_data["tracking_type"]
    if "is_system" in update_data and update_data["is_system"] is not None:
        if current_user.tg_id in settings.admin_tg_ids:
            new_sys = bool(update_data["is_system"])
            exercise.is_system = new_sys
            exercise.owner_id = None if new_sys else current_user.id

    if payload.tag_names is not None:
        for et in list(exercise.exercise_tags):
            await db.delete(et)
        await db.flush()
        await apply_tags_to_exercise(
            db,
            exercise.id,
            payload.tag_names,
            None if exercise.is_system else current_user.id,
            is_system_exercise=exercise.is_system,
        )

    if payload.muscles is not None or payload.muscle_group_ids is not None:
        normalized_muscles = await validate_and_normalize_exercise_muscles(
            db, payload.muscles, payload.muscle_group_ids
        )
        for m in list(exercise.muscles):
            await db.delete(m)
        await db.flush()
        for mg_id, role, weight in normalized_muscles:
            db.add(
                ExerciseMuscle(
                    exercise_id=exercise.id,
                    muscle_group_id=mg_id,
                    role=role,
                    activation_weight=weight,
                )
            )

    await db.commit()
    result = await db.execute(exercise_detail_query().where(Exercise.id == exercise_id))
    exercise = result.scalars().unique().one()
    notes_map = await get_personal_notes_map(db, current_user.id, [exercise.id])
    return build_exercise_dict(exercise, notes_map)


@router.delete("/{exercise_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exercise(
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    storage: StorageService = Depends(get_storage),
):
    result = await db.execute(exercise_detail_query().where(Exercise.id == exercise_id))
    exercise = result.scalars().unique().one_or_none()
    if not exercise or exercise.archived_at is not None:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")
    if not _can_manage_exercise(exercise, current_user):
        raise HTTPException(status_code=403, detail="Немає прав для видалення")

    await soft_or_hard_delete_exercise(db, exercise, storage)
    return None


@router.post("/{exercise_id}/save", response_model=ExerciseResponse, status_code=status.HTTP_201_CREATED)
async def save_exercise_to_gallery(
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    storage: StorageService = Depends(get_storage),
):
    """Зберігає чужу (не системну) вправу собі у галерею разом з фізичною копією медіа."""
    copied = await save_foreign_exercise(db, exercise_id, current_user, storage)
    notes_map = await get_personal_notes_map(db, current_user.id, [copied.id])
    return build_exercise_dict(copied, notes_map)


# ==========================================
# ОСОБИСТІ НОТАТКИ ДО ВПРАВ
# ==========================================

@router.get("/{exercise_id}/note", response_model=Optional[ExerciseNoteResponse])
async def get_exercise_note(
    exercise_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    res = await db.execute(
        select(UserExerciseNote).where(
            UserExerciseNote.user_id == current_user.id,
            UserExerciseNote.exercise_id == exercise_id,
        )
    )
    return res.scalar_one_or_none()


@router.put("/{exercise_id}/note", response_model=Optional[ExerciseNoteResponse])
async def upsert_exercise_note(
    exercise_id: int,
    payload: ExerciseNoteUpsert,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ex_res = await db.execute(select(Exercise.id).where(Exercise.id == exercise_id))
    if ex_res.scalar_one_or_none() is None:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")

    res = await db.execute(
        select(UserExerciseNote).where(
            UserExerciseNote.user_id == current_user.id,
            UserExerciseNote.exercise_id == exercise_id,
        )
    )
    note_obj = res.scalar_one_or_none()
    cleaned = payload.note.strip()

    if not cleaned:
        if note_obj:
            await db.delete(note_obj)
            await db.commit()
        return None

    if note_obj:
        note_obj.note = cleaned
    else:
        note_obj = UserExerciseNote(
            user_id=current_user.id,
            exercise_id=exercise_id,
            note=cleaned,
        )
        db.add(note_obj)

    await db.commit()
    await db.refresh(note_obj)
    return note_obj


# ==========================================
# МЕДІА ВПРАВИ
# ==========================================

@router.post("/{exercise_id}/media", response_model=ExerciseMediaResponse, status_code=status.HTTP_201_CREATED)
async def upload_exercise_media(
    exercise_id: int,
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    storage: StorageService = Depends(get_storage),
):
    result = await db.execute(exercise_detail_query().where(Exercise.id == exercise_id))
    exercise = result.scalars().unique().one_or_none()
    if not exercise or exercise.archived_at is not None:
        raise HTTPException(status_code=404, detail="Вправу не знайдено")
    if not _can_manage_exercise(exercise, current_user):
        raise HTTPException(status_code=403, detail="Немає прав")

    url, media_type = await storage.save_exercise_media(file)
    position = len(exercise.media)
    media = ExerciseMedia(
        exercise_id=exercise_id,
        url=url,
        media_type=media_type,
        position=position,
    )
    db.add(media)
    await db.commit()
    await db.refresh(media)
    return media


@router.delete("/{exercise_id}/media/{media_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_exercise_media(
    exercise_id: int,
    media_id: int,
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
    storage: StorageService = Depends(get_storage),
):
    ex_result = await db.execute(select(Exercise).where(Exercise.id == exercise_id))
    exercise = ex_result.scalar_one_or_none()
    if not exercise or not _can_manage_exercise(exercise, current_user):
        raise HTTPException(status_code=403, detail="Немає прав")

    media_result = await db.execute(
        select(ExerciseMedia).where(
            ExerciseMedia.id == media_id,
            ExerciseMedia.exercise_id == exercise_id,
        )
    )
    media = media_result.scalar_one_or_none()
    if not media:
        raise HTTPException(status_code=404, detail="Медіафайл не знайдено")

    storage.delete_media(media.url)
    await db.delete(media)
    await db.commit()
    return None


@router.put("/{exercise_id}/media/reorder", status_code=status.HTTP_204_NO_CONTENT)
async def reorder_exercise_media(
    exercise_id: int,
    order: List[int],
    current_user: User = Depends(get_current_user),
    db: AsyncSession = Depends(get_db),
):
    ex_result = await db.execute(select(Exercise).where(Exercise.id == exercise_id))
    exercise = ex_result.scalar_one_or_none()
    if not exercise or not _can_manage_exercise(exercise, current_user):
        raise HTTPException(status_code=403, detail="Немає прав")

    for pos, media_id in enumerate(order):
        media_result = await db.execute(
            select(ExerciseMedia).where(
                ExerciseMedia.id == media_id,
                ExerciseMedia.exercise_id == exercise_id,
            )
        )
        media = media_result.scalar_one_or_none()
        if media:
            media.position = pos

    await db.commit()
    return None
