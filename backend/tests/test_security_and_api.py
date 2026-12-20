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



