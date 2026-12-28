import os
import sys
import tempfile
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path

import pytest
import pytest_asyncio
from fastapi import HTTPException
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

# Додаємо корінь backend у sys.path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.coaching import get_student_sessions  # noqa: E402
from app.api.exercises import (  # noqa: E402
    create_exercise,
    delete_exercise,
    get_exercises,
    save_exercise_to_gallery,
    upsert_exercise_note,
)
from app.api.measurements import (  # noqa: E402
    delete_measurement,
    list_measurements,
    upsert_measurement,
)
from app.api.programs import add_new_day_to_program, create_program, delete_program  # noqa: E402
from app.api.sessions import (  # noqa: E402
    add_exercise_to_session,
    complete_all_session_sets,
    create_session,
    delete_session,
    finish_session,
    start_session,
    update_session_set,
)
from app.api.stats import get_exercise_progress, get_muscle_load  # noqa: E402
from app.models import (  # noqa: E402
    Base,
    Exercise,
    ExerciseMedia,
    ExerciseMuscle,
    MuscleGroup,
    SessionExercise,
    SessionExerciseSet,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
    WorkoutProgram,
)
from app.schemas import (  # noqa: E402
    BodyMeasurementCreate,
    ExerciseCreate,
    ExerciseNoteUpsert,
    ProgramDayCreate,
    SessionExerciseAddRequest,
    SessionExerciseSetUpdate,
    TrainingSessionCreate,
    WorkoutProgramCreate,
)
from app.services.exercises import seed_muscle_groups  # noqa: E402
from app.services.storage import LocalStorageService  # noqa: E402
from fastapi import BackgroundTasks  # noqa: E402


@pytest_asyncio.fixture
async def db_session():
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_fk(dbapi_conn, _conn_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)
    async with session_factory() as session:
        yield session

    await engine.dispose()


@pytest.fixture
def tmp_storage():
    with tempfile.TemporaryDirectory() as tmpdir:
        yield LocalStorageService(base_dir=tmpdir)


async def _create_user(db: AsyncSession, tg_id: int, name: str, is_trainer: bool = False) -> User:
    u = User(tg_id=tg_id, full_name=name, is_trainer=is_trainer)
    db.add(u)
    await db.commit()
    await db.refresh(u)
    return u


@pytest.mark.asyncio
async def test_soft_vs_hard_delete_exercise(db_session: AsyncSession, tmp_storage: LocalStorageService):
    user = await _create_user(db_session, 1001, "Атлет")

    # 1. Невикористана вправа з медіа -> фізичне видалення
    ex_unused = await create_exercise(
        ExerciseCreate(name="Unused Ex", description="test"),
        current_user=user,
        db=db_session,
    )
    media_path = os.path.join(tmp_storage.exercises_dir, "unused.jpg")
    with open(media_path, "wb") as f:
        f.write(b"fake-img")
    db_session.add(ExerciseMedia(exercise_id=ex_unused["id"], url="/media/exercises/unused.jpg", media_type="image", position=0))
    await db_session.commit()

    await delete_exercise(ex_unused["id"], current_user=user, db=db_session, storage=tmp_storage)
    assert not os.path.exists(media_path)
    res = await db_session.execute(select(Exercise).where(Exercise.id == ex_unused["id"]))
    assert res.scalar_one_or_none() is None

    # 2. Вправа у виконаній сесії -> soft delete (archived_at), історія ціла
    ex_used = await create_exercise(
        ExerciseCreate(name="Bench Press"),
        current_user=user,
        db=db_session,
    )
    sess = await create_session(
        TrainingSessionCreate(title="Chest Day", planned_date=date.today() - timedelta(days=1)),
        background_tasks=BackgroundTasks(),
        db=db_session,
        current_user=user,
    )
    await add_exercise_to_session(
        sess["id"],
        SessionExerciseAddRequest(exercise_id=ex_used["id"]),
        db=db_session,
        current_user=user,
    )
    await delete_exercise(ex_used["id"], current_user=user, db=db_session, storage=tmp_storage)

    # Не показується в галереї, але запис у БД і сесія збережені
    gallery = await get_exercises(current_user=user, db=db_session)
    assert all(e["id"] != ex_used["id"] for e in gallery)
    se_check = await db_session.execute(select(SessionExercise).where(SessionExercise.session_id == sess["id"]))
    assert se_check.scalar_one_or_none() is not None


@pytest.mark.asyncio
async def test_save_foreign_exercise_and_duplicate_media(db_session: AsyncSession, tmp_storage: LocalStorageService):
    trainer = await _create_user(db_session, 2001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 2002, "Учень")
    stranger = await _create_user(db_session, 2003, "Чужий")

    # Системна вправа не може бути збережена
    sys_ex = Exercise(owner_id=None, name="Squat", is_system=True)
    db_session.add(sys_ex)
    await db_session.commit()
    await db_session.refresh(sys_ex)

    with pytest.raises(HTTPException) as exc:
        await save_exercise_to_gallery(sys_ex.id, current_user=student, db=db_session, storage=tmp_storage)
    assert exc.value.status_code == 400

    # Авторська вправа тренера з медіа
    tr_ex = await create_exercise(
        ExerciseCreate(name="Trainer Secret Row"),
        current_user=trainer,
        db=db_session,
    )
    orig_file = os.path.join(tmp_storage.exercises_dir, "row.jpg")
    with open(orig_file, "wb") as f:
        f.write(b"image-bytes")
    db_session.add(ExerciseMedia(exercise_id=tr_ex["id"], url="/media/exercises/row.jpg", media_type="image", position=0))
    await db_session.commit()

    # Сторонній без доступу не може зберегти
    with pytest.raises(HTTPException) as exc2:
        await save_exercise_to_gallery(tr_ex["id"], current_user=stranger, db=db_session, storage=tmp_storage)
    assert exc2.value.status_code == 403

    # Активний учень може зберегти собі
    db_session.add(TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE"))
    await db_session.commit()

    saved = await save_exercise_to_gallery(tr_ex["id"], current_user=student, db=db_session, storage=tmp_storage)
    assert saved["owner_id"] == student.id
    assert saved["source_exercise_id"] == tr_ex["id"]
    assert len(saved["media"]) == 1
    copied_url = saved["media"][0].url
    assert copied_url != "/media/exercises/row.jpg"

    # Фізично існують 2 різні файли на диску
    copied_path = tmp_storage._url_to_path(copied_url)
    assert os.path.exists(orig_file)
    assert os.path.exists(copied_path)


@pytest.mark.asyncio
async def test_personal_exercise_notes(db_session: AsyncSession):
    user = await _create_user(db_session, 3001, "Юзер")
    sys_ex = Exercise(owner_id=None, name="Pull-ups", is_system=True)
    db_session.add(sys_ex)
    await db_session.commit()
    await db_session.refresh(sys_ex)

    note = await upsert_exercise_note(
        sys_ex.id,
        ExerciseNoteUpsert(note="Хват трохи ширше плечей"),
        current_user=user,
        db=db_session,
    )
    assert note.note == "Хват трохи ширше плечей"

    items = await get_exercises(current_user=user, db=db_session)
    assert items[0]["personal_note"] == "Хват трохи ширше плечей"

    # Очищення порожнім текстом
    cleared = await upsert_exercise_note(
        sys_ex.id,
        ExerciseNoteUpsert(note="   "),
        current_user=user,
        db=db_session,
    )
    assert cleared is None


@pytest.mark.asyncio
async def test_program_cascade_deletes_days_no_orphans(db_session: AsyncSession):
    user = await _create_user(db_session, 4001, "Атлет")
    standalone = WorkoutDay(owner_id=user.id, program_id=None, title="Standalone")
    db_session.add(standalone)
    await db_session.commit()

    prog = await create_program(WorkoutProgramCreate(title="PPL"), db=db_session, current_user=user)
    day_in_prog = await add_new_day_to_program(
        prog["id"], ProgramDayCreate(title="Push"), db=db_session, current_user=user
    )
    assert day_in_prog["program_id"] == prog["id"]

    await delete_program(prog["id"], db=db_session, current_user=user)

    days_res = await db_session.execute(select(WorkoutDay).where(WorkoutDay.owner_id == user.id))
    remaining = days_res.scalars().all()
    assert len(remaining) == 1
    assert remaining[0].id == standalone.id


@pytest.mark.asyncio
async def test_session_permissions_and_history_cutoff(db_session: AsyncSession):
    trainer = await _create_user(db_session, 5001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 5002, "Учень")
    cutoff = date.today()
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff,
        )
    )
    ex = Exercise(owner_id=None, name="Deadlift", is_system=True)
    db_session.add(ex)
    await db_session.commit()
    await db_session.refresh(ex)

    # Старе тренування учня ДО дати cutoff — тренер не повинен його бачити
    old_sess = TrainingSession(
        owner_id=student.id,
        title="Old Workout",
        planned_date=cutoff - timedelta(days=5),
        status="DONE",
    )
    db_session.add(old_sess)
    await db_session.commit()

    visible_sessions = await get_student_sessions(student.id, db=db_session, current_user=trainer)
    assert all(s.id != old_sess.id for s in visible_sessions)

    # Тренер призначає тренування з забороною редагування плану
    assigned = await create_session(
        TrainingSessionCreate(
            title="Trainer Plan",
            planned_date=date.today(),
            rest_duration_seconds=120,
            assign_to_student_id=student.id,
            is_editable_by_student=False,
        ),
        background_tasks=BackgroundTasks(),
        db=db_session,
        current_user=trainer,
    )
    assert assigned["is_editable_by_student"] is False
    assert assigned["rest_duration_seconds"] == 120

    # Тренер додає вправу й підхід
    updated_sess = await add_exercise_to_session(
        assigned["id"],
        SessionExerciseAddRequest(exercise_id=ex.id),
        db=db_session,
        current_user=trainer,
    )
    se_id = updated_sess["exercises"][0]["id"]
    db_session.add(SessionExerciseSet(session_exercise_id=se_id, position=1, planned_reps=10, planned_weight=Decimal("60")))
    await db_session.commit()

    # Учень НЕ може додати вправу чи видалити сесію
    with pytest.raises(HTTPException) as e_add:
        await add_exercise_to_session(
            assigned["id"],
            SessionExerciseAddRequest(exercise_id=ex.id),
            db=db_session,
            current_user=student,
        )
    assert e_add.value.status_code == 403

    with pytest.raises(HTTPException) as e_del:
        await delete_session(assigned["id"], db=db_session, current_user=student)
    assert e_del.value.status_code == 403

    # Але учень МОЖЕ запустити, виконати підхід, викликати complete-all-sets і завершити
    await start_session(assigned["id"], db=db_session, current_user=student)
    set_res = await db_session.execute(select(SessionExerciseSet).where(SessionExerciseSet.session_exercise_id == se_id))
    set_obj = set_res.scalar_one()

    patched = await update_session_set(
        assigned["id"],
        se_id,
        set_obj.id,
        SessionExerciseSetUpdate(planned_reps=99, actual_reps=12, actual_weight=Decimal("65"), completed=True),
        db=db_session,
        current_user=student,
    )
    assert patched.planned_reps == 10  # план не змінився!
    assert patched.actual_reps == 12   # факт зберігся!
    assert patched.completed is True

    await complete_all_session_sets(assigned["id"], db=db_session, current_user=student)
    finished = await finish_session(
        assigned["id"],
        background_tasks=BackgroundTasks(),
        data=None,
        db=db_session,
        current_user=student,
    )
    assert finished.status == "DONE"


@pytest.mark.asyncio
async def test_stats_parent_grouping_and_exercise_progress(db_session: AsyncSession):
    user = await _create_user(db_session, 6001, "Статист")
    await seed_muscle_groups(db_session)

    mg_res = await db_session.execute(select(MuscleGroup))
    mg_by_name = {g.name: g for g in mg_res.scalars().all()}

    # Вправа зачіпає 2 підгрупи одного кореня "chest" -> у group_by_parent=True має рахуватись 1 раз на підхід!
    ex = Exercise(owner_id=user.id, name="Incline + Flat", is_system=False)
    db_session.add(ex)
    await db_session.flush()
    mg_by_slug = {g.slug: g for g in mg_by_name.values()}
    db_session.add(ExerciseMuscle(exercise_id=ex.id, muscle_group_id=mg_by_slug["upper_chest"].id, role="primary", activation_weight=Decimal("1.00")))
    db_session.add(ExerciseMuscle(exercise_id=ex.id, muscle_group_id=mg_by_slug["mid_lower_chest"].id, role="secondary", activation_weight=Decimal("0.50")))

    # Минуле тренування (20 днів тому) -> не повинно потрапляти у 7-денну статистику!
    old_sess = TrainingSession(
        owner_id=user.id,
        title="20 days ago",
        planned_date=date.today() - timedelta(days=20),
        status="DONE",
    )
    recent_sess = TrainingSession(
        owner_id=user.id,
        title="Today",
        planned_date=date.today(),
        status="DONE",
    )
    db_session.add_all([old_sess, recent_sess])
    await db_session.flush()

    se_old = SessionExercise(session_id=old_sess.id, exercise_id=ex.id, position=1)
    se_recent = SessionExercise(session_id=recent_sess.id, exercise_id=ex.id, position=1)
    db_session.add_all([se_old, se_recent])
    await db_session.flush()

    db_session.add_all([
        SessionExerciseSet(session_exercise_id=se_old.id, position=1, actual_reps=10, actual_weight=Decimal("70"), completed=True, is_warmup=False),
        SessionExerciseSet(session_exercise_id=se_recent.id, position=1, actual_reps=8, actual_weight=Decimal("80"), completed=True, is_warmup=False),
        SessionExerciseSet(session_exercise_id=se_recent.id, position=2, actual_reps=8, actual_weight=Decimal("80"), completed=True, is_warmup=True),  # розминка ігнорується
    ])
    await db_session.commit()

    stats_7d = await get_muscle_load(days=7, group_by_parent=True, db=db_session, current_user=user)
    assert stats_7d["session_count"] == 1
    assert len(stats_7d["muscle_loads"]) == 1
    assert stats_7d["muscle_loads"][0]["slug"] == "chest"
    assert stats_7d["muscle_loads"][0]["set_count"] == 1.0

    progress = await get_exercise_progress(ex.id, db=db_session, current_user=user)
    assert len(progress) == 2
    assert progress[0]["max_weight"] == 70.0
    assert progress[1]["max_weight"] == 80.0
    assert progress[1]["total_volume"] == 640.0


@pytest.mark.asyncio
async def test_body_measurements_upsert_and_delete(db_session: AsyncSession):
    user = await _create_user(db_session, 7001, "Атлет")
    today = date.today()

    m1 = await upsert_measurement(
        BodyMeasurementCreate(measurement_date=today, weight_kg=Decimal("82.5"), waist_cm=Decimal("84.0")),
        db=db_session,
        current_user=user,
    )
    m2 = await upsert_measurement(
        BodyMeasurementCreate(measurement_date=today, weight_kg=Decimal("82.1")),
        db=db_session,
        current_user=user,
    )
    assert m1.id == m2.id
    assert float(m2.weight_kg) == 82.1
    assert float(m2.waist_cm) == 84.0

    items = await list_measurements(db=db_session, current_user=user)
    assert len(items) == 1

    await delete_measurement(m1.id, db=db_session, current_user=user)
    items_after = await list_measurements(db=db_session, current_user=user)
    assert len(items_after) == 0


@pytest.mark.asyncio
async def test_muscle_hierarchy_seed_44_nodes_31_leaves(db_session: AsyncSession):
    added = await seed_muscle_groups(db_session)
    assert len(added) == 44

    # Ідемпотентність
    added_again = await seed_muscle_groups(db_session)
    assert added_again == []

    all_groups = (await db_session.execute(select(MuscleGroup))).scalars().all()
    assert len(all_groups) == 44

    parent_ids = {g.parent_group_id for g in all_groups if g.parent_group_id is not None}
    leaves = [g for g in all_groups if g.id not in parent_ids]
    roots = [g for g in all_groups if g.parent_group_id is None]

    assert len(roots) == 7
    assert {g.slug for g in roots} == {"chest", "back", "shoulders", "arms", "core", "glutes", "legs"}
    assert len(leaves) == 31

    expected_leaves = {
        "upper_chest", "mid_lower_chest",
        "latissimus_dorsi", "upper_trapezius", "mid_lower_trapezius", "rhomboids", "erector_spinae",
        "front_deltoid", "side_deltoid", "rear_deltoid", "rotator_cuff",
        "biceps_brachii", "brachialis", "triceps_long_head", "triceps_lateral_medial",
        "brachioradialis", "wrist_flexors", "wrist_extensors",
        "rectus_abdominis", "obliques", "transverse_abdominis", "serratus_anterior",
        "gluteus_maximus", "gluteus_medius_minimus",
        "quadriceps", "hamstrings", "adductors", "hip_flexors",
        "gastrocnemius", "soleus", "tibialis_anterior",
    }
    assert {g.slug for g in leaves} == expected_leaves
    for g in all_groups:
        assert g.body_region in ("upper", "lower", "core")
        assert g.view_side in ("front", "back", "both")


@pytest.mark.asyncio
async def test_save_foreign_exercise_copies_v12_fields(db_session: AsyncSession, tmp_storage: LocalStorageService):
    await seed_muscle_groups(db_session)
    mg_by_slug = {g.slug: g for g in (await db_session.execute(select(MuscleGroup))).scalars().all()}

    trainer = await _create_user(db_session, 8001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 8002, "Учень")
    db_session.add(TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE"))
    await db_session.commit()

    src_ex = Exercise(
        owner_id=trainer.id,
        name="Plank Hold",
        description="Core isometric",
        details="Keep glutes squeezed and ribs down",
        tracking_type="duration",
        is_system=False,
    )
    db_session.add(src_ex)
    await db_session.flush()
    db_session.add(
        ExerciseMuscle(
            exercise_id=src_ex.id,
            muscle_group_id=mg_by_slug["rectus_abdominis"].id,
            role="primary",
            activation_weight=Decimal("0.90"),
        )
    )
    db_session.add(
        ExerciseMuscle(
            exercise_id=src_ex.id,
            muscle_group_id=mg_by_slug["transverse_abdominis"].id,
            role="stabilizer",
            activation_weight=Decimal("0.35"),
        )
    )
    await db_session.commit()

    copied = await save_exercise_to_gallery(src_ex.id, current_user=student, db=db_session, storage=tmp_storage)
    assert copied["details"] == "Keep glutes squeezed and ribs down"
    assert copied["tracking_type"] == "duration"
    muscles_by_id = {m.muscle_group_id: m for m in copied["muscles"]}
    assert muscles_by_id[mg_by_slug["rectus_abdominis"].id].role == "primary"
    assert muscles_by_id[mg_by_slug["rectus_abdominis"].id].activation_weight == Decimal("0.90")
    assert muscles_by_id[mg_by_slug["transverse_abdominis"].id].role == "stabilizer"
    assert muscles_by_id[mg_by_slug["transverse_abdominis"].id].activation_weight == Decimal("0.35")
