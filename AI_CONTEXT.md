# AI_CONTEXT.md — Інструкція та контекст для AI-асистента (GymBot v1.0)

> Цей файл призначений для швидкого введення в контекст нового чату Antigravity, підключеного до папки `C:\Projects\Project1\gym_bot-app`.
> Проєкт було очищено та перенесено з OneDrive, щоб усунути проблеми з файловими заглушками та Docker BuildKit.

---

## 1. Коротко про проєкт

**GymBot** — Telegram Mini App (TMA) + Telegram-бот для планування, покрокового виконання та аналізу тренувань, з підтримкою сценарію **Тренер ↔ Учень** (інвайти через бота, призначення тренувань, блокування редагування плану учнем, live-синхронізація активних сесій).

**Поточний стан:** Завершено масштабний рефакторинг до чистої архітектури **v1.0** (усі файли готові до коміту в Git). Усі сервіси запускаються через Docker Compose, міграції керуються через Alembic, тести проходять (`7 passed`).

**Спілкування:** Відповідай користувачу українською мовою.

---

## 2. Технологічний стек та сервіси (`docker-compose.yml`)

| Сервіс | Стек | Роль |
| :--- | :--- | :--- |
| `db` | `postgres:16-alpine` (`:5432`) | Основна БД, healthcheck через env-змінні `POSTGRES_USER` / `POSTGRES_DB`. |
| `redis` | `redis:7-alpine` (`:6379`) | Кешування груп м'язів (`muscle_groups:all`) та Pub/Sub шина для live-синхронізації сесій. |
| `backend` | Python 3.12, FastAPI `0.115.5`, SQLAlchemy `2.0.36` (async + `asyncpg`), Alembic `1.14.0`, Pydantic `2.10.3`, `redis[hiredis]`, `httpx` | REST API + WebSocket + статика `/media`. При старті автоматично виконує `alembic upgrade head`. |
| `frontend` | React `18.3.1`, TypeScript `5.6.2`, Vite `5.4.10`, TailwindCSS `4.3.1`, `@tanstack/react-query`, `vaul` | Telegram Mini App UI (`max-w-md`, темна тема `slate-950`, swipeable bottom sheets). |
| `gateway` | `nginx:alpine` (`:8080 → :80`) | Єдина точка входу: `/api/ws` (WebSocket), `/api`, `/media` → `backend:8000`; `/` (HMR) → `frontend:5173`. Ліміт `client_max_body_size 50M`. |
| `bot` | `aiogram 3.15.0`, `httpx` | Telegram-бот у режимі polling. **Не ходить у БД напряму** — викликає внутрішні HTTP-ендпоінти бекенду (`/api/internal/bot/*`) із заголовком `X-Internal-Secret`. |

---

## 3. Актуальна схема БД (19 таблиць, джерело істини — `backend/app/models.py` + Alembic `0001_initial_schema.py`)

Ключові архітектурні рішення v1.0:
- **Без коефіцієнтів м'язів:** `exercise_muscles` — чистий M:N зі складеним PK `(exercise_id, muscle_group_id)`. Статистика рахує кількість виконаних нерозминочних підходів (`completed = true AND is_warmup = false`).
- **Ієрархічні групи м'язів:** `muscle_groups.parent_group_id` (self-FK). Автоматичний ідемпотентний seed при старті (`lifespan` у `main.py`): корені `груди`, `спина`, `плечі`, `руки`, `ноги`, `прес` + підгрупи.
- **Системні вправи замість публічних:** `is_public` і `visibility` видалено. У `exercises` є `is_system: bool` (`CheckConstraint`: системна → `owner_id IS NULL`, авторська → `owner_id IS NOT NULL`). Системні вправи не можна клонувати.
- **Захист історії тренувань (Soft Delete + RESTRICT):** у `exercises` додано `archived_at`. На `workout_exercises.exercise_id` і `session_exercises.exercise_id` стоїть `ON DELETE RESTRICT`. Якщо вправа використовувалась — робиться soft-delete; якщо ні — видаляється фізично разом із медіафайлами.
- **Фізичне дублювання медіа при збереженні чужої вправи:** `POST /api/exercises/{id}/save` (доступно лише для несистемних вправ із сесій учня або активного тренера) копіює файл через `shutil.copy2` під новим UUID.
- **Особисті нотатки до вправ:** таблиця `user_exercise_notes` (`UNIQUE(user_id, exercise_id)`) — одна закріплена особиста нотатка на вправу (працює навіть для системних і тренерських вправ), окремо від коментарів конкретної сесії (`session_exercises.note`).
- **Спрощення програм:** таблицю `program_days` та поле `workout_days.is_template` видалено. У `workout_days` додано `program_id` (`ON DELETE CASCADE`) і `position`:
  - `program_id IS NULL` → самостійний шаблон у Галереї.
  - `program_id IS NOT NULL` → день усередині програми.
- **Тренерство та права:**
  - `trainer_relationships` має `UNIQUE(trainer_id, student_id)`, `CHECK(trainer_id <> student_id)` і `can_view_history_after` (фільтрує історію та статистику учня).
  - `coach_invites` — одноразові інвайт-коди `coach_<trainer_id>_<hex>`.
  - `training_sessions` має `source_workout_day_id`, `rest_duration_seconds`, `is_editable_by_student` і `CHECK(status IN ('PLANNED', 'IN_PROGRESS', 'DONE'))`.
- **Антропометрія:** `body_measurements` (`UNIQUE(user_id, measurement_date)`) — повністю підключена (API + UI у Профілі).

---

## 4. Структура бекенду (`backend/app/`)

- `config.py`, `database.py`, `auth.py` — налаштування `.env`, async SQLAlchemy, HMAC-SHA256 валідація Telegram `initData` (із перевіркою `auth_date`), `get_or_create_user_from_init_data` (спільна для HTTP і WS), `verify_internal_secret`.
- `services/`:
  - `storage.py` — абстракція `StorageService` + `LocalStorageService` (перевірка MIME, ліміт 50 MB, `copy_media` через `shutil.copy2`, `delete_media`). Готова до заміни на S3/R2.
  - `realtime.py` — `CacheService` (Redis-кеш з безпечним fallback) та `SessionBroadcaster` (Redis Pub/Sub `session:<id>` з fallback на `asyncio.Queue` для тестів).
  - `notifications.py` — fail-soft Telegram Bot API сповіщення (призначення і завершення сесій).
  - `exercises.py` — `seed_muscle_groups`, нотатки, `saved_source_ids`, `soft_or_hard_delete_exercise`, `save_foreign_exercise`.
  - `sessions.py` — `get_session_with_access`, `check_plan_edit_permission`, `get_last_sets_map` («Минулого разу: ...»), `save_session_as_template`.
- `api/`:
  - `exercises.py` (`/api/exercises`): CRUD, `/muscle-groups`, `/muscle-groups/seed`, `/{id}/save`, `/{id}/note`, `/{id}/media`.
  - `tags.py` (`/api/tags`): системні та користувацькі теги через `user_tags`.
  - `workout_days.py` (`/api/workout-days`): шаблони днів, вправи дня, підходи (з `target_duration_sec`).
  - `programs.py` (`/api/programs`): програми та дні програми (`workout_days.program_id`).
  - `sessions.py` (`/api/sessions`): CRUD, `start`/`finish`/`resume`, `complete-all-sets` (дозволено учню навіть при заблокованому плані), `save-as-template`, live-публікація подій.
  - `ws.py` (`/api/ws/sessions/{id}?init_data=...`): WebSocket live-синхронізація.
  - `stats.py` (`/api/stats`): `/muscle-load` (по `planned_date`, опція `group_by_parent=true` без подвійного підрахунку), `/overview`, `/exercise-progress/{exercise_id}`.
  - `measurements.py` (`/api/measurements`): CRUD / upsert замірів тіла.
  - `coaching.py` (`/api/coaching`): `become-trainer`, `invite-link`, `trainers`, `students`, `students/{id}/sessions` (з `can_view_history_after`).
  - `internal.py` (`/api/internal/bot/*`): `register-user`, `consume-invite`, `accept-coach` (захищено `X-Internal-Secret`).

---

## 5. Структура фронтенду (`frontend/src/`)

- `types.ts` — повні TypeScript-інтерфейси API.
- `api.ts` — типізований fetch-клієнт з `Authorization: Bearer <initData>`.
- `hooks/useTelegram.ts` — `haptic` (`HapticFeedback`) та стековий `useTelegramBackButton`.
- `hooks/useSessionRealtime.ts` — WebSocket-клієнт із перепідключенням та інвалідацією `TanStack Query` (`['session', id]`, `['sessions']`).
- `components/modals/BottomSheet.tsx` — базовий bottom sheet на `vaul` (спливає знизу, drag-handle, закривається свайпом вниз). `PopupModal.tsx` та `FullscreenModal.tsx` — обгортки над ним.
- Сторінки (`pages/`):
  - `GalleryPage.tsx` — Вправи (власні + системні), Тренування, Програми.
  - `TrainingPage.tsx` — календар тижня, місячний пікер, сесії дня (перевикористовується для учня через `studentId`).
  - `CoachingPage.tsx` — Мої тренери / Мої учні, інвайт-посилання, перегляд тренувань та статистики учня.
  - `StatisticsPage.tsx` — підходи по групах м'язів (7/14/30 днів + перемикач «По основних групах») + графік прогресу по вправі.
  - `ProfilePage.tsx` — профіль та заміри тіла (`body_measurements`).

---

## 6. Як запускати та тестувати

```powershell
# Збірка та запуск усіх 6 сервісів (стандартний Docker BuildKit)
docker-compose up -d --build

# Запуск тестів бекенду (7 асинхронних тестів на SQLite/aiosqlite + tmp storage)
docker-compose run --rm backend pytest -v

# Перевірка здоров'я API
curl http://localhost:8080/api/db-test

# Ngrok тунель для тестування в Telegram Mini App
ngrok http --domain=<твій_NGROK_DOMAIN> 8080

# Фронтенд збірка (локально)
cd frontend
npm run build
```

---

## 7. Напрямок подальшої розробки (Backlog / Next Steps)

1. **Закомітити поточний v1.0 стан** у Git (`git status` покаже всі зміни після рефакторингу).
2. **Наповнити базову бібліотеку системних вправ** (`is_system = true`, через адмін-скрипт або UI під `SYSTEM_ADMIN_TG_IDS`).
3. **Мобільне QA у Telegram:** протестувати реальний свайп `vaul` у Telegram WebView (iOS/Android), `HapticFeedback`, `BackButton`, live WebSocket між двома акаунтами (тренер + учень), відпрацювання `can_view_history_after` та сповіщень бота.
4. **Дрібні покращення коду:**
   - Замінити `datetime.utcnow()` на `datetime.now(timezone.utc)` (щоб прибрати deprecation warnings у pytest).
   - Додати `PYTHONUNBUFFERED=1` для `bot` у `docker-compose.yml`, щоб одразу бачити логи бота.
   - Налаштувати `asyncio_default_fixture_loop_scope = function` у `pytest.ini` / `pyproject.toml`.
   - При виході в продакшн: підключити S3 / Cloudflare R2 реалізацію `StorageService`, налаштувати HTTPS/домен та вимкнути `--reload` у `backend`.

---

## 8. Правила роботи для AI-асистента у цьому репозиторії

- Усі зміни схеми БД робити **виключно через Alembic-міграції** (`backend/alembic/versions/`), без `Base.metadata.create_all` чи сирих `ALTER TABLE` у `main.py`.
- **Не дублювати ORM-моделі в `bot/main.py`** — бот спілкується з бекендом тільки через `/api/internal/bot/*`.
- Зберігати строгу типізацію в `frontend/src/types.ts` та інвалідацію кешів `TanStack Query` після мутацій.
- Перевіряти зміни командами `docker-compose run --rm backend pytest -v` та `npm run build` (у `frontend/`).
- Покривати нову критичну бізнес-логіку тестами в `backend/tests/`.
