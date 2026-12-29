import sys
from datetime import date, datetime, timedelta
from decimal import Decimal
from pathlib import Path

import httpx
import pytest
import pytest_asyncio
from sqlalchemy import event, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from app.config import settings  # noqa: E402
from app.database import get_db  # noqa: E402
from app.main import app  # noqa: E402
from app.models import (  # noqa: E402
    Base,
    CoachInvite,
    Exercise,
    SessionExercise,
    SessionExerciseSet,
    TrainerRelationship,
    TrainingSession,
    User,
    WorkoutDay,
)
from app.services import notifications  # noqa: E402


@pytest_asyncio.fixture
async def api_env(monkeypatch):
    engine = create_async_engine("sqlite+aiosqlite:///:memory:", echo=False)

    @event.listens_for(engine.sync_engine, "connect")
    def _enable_fk(dbapi_conn, _conn_record):
        cursor = dbapi_conn.cursor()
        cursor.execute("PRAGMA foreign_keys=ON")
        cursor.close()

    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)

    session_factory = async_sessionmaker(bind=engine, class_=AsyncSession, expire_on_commit=False)

    async def override_get_db():
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    monkeypatch.setattr(settings, "DEV_AUTH_BYPASS", True)
    monkeypatch.setattr(settings, "INTERNAL_API_SECRET", "test-internal-secret")

    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        yield client, session_factory

    app.dependency_overrides.clear()
    await engine.dispose()


@pytest.mark.asyncio
async def test_dev_auth_bypass_respects_flag(api_env, monkeypatch):
    client, _ = api_env

    # Коли вимкнений — dev:* не пускає
    monkeypatch.setattr(settings, "DEV_AUTH_BYPASS", False)
    r_off = await client.get("/api/users/me", headers={"Authorization": "Bearer dev:athlete"})
    assert r_off.status_code == 401

    # Коли увімкнений — працюють ролі athlete / trainer / admin
    monkeypatch.setattr(settings, "DEV_AUTH_BYPASS", True)
    r_athlete = await client.get("/api/users/me", headers={"Authorization": "Bearer dev:athlete"})
    assert r_athlete.status_code == 200
    assert r_athlete.json()["is_trainer"] is False

    r_trainer = await client.get("/api/users/me", headers={"Authorization": "Bearer dev:trainer"})
    assert r_trainer.status_code == 200
    assert r_trainer.json()["is_trainer"] is True

    r_admin = await client.get("/api/users/me", headers={"Authorization": "Bearer dev:admin"})
    assert r_admin.status_code == 200
    assert r_admin.json()["is_admin"] is True


@pytest.mark.asyncio
async def test_idor_protections_on_sessions_and_workout_days(api_env):
    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    trainer_headers = {"Authorization": "Bearer dev:trainer"}

    # Створюємо обох користувачів через dev-auth
    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        # Чужа приватна вправа та чужий шаблон (належать тренеру, але зв'язку з учнем НЕМАЄ)
        foreign_ex = Exercise(owner_id=trainer_id, name="Secret Exercise", is_system=False)
        foreign_day = WorkoutDay(owner_id=trainer_id, title="Secret Template")
        own_ex = Exercise(owner_id=athlete_id, name="My Exercise", is_system=False)
        own_day = WorkoutDay(owner_id=athlete_id, title="My Template")
        foreign_sess = TrainingSession(
            owner_id=trainer_id,
            title="Trainer Session",
            planned_date=date.today(),
            status="IN_PROGRESS",
        )
        own_sess = TrainingSession(
            owner_id=athlete_id,
            title="Athlete Session",
            planned_date=date.today(),
            status="IN_PROGRESS",
        )
        db.add_all([foreign_ex, foreign_day, own_ex, own_day, foreign_sess, own_sess])
        await db.flush()

        foreign_se = SessionExercise(session_id=foreign_sess.id, exercise_id=foreign_ex.id, position=1)
        db.add(foreign_se)
        await db.flush()

        foreign_set = SessionExerciseSet(
            session_exercise_id=foreign_se.id,
            position=1,
            planned_reps=10,
            planned_weight=Decimal("50"),
        )
        db.add(foreign_set)
        await db.commit()

        foreign_ex_id = foreign_ex.id
        foreign_day_id = foreign_day.id
        own_day_id = own_day.id
        own_sess_id = own_sess.id
        foreign_se_id = foreign_se.id
        foreign_set_id = foreign_set.id

    # 1. Чужий from_workout_day_id -> 404 (і порожня сесія не створюється)
    r_copy = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={
            "title": "Stolen Plan",
            "planned_date": date.today().isoformat(),
            "from_workout_day_id": foreign_day_id,
        },
    )
    assert r_copy.status_code == 404

    # 2. Чужий se_id у PATCH/POST/DELETE підходів -> 404
    r_patch = await client.patch(
        f"/api/sessions/{own_sess_id}/exercises/{foreign_se_id}/sets/{foreign_set_id}",
        headers=athlete_headers,
        json={"actual_reps": 99},
    )
    assert r_patch.status_code == 404

    r_add_set = await client.post(
        f"/api/sessions/{own_sess_id}/exercises/{foreign_se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 10},
    )
    assert r_add_set.status_code == 404

    r_del_set = await client.delete(
        f"/api/sessions/{own_sess_id}/exercises/{foreign_se_id}/sets/{foreign_set_id}",
        headers=athlete_headers,
    )
    assert r_del_set.status_code == 404

    # 3. Чужа приватна вправа у сесії або шаблоні -> 403
    r_ex_sess = await client.post(
        f"/api/sessions/{own_sess_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": foreign_ex_id},
    )
    assert r_ex_sess.status_code == 403

    r_ex_day = await client.post(
        f"/api/workout-days/{own_day_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": foreign_ex_id},
    )
    assert r_ex_day.status_code == 403


@pytest.mark.asyncio
async def test_coach_invite_burns_only_on_accept(api_env):
    client, session_factory = api_env
    internal_headers = {"X-Internal-Secret": "test-internal-secret"}

    async with session_factory() as db:
        trainer = User(tg_id=101, full_name="Coach <Pro>", is_trainer=True)
        student = User(tg_id=202, full_name="Student")
        db.add_all([trainer, student])
        await db.flush()
        invite = CoachInvite(
            trainer_id=trainer.id,
            code="coach_test_abc123",
            expires_at=datetime.utcnow() + timedelta(days=30),
        )
        db.add(invite)
        await db.commit()

    # Перший check-invite -> valid=True і код лишається живим
    r1 = await client.post(
        "/api/internal/bot/check-invite",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_test_abc123"},
    )
    assert r1.status_code == 200
    assert r1.json()["valid"] is True

    # Повторний check-invite (після відхилення/закриття чату) -> усе ще valid=True
    r2 = await client.post(
        "/api/internal/bot/check-invite",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_test_abc123"},
    )
    assert r2.status_code == 200
    assert r2.json()["valid"] is True

    # Фейковий код у accept-coach не створює зв'язок
    r_fake = await client.post(
        "/api/internal/bot/accept-coach",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_fake_code", "view_full_history": True},
    )
    assert r_fake.status_code == 200
    assert r_fake.json()["status"] == "invalid"

    # Валідний accept-coach створює зв'язок і спалює інвайт
    r_ok = await client.post(
        "/api/internal/bot/accept-coach",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_test_abc123", "view_full_history": False},
    )
    assert r_ok.status_code == 200
    assert r_ok.json()["status"] == "ok"

    # Повторний check-invite та accept-coach після прийняття -> невалідні
    r_after_check = await client.post(
        "/api/internal/bot/check-invite",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_test_abc123"},
    )
    assert r_after_check.json()["valid"] is False

    r_after_accept = await client.post(
        "/api/internal/bot/accept-coach",
        headers=internal_headers,
        json={"tg_id": 202, "code": "coach_test_abc123", "view_full_history": True},
    )
    assert r_after_accept.json()["status"] == "invalid"

    async with session_factory() as db:
        rels = (await db.execute(select(TrainerRelationship))).scalars().all()
        assert len(rels) == 1
        assert rels[0].can_view_history_after == date.today()


@pytest.mark.asyncio
async def test_performed_exercises_respects_history_cutoff(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]
    cutoff = date.today()

    async with session_factory() as db:
        ex_old = Exercise(owner_id=athlete_id, name="Old Exercise", is_system=False)
        ex_new = Exercise(owner_id=athlete_id, name="New Exercise", is_system=False)
        db.add_all([ex_old, ex_new])
        await db.flush()

        db.add(
            TrainerRelationship(
                trainer_id=trainer_id,
                student_id=athlete_id,
                status="ACTIVE",
                can_view_history_after=cutoff,
            )
        )
        s_old = TrainingSession(
            owner_id=athlete_id,
            title="Past",
            planned_date=cutoff - timedelta(days=5),
            status="DONE",
        )
        s_new = TrainingSession(
            owner_id=athlete_id,
            title="Today",
            planned_date=cutoff,
            status="DONE",
        )
        db.add_all([s_old, s_new])
        await db.flush()

        db.add_all([
            SessionExercise(session_id=s_old.id, exercise_id=ex_old.id, position=1),
            SessionExercise(session_id=s_new.id, exercise_id=ex_new.id, position=1),
        ])
        await db.commit()

    # Учень бачить обидві виконані вправи
    r_me = await client.get("/api/stats/performed-exercises", headers=athlete_headers)
    assert r_me.status_code == 200
    assert {x["name"] for x in r_me.json()} == {"Old Exercise", "New Exercise"}

    # Тренер бачить тільки ту, що >= cutoff
    r_tr = await client.get(
        f"/api/stats/performed-exercises?student_id={athlete_id}",
        headers=trainer_headers,
    )
    assert r_tr.status_code == 200
    assert [x["name"] for x in r_tr.json()] == ["New Exercise"]


@pytest.mark.asyncio
async def test_notification_html_escaping(monkeypatch):
    sent: list[tuple[int, str]] = []

    async def fake_send(chat_id: int, text: str) -> None:
        sent.append((chat_id, text))

    monkeypatch.setattr(notifications, "_send_telegram_message", fake_send)

    await notifications.notify_session_assigned(
        student_tg_id=123,
        trainer_name="Alex <Pro> & Co",
        session_title="Push & Pull <Day 1>",
        planned_date=date(2026, 12, 19),
    )
    await notifications.notify_session_finished(
        trainer_tg_id=456,
        student_name="Bob <3",
        session_title="Legs & Core",
    )

    assert len(sent) == 2
    assert "Alex &lt;Pro&gt; &amp; Co" in sent[0][1]
    assert "Push &amp; Pull &lt;Day 1&gt;" in sent[0][1]
    assert "Bob &lt;3" in sent[1][1]
    assert "Legs &amp; Core" in sent[1][1]


@pytest.mark.asyncio
async def test_copy_from_workout_day_and_session(api_env):
    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    trainer_headers = {"Authorization": "Bearer dev:trainer"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        ex1 = Exercise(owner_id=athlete_id, name="Squat", is_system=False)
        ex2 = Exercise(owner_id=athlete_id, name="Bench", is_system=False)
        db.add_all([ex1, ex2])
        await db.flush()

        # Джерело в галереї з 1 вправою і 1 підходом
        src_day = WorkoutDay(owner_id=athlete_id, title="Leg Template", description="Heavy")
        # Порожня вкладка дня в програмі
        empty_day = WorkoutDay(owner_id=athlete_id, title="Тренування 1")
        # Непорожня вкладка дня з 1 вправою
        non_empty_day = WorkoutDay(owner_id=athlete_id, title="My Custom Day", description="Keep me")
        # Чужий шаблон (для перевірки IDOR -> 404)
        foreign_day = WorkoutDay(owner_id=trainer_id, title="Foreign")
        db.add_all([src_day, empty_day, non_empty_day, foreign_day])
        await db.flush()

        from app.models import WorkoutExercise, WorkoutSetTemplate

        src_we = WorkoutExercise(workout_day_id=src_day.id, exercise_id=ex1.id, position=1, note="Deep")
        ne_we = WorkoutExercise(workout_day_id=non_empty_day.id, exercise_id=ex2.id, position=1)
        db.add_all([src_we, ne_we])
        await db.flush()

        db.add(
            WorkoutSetTemplate(
                workout_exercise_id=src_we.id,
                position=1,
                target_reps=8,
                target_weight=Decimal("100"),
                is_warmup=False,
            )
        )
        await db.commit()

        src_day_id = src_day.id
        empty_day_id = empty_day.id
        non_empty_day_id = non_empty_day.id
        foreign_day_id = foreign_day.id
        ex2_id = ex2.id

    # 1. Чужий шаблон -> 404
    r_idor = await client.post(
        f"/api/workout-days/{empty_day_id}/copy-from/{foreign_day_id}",
        headers=athlete_headers,
    )
    assert r_idor.status_code == 404

    # 2. Копіювання в порожню вкладку -> копіює вправу, підхід, назву й опис
    r_empty = await client.post(
        f"/api/workout-days/{empty_day_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_empty.status_code == 200
    data_empty = r_empty.json()
    assert data_empty["title"] == "Leg Template"
    assert data_empty["description"] == "Heavy"
    assert len(data_empty["exercises"]) == 1
    assert len(data_empty["exercises"][0]["sets"]) == 1

    # 3. Копіювання в непорожню вкладку -> додає в кінець, НЕ змінює назву/опис
    r_non_empty = await client.post(
        f"/api/workout-days/{non_empty_day_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_non_empty.status_code == 200
    data_ne = r_non_empty.json()
    assert data_ne["title"] == "My Custom Day"
    assert data_ne["description"] == "Keep me"
    assert len(data_ne["exercises"]) == 2
    assert data_ne["exercises"][0]["exercise_id"] == ex2_id
    assert data_ne["exercises"][1]["position"] == 2

    # 4. Те саме для сесії
    r_sess_empty = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={"title": "Тренування 1", "planned_date": date.today().isoformat(), "notify_student": False},
    )
    sess_empty_id = r_sess_empty.json()["id"]

    r_copy_s1 = await client.post(
        f"/api/sessions/{sess_empty_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_copy_s1.status_code == 200
    assert r_copy_s1.json()["title"] == "Leg Template"
    assert len(r_copy_s1.json()["exercises"]) == 1

    # Додавання в непорожню сесію (перейменуємо спочатку)
    await client.patch(
        f"/api/sessions/{sess_empty_id}",
        headers=athlete_headers,
        json={"title": "Session Custom Title"},
    )
    r_copy_s2 = await client.post(
        f"/api/sessions/{sess_empty_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_copy_s2.status_code == 200
    assert r_copy_s2.json()["title"] == "Session Custom Title"
    assert len(r_copy_s2.json()["exercises"]) == 2


@pytest.mark.asyncio
async def test_session_notify_student_explicit_only(api_env, monkeypatch):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        await db.commit()

    calls: list[tuple[int, str]] = []

    async def fake_send(chat_id: int, text: str) -> None:
        calls.append((chat_id, text))

    monkeypatch.setattr(notifications, "_send_telegram_message", fake_send)

    # notify_student=False -> повідомлення НЕ надсилається при миттєвому створенні
    r_create = await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={
            "title": "Тренування 1",
            "planned_date": date.today().isoformat(),
            "assign_to_student_id": athlete_id,
            "notify_student": False,
        },
    )
    assert r_create.status_code == 201
    sess_id = r_create.json()["id"]
    assert len(calls) == 0

    # Учень (власник) не може викликати notify-student -> 403
    r_forbidden = await client.post(
        f"/api/sessions/{sess_id}/notify-student",
        headers=athlete_headers,
    )
    assert r_forbidden.status_code == 403

    # Тренер явно викликає notify-student -> сповіщення відправлено
    r_notify = await client.post(
        f"/api/sessions/{sess_id}/notify-student",
        headers=trainer_headers,
    )
    assert r_notify.status_code == 200
    assert r_notify.json()["status"] == "sent"
    assert len(calls) == 1


@pytest.mark.asyncio
async def test_add_exercise_with_initial_set(api_env):
    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]

    async with session_factory() as db:
        ex = Exercise(owner_id=athlete_id, name="Pull Up", is_system=False)
        day = WorkoutDay(owner_id=athlete_id, title="Back Day")
        planned_sess = TrainingSession(
            owner_id=athlete_id,
            title="Planned",
            planned_date=date.today(),
            status="PLANNED",
        )
        done_sess = TrainingSession(
            owner_id=athlete_id,
            title="Past",
            planned_date=date.today() - timedelta(days=2),
            status="DONE",
        )
        db.add_all([ex, day, planned_sess, done_sess])
        await db.commit()
        ex_id, day_id, planned_id, done_id = ex.id, day.id, planned_sess.id, done_sess.id

    # Шаблон: за замовчуванням 0 підходів
    r_day_no = await client.post(
        f"/api/workout-days/{day_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id},
    )
    assert r_day_no.status_code == 201
    assert len(r_day_no.json()["sets"]) == 0

    # Шаблон: with_initial_set=True -> 1 порожній підхід
    r_day_yes = await client.post(
        f"/api/workout-days/{day_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id, "with_initial_set": True},
    )
    assert r_day_yes.status_code == 201
    assert len(r_day_yes.json()["sets"]) == 1
    assert r_day_yes.json()["sets"][0]["position"] == 1
    assert r_day_yes.json()["sets"][0]["is_warmup"] is False

    # Запланована сесія: completed=False
    r_pl = await client.post(
        f"/api/sessions/{planned_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id, "with_initial_set": True},
    )
    assert r_pl.status_code == 201
    assert len(r_pl.json()["exercises"][0]["sets"]) == 1
    assert r_pl.json()["exercises"][0]["sets"][0]["completed"] is False

    # Минула DONE-сесія: completed=True
    r_done = await client.post(
        f"/api/sessions/{done_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id, "with_initial_set": True},
    )
    assert r_done.status_code == 201
    assert len(r_done.json()["exercises"][0]["sets"]) == 1
    assert r_done.json()["exercises"][0]["sets"][0]["completed"] is True


@pytest.mark.asyncio
async def test_rpe_and_rep_ranges_flow(api_env):
    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]

    async with session_factory() as db:
        ex = Exercise(owner_id=athlete_id, name="Incline Press", is_system=False)
        src_day = WorkoutDay(owner_id=athlete_id, title="Upper A")
        empty_day = WorkoutDay(owner_id=athlete_id, title="Empty Day")
        db.add_all([ex, src_day, empty_day])
        await db.commit()
        await db.refresh(ex)
        await db.refresh(src_day)
        await db.refresh(empty_day)
        ex_id = ex.id
        src_day_id = src_day.id
        empty_day_id = empty_day.id

    # Додаємо вправу та підхід з діапазоном 8-12 і RPE 8.5
    r_we = await client.post(
        f"/api/workout-days/{src_day_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id},
    )
    assert r_we.status_code == 201
    we_id = r_we.json()["id"]

    # Валідація некоректного RPE -> 422
    r_bad_high = await client.post(
        f"/api/workout-days/exercises/{we_id}/sets",
        headers=athlete_headers,
        json={"target_reps": 8, "target_rpe": 11},
    )
    assert r_bad_high.status_code == 422

    r_bad_low = await client.post(
        f"/api/workout-days/exercises/{we_id}/sets",
        headers=athlete_headers,
        json={"target_reps": 8, "target_rpe": 0},
    )
    assert r_bad_low.status_code == 422

    r_set = await client.post(
        f"/api/workout-days/exercises/{we_id}/sets",
        headers=athlete_headers,
        json={"target_reps": 8, "target_reps_max": 12, "target_rpe": 8.5},
    )
    assert r_set.status_code == 201
    set_data = r_set.json()
    assert set_data["target_reps"] == 8
    assert set_data["target_reps_max"] == 12
    assert float(set_data["target_rpe"]) == 8.5

    # copy-from у WorkoutDay копіює target_reps_max і target_rpe
    r_copy_day = await client.post(
        f"/api/workout-days/{empty_day_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_copy_day.status_code == 200
    copied_set = r_copy_day.json()["exercises"][0]["sets"][0]
    assert copied_set["target_reps_max"] == 12
    assert float(copied_set["target_rpe"]) == 8.5

    # add_gallery_day_to_program копіює target_reps_max і target_rpe
    r_prog = await client.post(
        "/api/programs/",
        headers=athlete_headers,
        json={"title": "RPE Program"},
    )
    assert r_prog.status_code == 201
    prog_id = r_prog.json()["id"]
    r_prog_day = await client.post(
        f"/api/programs/{prog_id}/days/from-gallery/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_prog_day.status_code == 201
    prog_set = r_prog_day.json()["exercises"][0]["sets"][0]
    assert prog_set["target_reps_max"] == 12
    assert float(prog_set["target_rpe"]) == 8.5

    # Створення сесії з шаблону (минулою датою, щоб тестувати last_sets)
    yesterday = (date.today() - timedelta(days=1)).isoformat()
    r_s1 = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={
            "title": "Session 1",
            "planned_date": yesterday,
            "from_workout_day_id": src_day_id,
            "notify_student": False,
        },
    )
    assert r_s1.status_code == 201
    s1 = r_s1.json()
    s1_id = s1["id"]
    s1_se_id = s1["exercises"][0]["id"]
    s1_set = s1["exercises"][0]["sets"][0]
    assert s1_set["planned_reps"] == 8
    assert s1_set["planned_reps_max"] == 12
    assert float(s1_set["planned_rpe"]) == 8.5

    # Очищення planned_reps_max=None і запис actual_rpe=9.0
    r_patch = await client.patch(
        f"/api/sessions/{s1_id}/exercises/{s1_se_id}/sets/{s1_set['id']}",
        headers=athlete_headers,
        json={
            "planned_reps_max": None,
            "actual_reps": 10,
            "actual_weight": 60,
            "actual_rpe": 9.0,
        },
    )
    assert r_patch.status_code == 200
    assert r_patch.json()["planned_reps_max"] is None
    assert float(r_patch.json()["actual_rpe"]) == 9.0

    # Додамо ще 1 підхід з planned_rpe=8.0, перевіримо complete-all-sets
    r_add2 = await client.post(
        f"/api/sessions/{s1_id}/exercises/{s1_se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 8, "planned_reps_max": 10, "planned_rpe": 8.0},
    )
    assert r_add2.status_code == 201
    r_comp_all = await client.post(
        f"/api/sessions/{s1_id}/complete-all-sets",
        headers=athlete_headers,
    )
    assert r_comp_all.status_code == 200
    s1_sets_after = r_comp_all.json()["exercises"][0]["sets"]
    assert float(s1_sets_after[0]["actual_rpe"]) == 9.0
    assert float(s1_sets_after[1]["actual_rpe"]) == 8.0

    # save-as-template зберігає planned_reps_max і planned_rpe
    r_tmpl = await client.post(
        f"/api/sessions/{s1_id}/save-as-template",
        headers=athlete_headers,
    )
    assert r_tmpl.status_code == 201
    r_tmpl_detail = await client.get(
        f"/api/workout-days/{r_tmpl.json()['id']}",
        headers=athlete_headers,
    )
    assert r_tmpl_detail.status_code == 200
    tmpl_sets = r_tmpl_detail.json()["exercises"][0]["sets"]
    assert float(tmpl_sets[0]["target_rpe"]) == 8.5
    assert tmpl_sets[1]["target_reps_max"] == 10
    assert float(tmpl_sets[1]["target_rpe"]) == 8.0

    # Наступна сесія: copy-from і перевірка last_sets з rpe
    r_s2 = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={"title": "Session 2", "planned_date": date.today().isoformat(), "notify_student": False},
    )
    assert r_s2.status_code == 201
    s2_id = r_s2.json()["id"]
    r_s2_copy = await client.post(
        f"/api/sessions/{s2_id}/copy-from/{src_day_id}",
        headers=athlete_headers,
    )
    assert r_s2_copy.status_code == 200
    s2_ex = r_s2_copy.json()["exercises"][0]
    assert s2_ex["sets"][0]["planned_reps_max"] == 12
    assert float(s2_ex["sets"][0]["planned_rpe"]) == 8.5
    assert len(s2_ex["last_sets"]) == 2
    assert s2_ex["last_sets"][0]["rpe"] == 9.0
    assert s2_ex["last_sets"][1]["rpe"] == 8.0


@pytest.mark.asyncio
async def test_v12_leaf_only_validation_and_exercise_fields(api_env):
    from app.services.exercises import seed_muscle_groups
    from app.models import MuscleGroup

    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    async with session_factory() as db:
        await seed_muscle_groups(db)
        groups = (await db.execute(select(MuscleGroup))).scalars().all()
        by_slug = {g.slug: g.id for g in groups}

    # 1. Прив'язка до L1 (shoulders) -> 400
    r_l1 = await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={
            "name": "Bad L1 Exercise",
            "muscles": [{"muscle_group_id": by_slug["shoulders"], "role": "primary"}],
        },
    )
    assert r_l1.status_code == 400

    # 2. Прив'язка до L2 (deltoids) -> 400
    r_l2 = await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={
            "name": "Bad L2 Exercise",
            "muscles": [{"muscle_group_id": by_slug["deltoids"], "role": "primary"}],
        },
    )
    assert r_l2.status_code == 400

    # 3. Некоректний activation_weight або tracking_type -> 422
    r_bad_w = await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={
            "name": "Bad Weight",
            "muscles": [{"muscle_group_id": by_slug["front_deltoid"], "role": "primary", "activation_weight": 0.01}],
        },
    )
    assert r_bad_w.status_code == 422

    r_bad_tt = await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={"name": "Bad Type", "tracking_type": "distance"},
    )
    assert r_bad_tt.status_code == 422

    # 4. Валідне створення з details, tracking_type та листками (з дефолтом ваги за роллю)
    r_ok = await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={
            "name": "Side Plank",
            "description": "Isometric lateral hold",
            "details": "Keep hips elevated and body aligned",
            "tracking_type": "duration",
            "muscles": [
                {"muscle_group_id": by_slug["obliques"], "role": "primary"},
                {"muscle_group_id": by_slug["side_deltoid"], "role": "secondary"},
                {"muscle_group_id": by_slug["rotator_cuff"], "role": "stabilizer"},
            ],
        },
    )
    assert r_ok.status_code == 201
    ex = r_ok.json()
    assert ex["details"] == "Keep hips elevated and body aligned"
    assert ex["tracking_type"] == "duration"
    w_by_slug = {m["muscle_group"]["slug"]: (m["role"], float(m["activation_weight"])) for m in ex["muscles"]}
    assert w_by_slug["obliques"] == ("primary", 1.0)
    assert w_by_slug["side_deltoid"] == ("secondary", 0.5)
    assert w_by_slug["rotator_cuff"] == ("stabilizer", 0.25)

    # 5. Фільтрація вправ за батьківською групою L1 (core) та L2 (deltoids) знаходить вправу
    r_filter_core = await client.get(
        f"/api/exercises/?muscle_group_id={by_slug['core']}",
        headers=athlete_headers,
    )
    assert r_filter_core.status_code == 200
    assert any(item["id"] == ex["id"] for item in r_filter_core.json())

    r_filter_delt = await client.get(
        f"/api/exercises/?muscle_group_id={by_slug['deltoids']}",
        headers=athlete_headers,
    )
    assert r_filter_delt.status_code == 200
    assert any(item["id"] == ex["id"] for item in r_filter_delt.json())


@pytest.mark.asyncio
async def test_stats_muscle_load_max_per_set_and_modes(api_env):
    from app.services.exercises import seed_muscle_groups
    from app.models import MuscleGroup, ExerciseMuscle

    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]

    async with session_factory() as db:
        await seed_muscle_groups(db)
        by_slug = {g.slug: g.id for g in (await db.execute(select(MuscleGroup))).scalars().all()}

        # Overhead Press: front_deltoid=1.0, side_deltoid=1.0, rotator_cuff=0.25 ->
        # MAX на підхід для "shoulders" має бути 1.0 (НЕ 2.25!)
        ohp = Exercise(owner_id=athlete_id, name="Overhead Press", is_system=False)
        # Bench Press: mid_lower_chest=1.0, front_deltoid=0.5 (secondary)
        bench = Exercise(owner_id=athlete_id, name="Bench Press", is_system=False)
        db.add_all([ohp, bench])
        await db.flush()

        db.add_all([
            ExerciseMuscle(exercise_id=ohp.id, muscle_group_id=by_slug["front_deltoid"], role="primary", activation_weight=Decimal("1.00")),
            ExerciseMuscle(exercise_id=ohp.id, muscle_group_id=by_slug["side_deltoid"], role="primary", activation_weight=Decimal("1.00")),
            ExerciseMuscle(exercise_id=ohp.id, muscle_group_id=by_slug["rotator_cuff"], role="stabilizer", activation_weight=Decimal("0.25")),
            ExerciseMuscle(exercise_id=bench.id, muscle_group_id=by_slug["mid_lower_chest"], role="primary", activation_weight=Decimal("1.00")),
            ExerciseMuscle(exercise_id=bench.id, muscle_group_id=by_slug["front_deltoid"], role="secondary", activation_weight=Decimal("0.50")),
        ])

        sess = TrainingSession(owner_id=athlete_id, title="Push", planned_date=date.today(), status="DONE")
        db.add(sess)
        await db.flush()

        se_ohp = SessionExercise(session_id=sess.id, exercise_id=ohp.id, position=1)
        se_bench = SessionExercise(session_id=sess.id, exercise_id=bench.id, position=2)
        db.add_all([se_ohp, se_bench])
        await db.flush()

        db.add_all([
            # 2 робочі підходи OHP + 1 розминочний (ігнорується)
            SessionExerciseSet(session_exercise_id=se_ohp.id, position=1, actual_reps=8, actual_weight=Decimal("50"), completed=True, is_warmup=False),
            SessionExerciseSet(session_exercise_id=se_ohp.id, position=2, actual_reps=8, actual_weight=Decimal("50"), completed=True, is_warmup=False),
            SessionExerciseSet(session_exercise_id=se_ohp.id, position=3, actual_reps=10, actual_weight=Decimal("20"), completed=True, is_warmup=True),
            # 1 робочий підхід Bench
            SessionExerciseSet(session_exercise_id=se_bench.id, position=1, actual_reps=10, actual_weight=Decimal("80"), completed=True, is_warmup=False),
        ])
        await db.commit()

    # Режим weighted: shoulders = 2*1.0 (OHP) + 1*0.5 (Bench secondary) = 2.5
    r_weighted = await client.get("/api/stats/muscle-load?days=7&mode=weighted", headers=athlete_headers)
    assert r_weighted.status_code == 200
    data_w = r_weighted.json()
    groups_w = {g["slug"]: g for g in data_w["groups"]}
    assert data_w["total_working_sets"] == 3
    assert groups_w["shoulders"]["total"] == 2.5
    assert groups_w["shoulders"]["primary"] == 2.0
    assert groups_w["shoulders"]["secondary"] == 0.5
    assert groups_w["shoulders"]["stabilizer"] == 0.0
    assert groups_w["chest"]["total"] == 1.0
    assert data_w["max_l1_load"] == 2.5

    # Режим primary_only: shoulders = 2.0 (Bench secondary = 0.0)
    r_primary = await client.get("/api/stats/muscle-load?days=7&mode=primary_only", headers=athlete_headers)
    assert r_primary.status_code == 200
    groups_p = {g["slug"]: g for g in r_primary.json()["groups"]}
    assert groups_p["shoulders"]["total"] == 2.0
    assert groups_p["shoulders"]["primary"] == 2.0
    assert groups_p["shoulders"]["secondary"] == 0.0
    assert groups_p["chest"]["total"] == 1.0


@pytest.mark.asyncio
async def test_exercise_history_and_cutoff(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]
    cutoff = date.today() - timedelta(days=2)

    async with session_factory() as db:
        db.add(
            TrainerRelationship(
                trainer_id=trainer_id,
                student_id=athlete_id,
                status="ACTIVE",
                can_view_history_after=cutoff,
            )
        )
        ex_reps = Exercise(owner_id=athlete_id, name="Squat", tracking_type="reps", is_system=False)
        ex_dur = Exercise(owner_id=athlete_id, name="Plank", tracking_type="duration", is_system=False)
        db.add_all([ex_reps, ex_dur])
        await db.flush()

        s_old = TrainingSession(owner_id=athlete_id, title="Old", planned_date=cutoff - timedelta(days=5), status="DONE")
        s_new = TrainingSession(owner_id=athlete_id, title="New", planned_date=date.today(), status="DONE")
        db.add_all([s_old, s_new])
        await db.flush()

        se_old = SessionExercise(session_id=s_old.id, exercise_id=ex_reps.id, position=1)
        se_new = SessionExercise(session_id=s_new.id, exercise_id=ex_reps.id, position=1)
        se_dur = SessionExercise(session_id=s_new.id, exercise_id=ex_dur.id, position=2)
        db.add_all([se_old, se_new, se_dur])
        await db.flush()

        db.add_all([
            SessionExerciseSet(session_exercise_id=se_old.id, position=1, actual_reps=5, actual_weight=Decimal("120"), completed=True, is_warmup=False),
            SessionExerciseSet(session_exercise_id=se_new.id, position=1, actual_reps=10, actual_weight=Decimal("60"), completed=True, is_warmup=True),
            SessionExerciseSet(session_exercise_id=se_new.id, position=2, actual_reps=10, actual_weight=Decimal("90"), actual_rpe=Decimal("8.5"), completed=True, is_warmup=False),
            SessionExerciseSet(session_exercise_id=se_dur.id, position=1, actual_duration_sec=60, completed=True, is_warmup=False),
            SessionExerciseSet(session_exercise_id=se_dur.id, position=2, actual_duration_sec=45, completed=True, is_warmup=False),
        ])
        await db.commit()
        ex_reps_id = ex_reps.id
        ex_dur_id = ex_dur.id

    # Атлет бачить обидві сесії, max_weight=120, Epley 1RM(120,5)=140.0
    r_me = await client.get(f"/api/stats/exercise-history/{ex_reps_id}", headers=athlete_headers)
    assert r_me.status_code == 200
    d_me = r_me.json()
    assert d_me["tracking_type"] == "reps"
    assert d_me["summary"]["total_sessions"] == 2
    assert d_me["summary"]["max_weight"] == 120.0
    assert d_me["summary"]["estimated_1rm"] == 140.0
    assert len(d_me["history"]) == 2
    # Остання сесія йде першою і містить розминочний підхід
    assert d_me["history"][0]["session_title"] == "New"
    assert len(d_me["history"][0]["sets"]) == 2

    # Тренер бачить лише сесію >= cutoff (max_weight=90, Epley 1RM(90,10)=120.0)
    r_tr = await client.get(
        f"/api/stats/exercise-history/{ex_reps_id}?student_id={athlete_id}",
        headers=trainer_headers,
    )
    assert r_tr.status_code == 200
    d_tr = r_tr.json()
    assert d_tr["summary"]["total_sessions"] == 1
    assert d_tr["summary"]["max_weight"] == 90.0
    assert d_tr["summary"]["estimated_1rm"] == 120.0
    assert len(d_tr["history"]) == 1

    # Duration вправа: max_duration_sec=60, total_duration_sec=105
    r_dur = await client.get(f"/api/stats/exercise-history/{ex_dur_id}", headers=athlete_headers)
    assert r_dur.status_code == 200
    d_dur = r_dur.json()
    assert d_dur["tracking_type"] == "duration"
    assert d_dur["summary"]["max_duration_sec"] == 60
    assert d_dur["summary"]["total_duration_sec"] == 105


@pytest.mark.asyncio
async def test_v13_variant_4b_extra_sets_and_plan_vs_actual_permissions(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        ex = Exercise(owner_id=trainer_id, name="Bench Press", is_system=False)
        db.add(ex)
        await db.commit()
        ex_id = ex.id

    # Тренер створює призначену сесію (навіть із is_editable_by_student=True план все одно тренера!)
    r_create = await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={
            "title": "Chest Coach Plan",
            "planned_date": date.today().isoformat(),
            "assign_to_student_id": athlete_id,
            "is_editable_by_student": True,
            "notify_student": False,
        },
    )
    assert r_create.status_code == 201
    sess_id = r_create.json()["id"]

    r_add_ex = await client.post(
        f"/api/sessions/{sess_id}/exercises",
        headers=trainer_headers,
        json={"exercise_id": ex_id, "with_initial_set": False},
    )
    assert r_add_ex.status_code == 201
    se_id = r_add_ex.json()["exercises"][0]["id"]

    r_planned_set = await client.post(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets",
        headers=trainer_headers,
        json={"planned_reps": 8, "planned_weight": 80, "planned_rpe": 8.0},
    )
    assert r_planned_set.status_code == 201
    planned_set_id = r_planned_set.json()["id"]

    # Учень НЕ може додавати додатковий підхід, поки сесія PLANNED -> 403
    r_add_planned = await client.post(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"actual_reps": 10, "actual_weight": 80},
    )
    assert r_add_planned.status_code == 403

    # Запускаємо сесію
    await client.patch(f"/api/sessions/{sess_id}/start", headers=athlete_headers)

    # Учень НЕ може видалити запланований тренером підхід -> 403
    r_del_planned = await client.delete(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets/{planned_set_id}",
        headers=athlete_headers,
    )
    assert r_del_planned.status_code == 403

    # Учень НЕ може змінити планову вагу/повтори
    r_patch = await client.patch(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets/{planned_set_id}",
        headers=athlete_headers,
        json={"planned_weight": 100, "actual_weight": 82.5, "actual_reps": 8, "actual_rpe": 9.5, "completed": True},
    )
    assert r_patch.status_code == 200
    assert float(r_patch.json()["planned_weight"]) == 80.0
    assert float(r_patch.json()["actual_weight"]) == 82.5

    # Учень МОЖЕ додати додатковий фактичний підхід (is_extra=True, planned_*=None)
    r_extra = await client.post(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"planned_weight": 99, "actual_reps": 6, "actual_weight": 80, "completed": True},
    )
    assert r_extra.status_code == 201
    extra_data = r_extra.json()
    assert extra_data["is_extra"] is True
    assert extra_data["planned_weight"] is None
    assert extra_data["actual_reps"] == 6

    # Учень МОЖЕ видалити СВІЙ додатковий підхід
    r_del_extra = await client.delete(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets/{extra_data['id']}",
        headers=athlete_headers,
    )
    assert r_del_extra.status_code == 204


@pytest.mark.asyncio
async def test_v13_done_date_move_guard_and_duplicate(api_env):
    client, session_factory = api_env
    athlete_headers = {"Authorization": "Bearer dev:athlete"}
    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]

    async with session_factory() as db:
        ex = Exercise(owner_id=athlete_id, name="Squat", is_system=False)
        db.add(ex)
        await db.commit()
        ex_id = ex.id

    yesterday = (date.today() - timedelta(days=1)).isoformat()
    tomorrow = (date.today() + timedelta(days=1)).isoformat()

    r_create = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={"title": "Leg Day", "planned_date": yesterday, "notify_student": False},
    )
    sess_id = r_create.json()["id"]
    assert r_create.json()["status"] == "DONE"

    # Не можна перенести DONE-сесію на майбутню дату -> 400
    r_move_future = await client.patch(
        f"/api/sessions/{sess_id}",
        headers=athlete_headers,
        json={"planned_date": tomorrow},
    )
    assert r_move_future.status_code == 400

    # Додамо вправу й підхід з планом 8-12 x 100 @8 та фактом 10 x 105 @9
    r_ex = await client.post(
        f"/api/sessions/{sess_id}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_id, "with_initial_set": False},
    )
    se_id = r_ex.json()["exercises"][0]["id"]
    r_set = await client.post(
        f"/api/sessions/{sess_id}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 8, "planned_reps_max": 12, "planned_weight": 100, "planned_rpe": 8.0, "actual_reps": 10, "actual_weight": 105, "actual_rpe": 9.0, "completed": True},
    )
    assert r_set.status_code == 201

    # Дублюємо за планом
    r_dup_plan = await client.post(
        f"/api/sessions/{sess_id}/duplicate",
        headers=athlete_headers,
        json={"planned_date": tomorrow, "source_mode": "plan"},
    )
    assert r_dup_plan.status_code == 201
    dup_p = r_dup_plan.json()
    assert dup_p["status"] == "PLANNED"
    assert dup_p["exercises"][0]["sets"][0]["planned_reps_max"] == 12
    assert float(dup_p["exercises"][0]["sets"][0]["planned_weight"]) == 100.0
    assert dup_p["exercises"][0]["sets"][0]["completed"] is False

    # Дублюємо за фактом
    r_dup_actual = await client.post(
        f"/api/sessions/{sess_id}/duplicate",
        headers=athlete_headers,
        json={"planned_date": tomorrow, "source_mode": "actual"},
    )
    assert r_dup_actual.status_code == 201
    dup_a = r_dup_actual.json()
    assert dup_a["status"] == "PLANNED"
    assert dup_a["exercises"][0]["sets"][0]["planned_reps"] == 10
    assert dup_a["exercises"][0]["sets"][0]["planned_reps_max"] is None
    assert float(dup_a["exercises"][0]["sets"][0]["planned_weight"]) == 105.0
    assert float(dup_a["exercises"][0]["sets"][0]["planned_rpe"]) == 9.0


@pytest.mark.asyncio
async def test_v13_program_assign_clone_and_next_day(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        ex = Exercise(owner_id=trainer_id, name="Pull Up", is_system=False)
        db.add(ex)
        await db.commit()
        ex_id = ex.id

    # Тренер створює загальний шаблон програми з 2 днями
    r_prog = await client.post("/api/programs/", headers=trainer_headers, json={"title": "Upper/Lower"})
    assert r_prog.status_code == 201
    prog_id = r_prog.json()["id"]

    d1 = (await client.post(f"/api/programs/{prog_id}/days", headers=trainer_headers, json={"title": "Upper"})).json()
    d2 = (await client.post(f"/api/programs/{prog_id}/days", headers=trainer_headers, json={"title": "Lower"})).json()
    we = (await client.post(f"/api/workout-days/{d1['id']}/exercises", headers=trainer_headers, json={"exercise_id": ex_id})).json()
    await client.post(f"/api/workout-days/exercises/{we['id']}/sets", headers=trainer_headers, json={"target_reps": 8, "target_reps_max": 12, "target_rpe": 8.0})

    # Клонує програму для учня
    r_clone = await client.post(
        f"/api/programs/{prog_id}/clone",
        headers=trainer_headers,
        json={"title": "Alex Upper/Lower", "assigned_student_id": athlete_id},
    )
    assert r_clone.status_code == 201
    cloned = r_clone.json()
    assert cloned["assigned_student_id"] == athlete_id
    assert cloned["assigned_student_name"] is not None

    cloned_days = (await client.get(f"/api/programs/{cloned['id']}/days", headers=trainer_headers)).json()
    assert len(cloned_days) == 2
    assert cloned_days[0]["exercises"][0]["sets"][0]["target_reps_max"] == 12

    # Поки сесій немає -> наступний день = день 1
    r_next1 = await client.get(f"/api/coaching/students/{athlete_id}/next-program-day", headers=trainer_headers)
    assert r_next1.status_code == 200
    assert r_next1.json()["next_day_id"] == cloned_days[0]["id"]

    # Створюємо сесію з дня 1 -> наступний день має стати день 2
    await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={
            "title": "Upper",
            "planned_date": date.today().isoformat(),
            "assign_to_student_id": athlete_id,
            "from_workout_day_id": cloned_days[0]["id"],
            "notify_student": False,
        },
    )
    r_next2 = await client.get(f"/api/coaching/students/{athlete_id}/next-program-day", headers=trainer_headers)
    assert r_next2.json()["next_day_id"] == cloned_days[1]["id"]
    assert r_next2.json()["last_day_id"] == cloned_days[0]["id"]


@pytest.mark.asyncio
async def test_v13_coaching_live_unreviewed_feedback_and_private_note(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        ex = Exercise(owner_id=trainer_id, name="Row", is_system=False)
        db.add(ex)
        await db.commit()
        ex_id = ex.id

    # Приватна нотатка тренера: видно тренеру, НЕ видно учню
    r_note = await client.patch(
        f"/api/coaching/students/{athlete_id}/note",
        headers=trainer_headers,
        json={"note": "Берегти праве плече"},
    )
    assert r_note.status_code == 200

    students = (await client.get("/api/coaching/students", headers=trainer_headers)).json()
    assert students[0]["trainer_note"] == "Берегти праве плече"

    my_trainers = (await client.get("/api/coaching/trainers", headers=athlete_headers)).json()
    assert my_trainers[0]["trainer_note"] is None

    # Створюємо та запускаємо сесію -> з'являється у live-sessions
    s = (await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={"title": "Back Live", "planned_date": date.today().isoformat(), "assign_to_student_id": athlete_id, "notify_student": False},
    )).json()
    se_id = (await client.post(
        f"/api/sessions/{s['id']}/exercises",
        headers=trainer_headers,
        json={"exercise_id": ex_id},
    )).json()["exercises"][0]["id"]
    st_id = (await client.post(
        f"/api/sessions/{s['id']}/exercises/{se_id}/sets",
        headers=trainer_headers,
        json={"planned_reps": 10, "planned_weight": 60, "planned_rpe": 7.5},
    )).json()["id"]

    await client.patch(f"/api/sessions/{s['id']}/start", headers=athlete_headers)
    live = (await client.get("/api/coaching/live-sessions", headers=trainer_headers)).json()
    assert len(live) == 1
    assert live[0]["session_id"] == s["id"]
    assert live[0]["current_exercise_name"] == "Row"

    # Учень виконує підхід з вищим RPE і завершує з фідбеком
    await client.patch(
        f"/api/sessions/{s['id']}/exercises/{se_id}/sets/{st_id}",
        headers=athlete_headers,
        json={"actual_reps": 10, "actual_weight": 60, "actual_rpe": 9.0, "completed": True},
    )
    r_fin = await client.patch(
        f"/api/sessions/{s['id']}/finish",
        headers=athlete_headers,
        json={"feedback_rating": 3, "feedback_comment": "Було важкувато"},
    )
    assert r_fin.status_code == 200
    assert r_fin.json()["student_feedback_rating"] == 3
    assert r_fin.json()["reviewed_at"] is None

    # Тренер бачить сесію в unreviewed-sessions з avg_rpe_delta=+1.5
    unrev = (await client.get("/api/coaching/unreviewed-sessions", headers=trainer_headers)).json()
    assert len(unrev) == 1
    assert unrev[0]["avg_rpe_delta"] == 1.5
    assert unrev[0]["feedback_rating"] == 3
    assert unrev[0]["feedback_comment"] == "Було важкувато"

    # Позначає переглянутим -> зникає зі списку
    r_rev = await client.post(f"/api/sessions/{s['id']}/review", headers=trainer_headers)
    assert r_rev.status_code == 200
    assert r_rev.json()["reviewed_at"] is not None

    unrev_after = (await client.get("/api/coaching/unreviewed-sessions", headers=trainer_headers)).json()
    assert len(unrev_after) == 0


@pytest.mark.asyncio
async def test_session_summaries_night_window_duration_and_program_days_count(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    # Сідуємо м'язи
    await client.post("/api/exercises/muscle-groups/seed", headers=athlete_headers)
    mgs = (await client.get("/api/exercises/muscle-groups", headers=athlete_headers)).json()
    # Шукаємо листки (немає у parent_group_id)
    parent_ids = {g["parent_group_id"] for g in mgs if g["parent_group_id"] is not None}
    leaves = [g for g in mgs if g["id"] not in parent_ids]
    assert len(leaves) > 0
    leaf = leaves[0]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        await db.commit()

    ex = (await client.post(
        "/api/exercises/",
        headers=athlete_headers,
        json={
            "name": "Hero Bench Press",
            "muscles": [{"muscle_group_id": leaf["id"], "role": "primary", "activation_weight": 1.0}],
        },
    )).json()

    fixed_today = date(2026, 12, 28)
    fixed_yesterday = date(2026, 12, 27)
    fixed_old = date(2026, 12, 20)
    fixed_future = date(2026, 12, 30)

    # 1. Сесія на минулу дату -> DONE без фейкових started_at / finished_at
    r_past = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={
            "title": "Old Workout",
            "planned_date": fixed_old.isoformat(),
            "client_today": fixed_today.isoformat(),
            "notify_student": False,
        },
    )
    assert r_past.status_code == 201
    past_s = r_past.json()
    assert past_s["status"] == "DONE"
    assert past_s["started_at"] is None
    assert past_s["finished_at"] is None

    # 2. Встановлення та очищення duration_minutes через PATCH
    r_set_dur = await client.patch(
        f"/api/sessions/{past_s['id']}",
        headers=athlete_headers,
        json={"duration_minutes": 45, "client_today": fixed_today.isoformat()},
    )
    assert r_set_dur.status_code == 200
    assert r_set_dur.json()["started_at"] is not None
    assert r_set_dur.json()["finished_at"] is not None

    r_clear_dur = await client.patch(
        f"/api/sessions/{past_s['id']}",
        headers=athlete_headers,
        json={"duration_minutes": None, "client_today": fixed_today.isoformat()},
    )
    assert r_clear_dur.status_code == 200
    assert r_clear_dur.json()["started_at"] is None

    # client_today блокує перенесення DONE у майбутнє
    r_bad_move = await client.patch(
        f"/api/sessions/{past_s['id']}",
        headers=athlete_headers,
        json={"planned_date": fixed_future.isoformat(), "client_today": fixed_today.isoformat()},
    )
    assert r_bad_move.status_code == 400

    # 3. Нічне вікно: вчорашня дата залишається PLANNED
    r_night = await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={
            "title": "Late Night Session",
            "planned_date": fixed_yesterday.isoformat(),
            "client_today": fixed_today.isoformat(),
            "is_night_window": True,
            "notify_student": False,
        },
    )
    assert r_night.status_code == 201
    night_s = r_night.json()
    assert night_s["status"] == "PLANNED"
    assert night_s["planned_date"] == fixed_yesterday.isoformat()

    # Додаємо вправу та 2 робочі + 1 розминочний підхід
    se_id = (await client.post(
        f"/api/sessions/{night_s['id']}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex["id"], "with_initial_set": False},
    )).json()["exercises"][0]["id"]
    await client.post(
        f"/api/sessions/{night_s['id']}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 10, "is_warmup": True},
    )
    await client.post(
        f"/api/sessions/{night_s['id']}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 8, "planned_weight": 80, "is_warmup": False},
    )
    await client.post(
        f"/api/sessions/{night_s['id']}/exercises/{se_id}/sets",
        headers=athlete_headers,
        json={"planned_reps": 8, "planned_weight": 80, "is_warmup": False},
    )

    # Перевіряємо зведення у GET /api/sessions/ та /api/coaching/students/{id}/sessions
    r_list = await client.get(
        f"/api/sessions/?date_from={fixed_yesterday.isoformat()}&date_to={fixed_yesterday.isoformat()}",
        headers=athlete_headers,
    )
    assert r_list.status_code == 200
    items = r_list.json()
    assert len(items) == 1
    item = items[0]
    assert item["exercise_count"] == 1
    assert item["working_sets_count"] == 2
    assert item["total_sets_count"] == 3
    assert item["exercise_names"] == ["Hero Bench Press"]
    assert len(item["top_muscles"]) == 1
    assert item["muscle_highlights"].get(leaf["slug"]) == 1.0

    r_student_list = await client.get(
        f"/api/coaching/students/{athlete_id}/sessions?date_from={fixed_yesterday.isoformat()}&date_to={fixed_yesterday.isoformat()}",
        headers=trainer_headers,
    )
    assert r_student_list.status_code == 200
    assert r_student_list.json()[0]["exercise_count"] == 1

    # finish з опціональним duration_minutes
    r_fin = await client.patch(
        f"/api/sessions/{night_s['id']}/finish",
        headers=athlete_headers,
        json={"duration_minutes": 55},
    )
    assert r_fin.status_code == 200
    assert r_fin.json()["started_at"] is not None
    assert r_fin.json()["finished_at"] is not None

    # 4. days_count у GET /api/programs/
    prog = (await client.post("/api/programs/", headers=athlete_headers, json={"title": "Test Split"})).json()
    await client.post(f"/api/programs/{prog['id']}/days", headers=athlete_headers, json={"title": "Day A"})
    await client.post(f"/api/programs/{prog['id']}/days", headers=athlete_headers, json={"title": "Day B"})
    progs = (await client.get("/api/programs/", headers=athlete_headers)).json()
    found_prog = next(p for p in progs if p["id"] == prog["id"])
    assert found_prog["days_count"] == 2


@pytest.mark.asyncio
async def test_active_session_swap_exercise_and_athlete_next_program_day(api_env):
    client, session_factory = api_env
    trainer_headers = {"Authorization": "Bearer dev:trainer"}
    athlete_headers = {"Authorization": "Bearer dev:athlete"}

    athlete_id = (await client.get("/api/users/me", headers=athlete_headers)).json()["id"]
    trainer_id = (await client.get("/api/users/me", headers=trainer_headers)).json()["id"]

    await client.post("/api/exercises/muscle-groups/seed", headers=athlete_headers)
    mgs = (await client.get("/api/exercises/muscle-groups", headers=athlete_headers)).json()
    parent_ids = {g["parent_group_id"] for g in mgs if g["parent_group_id"] is not None}
    leaves = [g for g in mgs if g["id"] not in parent_ids]
    leaf = leaves[0]

    async with session_factory() as db:
        db.add(TrainerRelationship(trainer_id=trainer_id, student_id=athlete_id, status="ACTIVE"))
        await db.commit()

    ex_a = (await client.post(
        "/api/exercises/",
        headers=trainer_headers,
        json={"name": "Barbell Bench", "muscles": [{"muscle_group_id": leaf["id"], "role": "primary", "activation_weight": 1.0}]},
    )).json()
    ex_b = (await client.post(
        "/api/exercises/",
        headers=trainer_headers,
        json={"name": "Dumbbell Bench", "muscles": [{"muscle_group_id": leaf["id"], "role": "primary", "activation_weight": 1.0}]},
    )).json()

    # 1. Активна сесія спочатку None
    r_none = await client.get("/api/sessions/active", headers=athlete_headers)
    assert r_none.status_code == 200
    assert r_none.json() is None

    # 2. Історія учня та окрема історія тренера на ту саму вправу ex_b (мають підтягуватись саме дані учня!)
    s_athlete_hist = (await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={"title": "Athlete Hist", "planned_date": (date.today() - timedelta(days=5)).isoformat(), "notify_student": False},
    )).json()
    se_ah = (await client.post(
        f"/api/sessions/{s_athlete_hist['id']}/exercises",
        headers=athlete_headers,
        json={"exercise_id": ex_b["id"], "with_initial_set": False},
    )).json()["exercises"][0]["id"]
    await client.post(
        f"/api/sessions/{s_athlete_hist['id']}/exercises/{se_ah}/sets",
        headers=athlete_headers,
        json={"actual_reps": 10, "actual_weight": 32.0, "completed": True},
    )

    s_trainer_hist = (await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={"title": "Trainer Hist", "planned_date": (date.today() - timedelta(days=2)).isoformat(), "notify_student": False},
    )).json()
    se_th = (await client.post(
        f"/api/sessions/{s_trainer_hist['id']}/exercises",
        headers=trainer_headers,
        json={"exercise_id": ex_b["id"], "with_initial_set": False},
    )).json()["exercises"][0]["id"]
    await client.post(
        f"/api/sessions/{s_trainer_hist['id']}/exercises/{se_th}/sets",
        headers=trainer_headers,
        json={"actual_reps": 8, "actual_weight": 99.0, "completed": True},
    )

    # 3. Тренер створює сесію для учня з ex_a та 2 підходами, запускає, перевіряємо GET /active
    s_coach = (await client.post(
        "/api/sessions/",
        headers=trainer_headers,
        json={"title": "Chest Live", "planned_date": date.today().isoformat(), "assign_to_student_id": athlete_id, "notify_student": False},
    )).json()
    se_id = (await client.post(
        f"/api/sessions/{s_coach['id']}/exercises",
        headers=trainer_headers,
        json={"exercise_id": ex_a["id"], "with_initial_set": False},
    )).json()["exercises"][0]["id"]
    await client.post(
        f"/api/sessions/{s_coach['id']}/exercises/{se_id}/sets",
        headers=trainer_headers,
        json={"planned_reps": 8, "planned_weight": 60},
    )
    await client.post(
        f"/api/sessions/{s_coach['id']}/exercises/{se_id}/sets",
        headers=trainer_headers,
        json={"planned_reps": 8, "planned_weight": 60},
    )
    await client.patch(f"/api/sessions/{s_coach['id']}/start", headers=athlete_headers)

    r_act = await client.get("/api/sessions/active", headers=athlete_headers)
    assert r_act.status_code == 200
    act = r_act.json()
    assert act["id"] == s_coach["id"]
    assert act["total_sets_count"] == 2

    # 4. Заміна вправи ex_a -> ex_b зі збереженням 2 підходів та last_sets учня (32 кг, НЕ 99 кг тренера!)
    r_swap = await client.patch(
        f"/api/sessions/{s_coach['id']}/exercises/{se_id}",
        headers=trainer_headers,
        json={"exercise_id": ex_b["id"]},
    )
    assert r_swap.status_code == 200
    swapped = r_swap.json()
    assert swapped["exercise_id"] == ex_b["id"]
    assert swapped["exercise"]["name"] == "Dumbbell Bench"
    assert len(swapped["sets"]) == 2
    assert len(swapped["last_sets"]) == 1
    assert swapped["last_sets"][0]["weight"] == 32.0

    # 5. GET /api/programs/next-day та зведення програми для атлета
    prog = (await client.post("/api/programs/", headers=athlete_headers, json={"title": "My PPL"})).json()
    d1 = (await client.post(f"/api/programs/{prog['id']}/days", headers=athlete_headers, json={"title": "Push"})).json()
    d2 = (await client.post(f"/api/programs/{prog['id']}/days", headers=athlete_headers, json={"title": "Pull"})).json()
    we = (await client.post(f"/api/workout-days/{d1['id']}/exercises", headers=athlete_headers, json={"exercise_id": ex_b["id"]})).json()
    await client.post(f"/api/workout-days/exercises/{we['id']}/sets", headers=athlete_headers, json={"target_reps": 10})

    progs = (await client.get("/api/programs/", headers=athlete_headers)).json()
    my_p = next(p for p in progs if p["id"] == prog["id"])
    assert my_p["day_titles"] == ["Push", "Pull"]
    assert my_p["exercise_count"] == 1
    assert my_p["working_sets_count"] == 1
    assert len(my_p["top_muscles"]) == 1
    assert my_p["muscle_highlights"].get(leaf["slug"]) == 1.0

    n1 = (await client.get("/api/programs/next-day", headers=athlete_headers)).json()
    assert n1["next_day_id"] == d1["id"]

    await client.post(
        "/api/sessions/",
        headers=athlete_headers,
        json={"title": "Push", "planned_date": date.today().isoformat(), "from_workout_day_id": d1["id"], "notify_student": False},
    )
    n2 = (await client.get("/api/programs/next-day", headers=athlete_headers)).json()
    assert n2["next_day_id"] == d2["id"]



