import sys
from datetime import date, timedelta
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace

import pytest
import pytest_asyncio
from fastapi import BackgroundTasks, HTTPException
from sqlalchemy import event, func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.api.sessions import create_session_from_draft  # noqa: E402
from app.models import (  # noqa: E402
    Base,
    Exercise,
    ExerciseMuscle,
    MuscleGroup,
    SessionExercise,
    SessionExerciseSet,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
    WorkoutExercise,
    WorkoutProgram,
    WorkoutSetTemplate,
)
from app.schemas import (  # noqa: E402
    AiSessionSetDraft,
    ExerciseCreate,
    ExerciseMuscleInput,
    SessionFromDraftCreate,
    SessionFromDraftExerciseInput,
)
from app.services.ai_assistant import run_ai_command, transcribe_audio  # noqa: E402
from app.services.exercises import seed_muscle_groups  # noqa: E402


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
        await seed_muscle_groups(session)
        yield session

    await engine.dispose()


class FakeInteractions:
    def __init__(self, responses):
        self.responses = list(responses)
        self.calls = []

    def create(self, **kwargs):
        self.calls.append(kwargs)
        if not self.responses:
            raise AssertionError("Unexpected extra call to interactions.create")
        return self.responses.pop(0)


class FakeGenaiClient:
    def __init__(self, responses):
        self.interactions = FakeInteractions(responses)


async def _create_user(db: AsyncSession, tg_id: int, name: str, is_trainer: bool = False) -> User:
    u = User(tg_id=tg_id, full_name=name, is_trainer=is_trainer)
    db.add(u)
    await db.commit()
    await db.refresh(u)
    return u


async def _get_leaf_by_slug(db: AsyncSession, slug: str) -> MuscleGroup:
    res = await db.execute(select(MuscleGroup).where(MuscleGroup.slug == slug))
    return res.scalar_one()


@pytest.mark.asyncio
async def test_create_session_from_draft_self_and_new_exercise(db_session: AsyncSession):
    athlete = await _create_user(db_session, 1001, "Олег", is_trainer=False)
    quad = await _get_leaf_by_slug(db_session, "quadriceps")
    glutes = await _get_leaf_by_slug(db_session, "gluteus_maximus")

    existing = Exercise(owner_id=athlete.id, name="Присідання зі штангою", is_system=False, tracking_type="reps")
    db_session.add(existing)
    await db_session.commit()
    await db_session.refresh(existing)

    payload = SessionFromDraftCreate(
        title="День ніг (чернетка)",
        description="Тестовий опис",
        planned_date=date.today() + timedelta(days=1),
        rest_duration_seconds=120,
        exercises=[
            SessionFromDraftExerciseInput(
                exercise_id=existing.id,
                note="Тримати спину рівно",
                sets=[
                    AiSessionSetDraft(planned_reps=10, planned_weight=Decimal("85.0"), is_warmup=False),
                    AiSessionSetDraft(planned_reps=8, planned_reps_max=10, planned_weight=Decimal("90.0"), planned_rpe=Decimal("8.5")),
                ],
            ),
            SessionFromDraftExerciseInput(
                new_exercise=ExerciseCreate(
                    name="Болгарські випади",
                    tracking_type="reps",
                    muscles=[
                        ExerciseMuscleInput(muscle_group_id=quad.id, role="primary", activation_weight=Decimal("1.00")),
                        ExerciseMuscleInput(muscle_group_id=glutes.id, role="secondary", activation_weight=Decimal("0.60")),
                    ],
                    tag_names=["Ноги", "Гантелі"],
                ),
                sets=[AiSessionSetDraft(planned_reps=12, planned_weight=Decimal("16.0"))],
            ),
        ],
    )

    detail = await create_session_from_draft(payload, BackgroundTasks(), db_session, athlete)
    assert detail["title"] == "День ніг (чернетка)"
    assert detail["status"] == "PLANNED"
    assert detail["trainer_id"] is None
    assert detail["is_editable_by_student"] is True
    assert len(detail["exercises"]) == 2
    assert detail["exercises"][0]["exercise"]["id"] == existing.id
    assert len(detail["exercises"][0]["sets"]) == 2
    assert detail["exercises"][1]["exercise"]["name"] == "Болгарські випади"
    assert len(detail["exercises"][1]["exercise"]["muscles"]) == 2
    assert {t.name for t in detail["exercises"][1]["exercise"]["tags"]} == {"ноги", "гантелі"}


@pytest.mark.asyncio
async def test_create_session_from_draft_for_student_and_idor(db_session: AsyncSession):
    trainer = await _create_user(db_session, 2001, "Тренер Макс", is_trainer=True)
    student = await _create_user(db_session, 2002, "Іван", is_trainer=False)
    stranger = await _create_user(db_session, 2003, "Незнайомець", is_trainer=False)

    db_session.add(
        TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE")
    )
    ex = Exercise(owner_id=trainer.id, name="Жим лежачи", is_system=False, tracking_type="reps")
    db_session.add(ex)
    await db_session.commit()
    await db_session.refresh(ex)

    # Чужий користувач -> 403
    bad_payload = SessionFromDraftCreate(
        title="Спроба IDOR",
        planned_date=date.today(),
        assign_to_student_id=stranger.id,
        exercises=[SessionFromDraftExerciseInput(exercise_id=ex.id, sets=[AiSessionSetDraft(planned_reps=10)])],
    )
    with pytest.raises(HTTPException) as exc_info:
        await create_session_from_draft(bad_payload, BackgroundTasks(), db_session, trainer)
    assert exc_info.value.status_code == 403

    # Активний учень -> успішно створено з trainer_id
    ok_payload = SessionFromDraftCreate(
        title="Груди Іван",
        planned_date=date.today(),
        assign_to_student_id=student.id,
        notify_student=False,
        exercises=[
            SessionFromDraftExerciseInput(
                exercise_id=ex.id,
                sets=[AiSessionSetDraft(planned_reps=10, planned_weight=Decimal("70"))],
            )
        ],
    )
    detail = await create_session_from_draft(ok_payload, BackgroundTasks(), db_session, trainer)
    assert detail["owner_id"] == student.id
    assert detail["trainer_id"] == trainer.id
    assert detail["is_editable_by_student"] is False


@pytest.mark.asyncio
async def test_ai_command_open_exercise_form_no_db_writes(db_session: AsyncSession):
    athlete = await _create_user(db_session, 3001, "Анна", is_trainer=False)
    quad = await _get_leaf_by_slug(db_session, "quadriceps")

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="int_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="fc_1",
                        name="list_muscle_groups",
                        arguments={},
                    )
                ],
                output_text=None,
            ),
            SimpleNamespace(
                id="int_2",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="fc_2",
                        name="open_exercise_form",
                        arguments={
                            "name": "Болгарські випади",
                            "tracking_type": "reps",
                            "description": "Базова вправа на одну ногу",
                            "details": "Задня нога на лаві, корпус злегка вперед",
                            "muscles": [
                                {"slug": "quadriceps", "role": "primary", "activation_weight": 1.5},  # має обрізатись до 1.00
                                {"slug": "nonexistent_slug", "role": "secondary"},  # має відсіятись
                                {"slug": "gluteus_maximus", "role": "secondary"},
                            ],
                            "tag_names": ["Ноги", "Гантелі"],
                            "assistant_message": "Заповнив форму для болгарських випадів.",
                        },
                    )
                ],
                output_text=None,
            ),
        ]
    )

    resp = await run_ai_command(
        db_session,
        athlete,
        "Створи вправу болгарські випади",
        today=date(2026, 12, 26),
        client_override=fake_client,
    )

    assert resp.action == "open_exercise_form"
    assert resp.exercise_draft is not None
    assert resp.exercise_draft.name == "Болгарські випади"
    assert len(resp.exercise_draft.muscles) == 2
    by_id = {m.muscle_group_id: m for m in resp.exercise_draft.muscles}
    assert by_id[quad.id].activation_weight == Decimal("1.00")
    assert by_id[quad.id].muscle_group.slug == "quadriceps"

    # Жодного запису в БД!
    ex_count = (await db_session.execute(select(func.count(Exercise.id)))).scalar()
    assert ex_count == 0

    # Перевіряємо обмеження Gemini 3.5 Flash-Lite & Interactions API
    for call in fake_client.interactions.calls:
        assert "temperature" not in call
        assert "top_p" not in call
        assert "top_k" not in call
        assert "tools" in call
        assert "system_instruction" in call
        tool_names = {t["name"] for t in call["tools"]}
        assert "list_my_students" not in tool_names
        assert "get_student_planning_context" not in tool_names

    # Другий виклик містить previous_interaction_id та function_result
    assert fake_client.interactions.calls[1]["previous_interaction_id"] == "int_1"
    assert fake_client.interactions.calls[1]["input"][0]["type"] == "function_result"
    assert fake_client.interactions.calls[1]["input"][0]["call_id"] == "fc_1"


@pytest.mark.asyncio
async def test_ai_command_trainer_plans_student_leg_day_no_db_writes(db_session: AsyncSession):
    trainer = await _create_user(db_session, 4001, "Тренер Дмитро", is_trainer=True)
    student = await _create_user(db_session, 4002, "Іван", is_trainer=False)

    cutoff_date = date(2026, 12, 10)
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff_date,
            trainer_note="Берегти ліве коліно",
        )
    )

    squat = Exercise(owner_id=trainer.id, name="Присідання зі штангою", is_system=False, tracking_type="reps")
    db_session.add(squat)
    await db_session.flush()

    prog = WorkoutProgram(owner_id=trainer.id, assigned_student_id=student.id, title="Програма Івана")
    db_session.add(prog)
    await db_session.flush()

    leg_day = WorkoutDay(owner_id=trainer.id, program_id=prog.id, position=1, title="День ніг")
    db_session.add(leg_day)
    await db_session.flush()

    we = WorkoutExercise(workout_day_id=leg_day.id, exercise_id=squat.id, position=1)
    db_session.add(we)
    await db_session.flush()
    db_session.add(
        WorkoutSetTemplate(
            workout_exercise_id=we.id,
            position=1,
            target_reps=8,
            target_weight=Decimal("80.0"),
            is_warmup=False,
        )
    )

    # Стара сесія до can_view_history_after (має бути відфільтрована!)
    old_sess = TrainingSession(
        owner_id=student.id,
        title="Старе секретне тренування",
        planned_date=date(2026, 12, 1),
        status="DONE",
    )
    # Нова сесія після cutoff_date (видима + дає last_sets)
    recent_sess = TrainingSession(
        owner_id=student.id,
        trainer_id=trainer.id,
        source_workout_day_id=leg_day.id,
        title="Минулі ноги",
        planned_date=date(2026, 12, 20),
        status="DONE",
        student_feedback_rating=4,
        student_feedback_comment="Добре зайшло",
    )
    db_session.add_all([old_sess, recent_sess])
    await db_session.flush()
    se_r = SessionExercise(session_id=recent_sess.id, exercise_id=squat.id, position=1)
    db_session.add(se_r)
    await db_session.flush()
    db_session.add(
        SessionExerciseSet(
            session_exercise_id=se_r.id,
            position=1,
            planned_reps=8,
            planned_weight=Decimal("80.0"),
            actual_reps=8,
            actual_weight=Decimal("80.0"),
            completed=True,
            is_warmup=False,
        )
    )
    await db_session.commit()

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="t_1",
                steps=[SimpleNamespace(type="function_call", id="c1", name="list_my_students", arguments={})],
            ),
            SimpleNamespace(
                id="t_2",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c2",
                        name="get_student_planning_context",
                        arguments={"student_id": student.id},
                    )
                ],
            ),
            SimpleNamespace(
                id="t_3",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c3",
                        name="get_workout_day_details",
                        arguments={"workout_day_id": leg_day.id},
                    )
                ],
            ),
            SimpleNamespace(
                id="t_4",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c4",
                        name="open_session_planner",
                        arguments={
                            "title": "День ніг",
                            "planned_date": "2026-12-27",
                            "assign_to_student_id": student.id,
                            "source_workout_day_id": leg_day.id,
                            "exercises": [
                                {
                                    "exercise_id": squat.id,
                                    "sets": [{"planned_reps": 8, "planned_weight": 85}],
                                }
                            ],
                            "assistant_message": "Поставив день ніг для Івана з присідом 85 кг (+5 кг).",
                        },
                    )
                ],
            ),
        ]
    )

    resp = await run_ai_command(
        db_session,
        trainer,
        "Постав для Івана тренування ніг з його програми і вагу на присяді збільш на 5кг",
        today=date(2026, 12, 26),
        client_override=fake_client,
    )

    assert resp.action == "open_session_planner"
    assert resp.session_draft is not None
    assert resp.session_draft.assign_to_student_id == student.id
    assert resp.session_draft.assign_to_student_name == "Іван"
    assert resp.session_draft.source_workout_day_id == leg_day.id
    assert resp.session_draft.planned_date == date(2026, 12, 27)
    assert len(resp.session_draft.exercises) == 1
    draft_ex = resp.session_draft.exercises[0]
    assert draft_ex.exercise_id == squat.id
    assert draft_ex.exercise.name == "Присідання зі штангою"
    assert draft_ex.sets[0].planned_weight == Decimal("85.00")
    assert len(draft_ex.last_sets) == 1
    assert draft_ex.last_sets[0].weight == 80.0

    # Перевіряємо, що can_view_history_after відфільтрував стару сесію
    ctx_payload = fake_client.interactions.calls[2]["input"][0]["result"][0]["text"]
    assert "Старе секретне тренування" not in ctx_payload
    assert "Минулі ноги" in ctx_payload
    assert "Берегти ліве коліно" in ctx_payload

    # Перевіряємо, що в БД НЕ створилась нова сесія (було 2)
    sess_count = (await db_session.execute(select(func.count(TrainingSession.id)))).scalar()
    assert sess_count == 2


@pytest.mark.asyncio
async def test_ai_command_security_student_cannot_access_other_users(db_session: AsyncSession):
    trainer = await _create_user(db_session, 5001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 5002, "Учень", is_trainer=False)
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            trainer_note="Приватна нотатка тренера",
        )
    )
    await db_session.commit()

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="s_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="fc_bad",
                        name="open_session_planner",
                        arguments={
                            "title": "Хак",
                            "planned_date": "2026-12-26",
                            "assign_to_student_id": trainer.id,
                            "exercises": [],
                        },
                    )
                ],
            )
        ]
    )

    resp = await run_ai_command(
        db_session, student, "Признач тренування тренеру", today=date(2026, 12, 26), client_override=fake_client
    )
    assert resp.action == "message"
    assert "лише тренер" in (resp.assistant_message or "").lower()


@pytest.mark.asyncio
async def test_transcribe_audio_uses_smart_mode_and_custom_vocab(db_session: AsyncSession):
    trainer = await _create_user(db_session, 6001, "Тренер Оля", is_trainer=True)
    student = await _create_user(db_session, 6002, "Богдан", is_trainer=False)
    db_session.add(TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE"))
    db_session.add(Exercise(owner_id=trainer.id, name="Згинання Зоттмана", is_system=False, tracking_type="reps"))
    await db_session.commit()

    fake_client = FakeGenaiClient([SimpleNamespace(output_text="Постав Богдану згинання Зоттмана")])
    text = await transcribe_audio(
        db_session,
        trainer,
        b"fake-audio-bytes",
        "audio/webm;codecs=opus",
        client_override=fake_client,
    )
    assert text == "Постав Богдану згинання Зоттмана"
    assert len(fake_client.interactions.calls) == 1
    call = fake_client.interactions.calls[0]
    assert call["model"] == "gemini-transcribe-1"
    assert call["input"][0]["mime_type"] == "audio/webm"
    tc = call["generation_config"]["transcription_config"]
    assert tc["mode"] == "smart"
    assert "diarization_mode" not in tc
    assert "timestamp_granularities" not in tc
    assert "Богдан" in tc["custom_vocabulary"]
    assert "Згинання Зоттмана" in tc["custom_vocabulary"]
    assert "RPE" in tc["custom_vocabulary"]


@pytest.mark.asyncio
async def test_workspace_chain_exercise_program_session_no_db_writes(db_session: AsyncSession):
    trainer = await _create_user(db_session, 7001, "Тренер Ігор", is_trainer=True)
    student = await _create_user(db_session, 7002, "Максим", is_trainer=False)
    db_session.add(
        TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE")
    )
    await db_session.commit()

    from app.services.ai_assistant import run_ai_workspace

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="w_1",
                steps=[
                    SimpleNamespace(type="function_call", id="c1", name="list_muscle_groups", arguments={}),
                    SimpleNamespace(type="function_call", id="c2", name="list_my_students", arguments={}),
                ],
            ),
            SimpleNamespace(
                id="w_2",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c3",
                        name="draft_create_exercise",
                        arguments={
                            "temp_id": "ex_1",
                            "name": "Присідання Гоблет",
                            "tracking_type": "reps",
                            "muscles": [{"slug": "quadriceps", "role": "primary", "activation_weight": 1.0}],
                        },
                    )
                ],
            ),
            SimpleNamespace(
                id="w_3",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c4",
                        name="draft_create_program",
                        arguments={
                            "temp_id": "prog_1",
                            "title": "Програма Максима",
                            "assign_to_student_id": student.id,
                            "days": [
                                {
                                    "temp_id": "day_1",
                                    "title": "Ноги А",
                                    "exercises": [
                                        {
                                            "exercise_ref": "draft:ex_1",
                                            "sets": [{"planned_reps": 12, "planned_weight": 20}],
                                        }
                                    ],
                                }
                            ],
                        },
                    )
                ],
            ),
            SimpleNamespace(
                id="w_4",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c5",
                        name="draft_plan_session",
                        arguments={
                            "temp_id": "sess_1",
                            "title": "Ноги А (старт)",
                            "planned_date": "2026-12-27",
                            "assign_to_student_id": student.id,
                            "source_workout_day_ref": "draft:day_1",
                            "exercises": [
                                {
                                    "exercise_ref": "draft:ex_1",
                                    "sets": [{"planned_reps": 12, "planned_weight": 20}],
                                }
                            ],
                        },
                    )
                ],
            ),
            SimpleNamespace(
                id="w_5",
                steps=[],
                output_text="Підготував вправу, програму та тренування для Максима.",
            ),
        ]
    )

    resp = await run_ai_workspace(
        db_session,
        trainer,
        "Створи Присідання Гоблет, програму для Максима і заплануй день 1 на завтра",
        model="gemini-helium",
        today=date(2026, 12, 26),
        client_override=fake_client,
    )

    assert resp.model_used == "gemini-helium"
    assert [it.temp_id for it in resp.items] == ["ex_1", "prog_1", "sess_1"]
    assert resp.items[1].depends_on == ["ex_1"]
    assert resp.items[2].depends_on == ["ex_1", "prog_1"]
    assert resp.items[2].session_draft.source_workout_day_ref == "draft:day_1"
    assert resp.items[2].session_draft.assign_to_student_name == "Максим"
    for call in fake_client.interactions.calls:
        assert call["model"] == "gemini-helium"

    # Жодного запису в БД!
    assert (await db_session.execute(select(func.count(Exercise.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(WorkoutProgram.id)))).scalar() == 0
    assert (await db_session.execute(select(func.count(TrainingSession.id)))).scalar() == 0


@pytest.mark.asyncio
async def test_workspace_qa_muscle_load_and_history_cutoff(db_session: AsyncSession):
    trainer = await _create_user(db_session, 8001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 8002, "Учень", is_trainer=False)
    quad = await _get_leaf_by_slug(db_session, "quadriceps")

    cutoff = date.today() - timedelta(days=5)
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff,
        )
    )
    ex = Exercise(owner_id=student.id, name="Жим ногами", is_system=False, tracking_type="reps")
    db_session.add(ex)
    await db_session.flush()
    db_session.add(ExerciseMuscle(exercise_id=ex.id, muscle_group_id=quad.id, role="primary", activation_weight=Decimal("1.00")))

    old_s = TrainingSession(owner_id=student.id, title="Стара", planned_date=date.today() - timedelta(days=20), status="DONE")
    new_s = TrainingSession(owner_id=student.id, title="Нова", planned_date=date.today() - timedelta(days=1), status="DONE")
    db_session.add_all([old_s, new_s])
    await db_session.flush()
    for sess, w in [(old_s, Decimal("200")), (new_s, Decimal("120"))]:
        se = SessionExercise(session_id=sess.id, exercise_id=ex.id, position=1)
        db_session.add(se)
        await db_session.flush()
        db_session.add(
            SessionExerciseSet(
                session_exercise_id=se.id, position=1, planned_reps=10, planned_weight=w,
                actual_reps=10, actual_weight=w, completed=True, is_warmup=False,
            )
        )
    await db_session.commit()

    from app.services.ai_assistant import run_ai_workspace

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="q_1",
                steps=[
                    SimpleNamespace(type="function_call", id="qc1", name="get_muscle_load_stats", arguments={"days": 30, "student_id": student.id}),
                    SimpleNamespace(type="function_call", id="qc2", name="get_exercise_history_stats", arguments={"exercise_id": ex.id, "student_id": student.id}),
                ],
            ),
            SimpleNamespace(
                id="q_2",
                steps=[],
                output_text="За доступний період максимум 120 кг.",
            ),
        ]
    )

    resp = await run_ai_workspace(
        db_session,
        trainer,
        "Яка статистика учня?",
        today=date.today(),
        client_override=fake_client,
    )
    assert resp.items == []
    assert "120 кг" in resp.answer_text
    history_payload = fake_client.interactions.calls[1]["input"][1]["result"][0]["text"]
    assert "Стара" not in history_payload
    assert '"max_weight": 120.0' in history_payload
    assert '"total_sessions": 1' in history_payload


@pytest.mark.asyncio
async def test_workspace_update_template_and_followup_current_drafts(db_session: AsyncSession):
    athlete = await _create_user(db_session, 9001, "Сашко", is_trainer=False)
    ex1 = Exercise(owner_id=athlete.id, name="Жим гантелей", is_system=False, tracking_type="reps")
    db_session.add(ex1)
    await db_session.flush()
    wd = WorkoutDay(owner_id=athlete.id, program_id=None, title="Верх тіла")
    db_session.add(wd)
    await db_session.commit()
    await db_session.refresh(wd)

    from app.services.ai_assistant import run_ai_workspace

    fake_client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="u_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="uc1",
                        name="draft_update_workout_day",
                        arguments={
                            "temp_id": "tpl_1",
                            "workout_day_id": wd.id,
                            "title": "Верх тіла (оновлено)",
                            "exercises": [{"exercise_id": ex1.id, "sets": [{"planned_reps": 10, "planned_weight": 24}]}],
                        },
                    )
                ],
            ),
            SimpleNamespace(id="u_2", steps=[], output_text="Оновив чернетку шаблону."),
        ]
    )
    r1 = await run_ai_workspace(db_session, athlete, "Онови Верх тіла", client_override=fake_client)
    assert len(r1.items) == 1
    assert r1.items[0].kind == "workout_day_update"
    assert r1.items[0].workout_day_id == wd.id

    fake_client_2 = FakeGenaiClient(
        [
            SimpleNamespace(
                id="u_3",
                steps=[SimpleNamespace(type="function_call", id="uc2", name="remove_draft", arguments={"temp_id": "tpl_1"})],
            ),
            SimpleNamespace(id="u_4", steps=[], output_text="Видалив чернетку."),
        ]
    )
    r2 = await run_ai_workspace(
        db_session, athlete, "Прибери цю чернетку", current_drafts=r1.items, client_override=fake_client_2
    )
    assert r2.items == []
    assert "tpl_1" in fake_client_2.interactions.calls[0]["system_instruction"]


@pytest.mark.asyncio
async def test_save_workout_day_and_program_from_draft_and_idor(db_session: AsyncSession):
    trainer = await _create_user(db_session, 10001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 10002, "Учень", is_trainer=False)
    other = await _create_user(db_session, 10003, "Інший", is_trainer=False)
    db_session.add(TrainerRelationship(trainer_id=trainer.id, student_id=student.id, status="ACTIVE"))
    ex = Exercise(owner_id=trainer.id, name="Тяга блоку", is_system=False, tracking_type="reps")
    db_session.add(ex)
    await db_session.commit()
    await db_session.refresh(ex)

    from app.api.programs import save_program_from_draft
    from app.api.workout_days import save_workout_day_from_draft
    from app.schemas import (
        ProgramDayFromDraftInput,
        ProgramFromDraftCreate,
        WorkoutDayFromDraftCreate,
        WorkoutDayFromDraftExerciseInput,
    )

    tpl = await save_workout_day_from_draft(
        WorkoutDayFromDraftCreate(
            title="Спина тест",
            exercises=[
                WorkoutDayFromDraftExerciseInput(
                    exercise_id=ex.id,
                    sets=[AiSessionSetDraft(planned_reps=10, planned_weight=Decimal("50"))],
                )
            ],
        ),
        db_session,
        trainer,
    )
    assert tpl["title"] == "Спина тест"
    assert len(tpl["exercises"]) == 1

    # IDOR: інший не може редагувати шаблон
    with pytest.raises(HTTPException) as exc:
        await save_workout_day_from_draft(
            WorkoutDayFromDraftCreate(workout_day_id=tpl["id"], title="Хак", exercises=[]),
            db_session,
            other,
        )
    assert exc.value.status_code == 403

    # Створення програми з 2 днями і day_id_map
    prog_resp = await save_program_from_draft(
        ProgramFromDraftCreate(
            title="Сила 2 дні",
            assigned_student_id=student.id,
            days=[
                ProgramDayFromDraftInput(temp_id="d1", title="День 1", exercises=[WorkoutDayFromDraftExerciseInput(exercise_id=ex.id, sets=[AiSessionSetDraft(planned_reps=8)])]),
                ProgramDayFromDraftInput(temp_id="d2", title="День 2", exercises=[]),
            ],
        ),
        db_session,
        trainer,
    )
    assert prog_resp.program.title == "Сила 2 дні"
    assert prog_resp.program.assigned_student_id == student.id
    assert set(prog_resp.day_id_map.keys()) == {"d1", "d2"}

    # Оновлення програми залишає лише 1 день (другий видаляється)
    prog_upd = await save_program_from_draft(
        ProgramFromDraftCreate(
            program_id=prog_resp.program.id,
            title="Сила 1 день",
            assigned_student_id=student.id,
            days=[
                ProgramDayFromDraftInput(
                    temp_id="d1",
                    day_id=prog_resp.day_id_map["d1"],
                    title="День 1 (оновлено)",
                    exercises=[WorkoutDayFromDraftExerciseInput(exercise_id=ex.id, sets=[AiSessionSetDraft(planned_reps=12)])],
                )
            ],
        ),
        db_session,
        trainer,
    )
    assert prog_upd.program.title == "Сила 1 день"
    days_left = (
        await db_session.execute(
            select(WorkoutDay).where(WorkoutDay.program_id == prog_resp.program.id)
        )
    ).scalars().all()
    assert len(days_left) == 1
    assert days_left[0].title == "День 1 (оновлено)"


@pytest.mark.asyncio
async def test_generate_exercise_media_gif_2x2_and_video_omni():
    import base64
    import io
    from PIL import Image
    from app.services.ai_media import generate_exercise_media

    # Створюємо 512x512 2x2 тестовий PNG
    sheet = Image.new("RGB", (512, 512), (15, 23, 42))
    colors = [(255, 0, 0), (0, 255, 0), (0, 0, 255), (255, 255, 0)]
    boxes = [(0, 0, 256, 256), (256, 0, 512, 256), (0, 256, 256, 512), (256, 256, 512, 512)]
    for col, box in zip(colors, boxes):
        sheet.paste(col, box)
    buf = io.BytesIO()
    sheet.save(buf, format="PNG")
    img_b64 = base64.b64encode(buf.getvalue()).decode("utf-8")

    fake_img_client = FakeGenaiClient(
        [SimpleNamespace(output_image=SimpleNamespace(data=img_b64), steps=[])]
    )
    gif_bytes, mime, fname = await generate_exercise_media(
        "Присідання",
        primary_muscles=["Квадрицепс"],
        mode="gif_2x2",
        client_override=fake_img_client,
    )
    assert mime == "image/gif"
    assert fname == "exercise_demo.gif"
    assert fake_img_client.interactions.calls[0]["model"] == "gemini-nano-banana-2.1"
    with Image.open(io.BytesIO(gif_bytes)) as parsed:
        assert parsed.format == "GIF"
        assert parsed.n_frames == 6  # ping-pong 0,1,2,3,2,1

    # Тест video_omni
    fake_mp4 = b"\x00\x00\x00\x18ftypmp42fakevideo"
    fake_vid_client = FakeGenaiClient(
        [SimpleNamespace(output_video=SimpleNamespace(data=base64.b64encode(fake_mp4).decode()), steps=[])]
    )
    vid_bytes, v_mime, v_fname = await generate_exercise_media(
        "Присідання",
        mode="video_omni",
        duration_sec=4,
        client_override=fake_vid_client,
    )
    assert v_mime == "video/mp4"
    assert v_fname == "exercise_demo.mp4"
    assert vid_bytes == fake_mp4
    v_call = fake_vid_client.interactions.calls[0]
    assert v_call["model"] == "gemini-omni-1.2-flash"
    assert v_call["response_format"]["duration"] == "4s"
    assert v_call["response_format"]["resolution"] == "720p"


@pytest.mark.asyncio
async def test_workspace_upfront_prefetch_and_draft_summary(db_session: AsyncSession):
    trainer = await _create_user(db_session, 11001, "Тренер Тарас", is_trainer=True)
    student = await _create_user(db_session, 11002, "Олексій", is_trainer=False)
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            trainer_note="Уникати глибоких присідів",
        )
    )
    ex = Exercise(
        owner_id=trainer.id,
        name="Жим на похилій лавці",
        description="Лавка 30°, акцент на верх грудей",
        is_system=False,
        tracking_type="reps",
    )
    db_session.add(ex)
    await db_session.commit()
    await db_session.refresh(ex)

    from app.services.ai_assistant import run_ai_workspace

    # Перший виклик створює чернетку для Олексія
    c1 = FakeGenaiClient(
        [
            SimpleNamespace(
                id="pf_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="fc1",
                        name="draft_plan_session",
                        arguments={
                            "temp_id": "sess_alex",
                            "title": "Груди Олексію",
                            "description": "Фокус на верх",
                            "planned_date": "2026-12-29",
                            "assign_to_student_id": student.id,
                            "exercises": [
                                {
                                    "exercise_id": ex.id,
                                    "sets": [{"planned_reps": 10, "planned_weight": 50, "planned_rpe": 8}],
                                }
                            ],
                        },
                    )
                ],
            ),
            SimpleNamespace(id="pf_2", steps=[], output_text="Створив тренування."),
        ]
    )
    r1 = await run_ai_workspace(
        db_session, trainer, "Склади груди Олексію", today=date(2026, 12, 28), client_override=c1
    )
    sys_1 = c1.interactions.calls[0]["system_instruction"]
    assert f"user_id={trainer.id}" in sys_1
    assert f"student_id={student.id}" in sys_1
    assert "Олексій" in sys_1
    assert "Уникати глибоких присідів" in sys_1
    assert f"id={ex.id}" in sys_1
    assert "Жим на похилій лавці" in sys_1
    assert "quadriceps(Квадрицепс)" in sys_1

    # Другий виклик (follow-up) НЕ передає assign_to_student_id/planned_date/description -> мають зберегтись!
    c2 = FakeGenaiClient(
        [
            SimpleNamespace(
                id="pf_3",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="fc2",
                        name="draft_plan_session",
                        arguments={
                            "temp_id": "sess_alex",
                            "title": "Груди Олексію (важче)",
                            "exercises": [
                                {
                                    "exercise_id": ex.id,
                                    "sets": [{"planned_reps": 8, "planned_weight": 55, "planned_rpe": 8.5}],
                                }
                            ],
                        },
                    )
                ],
            ),
            SimpleNamespace(id="pf_4", steps=[], output_text="Збільшив вагу."),
        ]
    )
    r2 = await run_ai_workspace(
        db_session,
        trainer,
        "Збільш вагу на 5 кг",
        today=date(2026, 12, 28),
        current_drafts=r1.items,
        client_override=c2,
    )
    sys_2 = c2.interactions.calls[0]["system_instruction"]
    assert f'"assign_to_student_id": {student.id}' in sys_2
    assert '"planned_date": "2026-12-29"' in sys_2

    assert len(r2.items) == 1
    sd = r2.items[0].session_draft
    assert sd is not None
    assert sd.assign_to_student_id == student.id
    assert sd.assign_to_student_name == "Олексій"
    assert sd.planned_date == date(2026, 12, 29)
    assert sd.description == "Фокус на верх"
    assert sd.exercises[0].sets[0].planned_weight == Decimal("55.00")


@pytest.mark.asyncio
async def test_workspace_get_planning_context_ignores_cutoff_for_student(db_session: AsyncSession):
    trainer = await _create_user(db_session, 12001, "Тренер", is_trainer=True)
    student = await _create_user(db_session, 12002, "Петро", is_trainer=False)
    stranger = await _create_user(db_session, 12003, "Чужий", is_trainer=False)

    cutoff = date(2026, 12, 20)
    db_session.add(
        TrainerRelationship(
            trainer_id=trainer.id,
            student_id=student.id,
            status="ACTIVE",
            can_view_history_after=cutoff,
            trainer_note="Готується до півмарафону",
        )
    )
    old_sess = TrainingSession(
        owner_id=student.id,
        title="Старе тренування до cutoff",
        planned_date=date(2026, 11, 15),
        status="DONE",
    )
    assigned_prog = WorkoutProgram(owner_id=trainer.id, assigned_student_id=student.id, title="Програма Петра")
    general_prog = WorkoutProgram(owner_id=trainer.id, assigned_student_id=None, title="Загальна база")
    db_session.add_all([old_sess, assigned_prog, general_prog])
    await db_session.commit()

    from app.services.ai_assistant import run_ai_workspace

    client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="pc_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="c_ok",
                        name="get_planning_context",
                        arguments={"target_student_id": student.id},
                    ),
                    SimpleNamespace(
                        type="function_call",
                        id="c_bad",
                        name="get_planning_context",
                        arguments={"target_student_id": stranger.id},
                    ),
                ],
            ),
            SimpleNamespace(id="pc_2", steps=[], output_text="Контекст отримано."),
        ]
    )
    await run_ai_workspace(
        db_session, trainer, "Перевір контекст Петра", today=date(2026, 12, 28), client_override=client
    )
    ok_payload = client.interactions.calls[1]["input"][0]["result"][0]["text"]
    bad_payload = client.interactions.calls[1]["input"][1]["result"][0]["text"]
    assert "Старе тренування до cutoff" in ok_payload
    assert "Програма Петра" in ok_payload
    assert "Загальна база" in ok_payload
    assert "Готується до півмарафону" in ok_payload
    assert "error" in bad_payload


@pytest.mark.asyncio
async def test_workspace_auto_promote_inline_new_exercise_and_no_tags(db_session: AsyncSession):
    athlete = await _create_user(db_session, 13001, "Наталя", is_trainer=False)

    from app.services.ai_assistant import run_ai_workspace

    client = FakeGenaiClient(
        [
            SimpleNamespace(
                id="ap_1",
                steps=[
                    SimpleNamespace(
                        type="function_call",
                        id="ap_c1",
                        name="draft_create_exercise",
                        arguments={
                            "temp_id": "ex_explicit",
                            "name": "Тяга верхнього блоку вузьким хватом",
                            "tracking_type": "reps",
                            "description": "Вузька V-ручка, акцент на низ найширших",
                            "details": "Сидіти рівно, тягнути до верхньої частини грудей.",
                            "muscles": [
                                {"slug": "latissimus_dorsi", "role": "primary", "activation_weight": 1.0},
                                {"slug": "biceps_brachii", "role": "secondary", "activation_weight": 0.5},
                            ],
                            "tag_names": ["Спина", "Блок"],  # має проігноруватись!
                        },
                    ),
                    SimpleNamespace(
                        type="function_call",
                        id="ap_c2",
                        name="draft_plan_session",
                        arguments={
                            "temp_id": "sess_1",
                            "title": "Спина + Ноги",
                            "planned_date": "2026-12-28",
                            "exercises": [
                                {
                                    "exercise_ref": "draft:ex_explicit",
                                    "sets": [{"planned_reps": 12, "planned_rpe": 8}],
                                },
                                {
                                    # Навмисно інлайновий new_exercise -> має автоматично стати видимою вкладкою!
                                    "new_exercise": {
                                        "name": "Гіперекстензія",
                                        "tracking_type": "reps",
                                        "description": "Упор в стегна, акцент на розгиначі",
                                        "details": "Опускання з рівною спиною, підйом до прямої лінії.",
                                        "muscles": [
                                            {"slug": "erector_spinae", "role": "primary", "activation_weight": 1.0},
                                            {"slug": "gluteus_maximus", "role": "secondary", "activation_weight": 0.5},
                                        ],
                                        "tag_names": ["Зайвий тег"],
                                    },
                                    "sets": [{"planned_reps": 15, "planned_rpe": 7.5}],
                                },
                            ],
                        },
                    ),
                ],
            ),
            SimpleNamespace(id="ap_2", steps=[], output_text="Підготував вправи та тренування."),
        ]
    )

    resp = await run_ai_workspace(
        db_session, athlete, "Склади спину", today=date(2026, 12, 28), client_override=client
    )
    # Мають бути 3 окремі видимі вкладки: ex_explicit, автопромоутована Гіперекстензія, та sess_1!
    assert len(resp.items) == 3
    ex_items = [it for it in resp.items if it.kind == "exercise_create"]
    assert len(ex_items) == 2
    assert {it.title for it in ex_items} == {"Тяга верхнього блоку вузьким хватом", "Гіперекстензія"}
    for it in ex_items:
        assert it.exercise_draft is not None
        assert it.exercise_draft.tag_names == []
        assert it.exercise_draft.tags == []

    sess_item = next(it for it in resp.items if it.kind == "session_plan")
    assert sess_item.session_draft is not None
    assert len(sess_item.depends_on) == 2
    for ex in sess_item.session_draft.exercises:
        assert ex.new_exercise is None
        assert ex.exercise_ref is not None and ex.exercise_ref.startswith("draft:")


