# AI_CONTEXT.md — Інструкція та контекст для AI-асистента (GymBot)

> Цей файл призначений для швидкого введення в контекст нового чату Antigravity, підключеного до папки `C:\Projects\Project1\gym_bot-app`.
> Усі зміни схеми БД, API, безпеки, UX та документації актуальні станом на міграцію Alembic **`0002_add_rpe_and_reps_max`**.

---

## 1. Коротко про проєкт

**GymBot** — Telegram Mini App (TMA) + Telegram-бот для планування, покрокового виконання та аналізу тренувань із підтримкою сценарію **Тренер ↔ Учень** (інвайти через бота, призначення тренувань, блокування редагування плану учнем, обмеження історії `can_view_history_after`, live-синхронізація активних сесій).

**Поточний стан:**
- Реалізовано повний UX-редізайн, виправлення безпеки (IDOR, HTML-escaping, WebSocket JSON auth handshake, інвайт згорає лише при прийнятті), **гнучкі колонки підходів** (`Повтори`, `Вага (кг)`, `Час (сек)`, `RPE`), **діапазони повторень (`8-12`)**, підказки-placeholders із минулого тренування + кнопка `↺ Підставити`.
- Docker Compose використовує стабільний `name: gymbot` (без хардкоду `container_name`).
- Alembic head: `0002_add_rpe_and_reps_max`.
- Тести бекенду: **16 passed** (`docker compose exec -T backend pytest -v`).
- Збірка фронтенду: **`npm --prefix frontend run build`** проходить без помилок.

**Спілкування:** Завжди відповідай користувачу українською мовою.

---

## 2. Технологічний стек та сервіси (`docker-compose.yml`)

| Сервіс | Стек | Роль |
| :--- | :--- | :--- |
| `db` | `postgres:16-alpine` (`:5432`) | Основна БД, healthcheck через env-змінні `POSTGRES_USER` / `POSTGRES_DB`. |
| `redis` | `redis:7-alpine` (`:6379`) | Кешування груп м'язів (`muscle_groups:all`) та Pub/Sub шина для live-синхронізації сесій. |
| `backend` | Python 3.12, FastAPI `0.115.5`, SQLAlchemy `2.0.36` (async + `asyncpg`), Alembic `1.14.0`, Pydantic `2.10.3`, `redis[hiredis]`, `httpx` | REST API + WebSocket + статика `/media`. При старті автоматично виконує `alembic upgrade head`. Підтримує `DEV_AUTH_BYPASS`, `PYTHONUNBUFFERED=1`. |
| `frontend` | React `18.3.1`, TypeScript `5.6.2`, Vite `5.4.10`, TailwindCSS `4.3.1`, `@tanstack/react-query`, `vaul` | Telegram Mini App UI (`max-w-md`, темна тема `slate-950`, справжній повноекранний `100dvh` режим для модалок і swipeable bottom sheets). Підтримує `VITE_DEV_AUTH`. |
| `gateway` | `nginx:alpine` (`:8080 → :80`) | Єдина точка входу: `/api/ws` (WebSocket), `/api`, `/media` → `backend:8000`; `/` (HMR) → `frontend:5173`. Ліміт `client_max_body_size 50M`. |
| `bot` | `aiogram 3.15.0`, `httpx` | Telegram-бот у режимі polling (`PYTHONUNBUFFERED=1`). **Не ходить у БД напряму** — викликає внутрішні HTTP-ендпоінти `/api/internal/bot/*` із заголовком `X-Internal-Secret`. |

---

## 3. Актуальна схема БД (19 таблиць)

Джерело істини: `backend/app/models.py` + Alembic-міграції:
- `0001_initial_schema` — базова схема v1.0 (19 таблиць).
- `0002_add_rpe_and_reps_max` — додано `target_reps_max`, `target_rpe` у `workout_set_templates` та `planned_reps_max`, `planned_rpe`, `actual_rpe` у `session_exercise_sets`.

### Mermaid ER-діаграма

```mermaid
erDiagram
    users {
        bigint id PK
        bigint tg_id UK
        string username
        string full_name
        boolean is_trainer
        datetime created_at
    }

    trainer_relationships {
        bigint id PK
        bigint trainer_id FK
        bigint student_id FK
        string status
        date can_view_history_after
        datetime created_at
    }

    coach_invites {
        bigint id PK
        bigint trainer_id FK
        string code UK
        datetime expires_at
        datetime created_at
    }

    tags {
        bigint id PK
        string name UK
        boolean is_system
    }

    user_tags {
        bigint user_id PK, FK
        bigint tag_id PK, FK
    }

    muscle_groups {
        bigint id PK
        bigint parent_group_id FK
        string name UK
    }

    exercises {
        bigint id PK
        bigint owner_id FK
        bigint source_exercise_id FK
        string name
        text description
        boolean is_system
        datetime archived_at
        datetime created_at
    }

    exercise_media {
        bigint id PK
        bigint exercise_id FK
        string url
        string media_type
        int position
        datetime created_at
    }

    exercise_tags {
        bigint exercise_id PK, FK
        bigint tag_id PK, FK
    }

    exercise_muscles {
        bigint exercise_id PK, FK
        bigint muscle_group_id PK, FK
    }

    user_exercise_notes {
        bigint id PK
        bigint user_id FK
        bigint exercise_id FK
        text note
        datetime updated_at
    }

    workout_programs {
        bigint id PK
        bigint owner_id FK
        bigint source_program_id FK
        string title
        text description
        datetime created_at
    }

    workout_days {
        bigint id PK
        bigint owner_id FK
        bigint program_id FK
        int position
        bigint source_workout_day_id FK
        string title
        text description
        datetime created_at
    }

    workout_exercises {
        bigint id PK
        bigint workout_day_id FK
        bigint exercise_id FK
        int position
        text note
    }

    workout_set_templates {
        bigint id PK
        bigint workout_exercise_id FK
        int position
        int target_reps
        int target_reps_max
        numeric target_weight
        int target_duration_sec
        numeric target_rpe
        boolean is_warmup
    }

    training_sessions {
        bigint id PK
        bigint owner_id FK
        bigint trainer_id FK
        bigint source_workout_day_id FK
        string title
        text description
        string status
        date planned_date
        int rest_duration_seconds
        boolean is_editable_by_student
        datetime started_at
        datetime finished_at
        datetime created_at
    }

    session_exercises {
        bigint id PK
        bigint session_id FK
        bigint exercise_id FK
        int position
        text note
    }

    session_exercise_sets {
        bigint id PK
        bigint session_exercise_id FK
        int position
        int planned_reps
        int planned_reps_max
        numeric planned_weight
        int planned_duration_sec
        numeric planned_rpe
        int actual_reps
        numeric actual_weight
        int actual_duration_sec
        numeric actual_rpe
        boolean completed
        boolean is_warmup
    }

    body_measurements {
        bigint id PK
        bigint user_id FK
        date measurement_date
        numeric weight_kg
        numeric body_fat_percent
        numeric chest_cm
        numeric waist_cm
        numeric hips_cm
        numeric arm_cm
        numeric thigh_cm
        numeric calf_cm
        datetime created_at
    }

    users ||--o{ trainer_relationships : "trainer_id"
    users ||--o{ trainer_relationships : "student_id"
    users ||--o{ coach_invites : "trainer_id"
    users ||--o{ user_tags : "has"
    tags ||--o{ user_tags : "used_by"
    muscle_groups ||--o{ muscle_groups : "parent_group_id"
    users ||--o{ exercises : "owner_id"
    exercises ||--o{ exercises : "source_exercise_id"
    exercises ||--o{ exercise_media : "has"
    exercises ||--o{ exercise_tags : "tagged"
    tags ||--o{ exercise_tags : "applied_to"
    exercises ||--o{ exercise_muscles : "targets"
    muscle_groups ||--o{ exercise_muscles : "targeted_by"
    users ||--o{ user_exercise_notes : "writes"
    exercises ||--o{ user_exercise_notes : "annotated_by"
    users ||--o{ workout_programs : "owner_id"
    workout_programs ||--o{ workout_programs : "source_program_id"
    users ||--o{ workout_days : "owner_id"
    workout_programs ||--o{ workout_days : "program_id"
    workout_days ||--o{ workout_days : "source_workout_day_id"
    workout_days ||--o{ workout_exercises : "contains"
    exercises ||--o{ workout_exercises : "referenced_in"
    workout_exercises ||--o{ workout_set_templates : "has_sets"
    users ||--o{ training_sessions : "owner_id"
    users ||--o{ training_sessions : "trainer_id"
    workout_days ||--o{ training_sessions : "source_workout_day_id"
    training_sessions ||--o{ session_exercises : "contains"
    exercises ||--o{ session_exercises : "referenced_in"
    session_exercises ||--o{ session_exercise_sets : "has_sets"
    users ||--o{ body_measurements : "logs"
```

Ключові інваріанти БД:
- `exercise_muscles` — чистий M:N без коефіцієнтів; статистика рахує кількість виконаних нерозминочних підходів (`completed = true AND is_warmup = false`).
- `muscle_groups.parent_group_id` — self-FK; ідемпотентний seed при старті (`груди`, `спина`, `плечі`, `руки`, `ноги`, `прес` + підгрупи).
- `exercises`: `CheckConstraint("(is_system = true AND owner_id IS NULL) OR (is_system = false AND owner_id IS NOT NULL)")`, soft-delete через `archived_at`; `ON DELETE RESTRICT` на `workout_exercises.exercise_id` і `session_exercises.exercise_id`.
- `user_exercise_notes`: `UNIQUE(user_id, exercise_id)` — особиста нотатка на вправу, окремо від `workout_exercises.note` та `session_exercises.note`.
- `workout_days`: `program_id IS NULL` → шаблон у Галереї; `program_id IS NOT NULL` → день програми (`ON DELETE CASCADE`).
- `trainer_relationships`: `UNIQUE(trainer_id, student_id)`, `CHECK(trainer_id <> student_id)`, `can_view_history_after`.
- `training_sessions`: `CHECK(status IN ('PLANNED', 'IN_PROGRESS', 'DONE'))`.
- `body_measurements`: `UNIQUE(user_id, measurement_date)`.
- `workout_set_templates` & `session_exercise_sets`: `target_rpe`, `planned_rpe`, `actual_rpe` — `Numeric(3, 1)` (валідація `1..10` у Pydantic); `target_reps_max` / `planned_reps_max` — `Integer`.

---

## 4. Структура бекенду (`backend/app/`)

- `config.py`, `database.py`, `auth.py`:
  - `hmac.compare_digest` для перевірки підпису Telegram `initData` та `INTERNAL_API_SECRET`.
  - Опціональний `DEV_AUTH_BYPASS` (`Authorization: Bearer dev:athlete|trainer|admin`).
- `services/`:
  - `storage.py` — `StorageService` + `LocalStorageService` (перевірка MIME, ліміт 50 MB, `copy_media` через `shutil.copy2`, `delete_media`).
  - `realtime.py` — `CacheService` (Redis) та `SessionBroadcaster` (Redis Pub/Sub `session:<id>` + fallback на `asyncio.Queue`).
  - `notifications.py` — fail-soft Telegram Bot API сповіщення з `html.escape()` (так само `html.escape()` у `bot/main.py`).
  - `exercises.py` — `ensure_exercise_accessible` (IDOR-захист), `seed_muscle_groups`, нотатки, `saved_source_ids`, `soft_or_hard_delete_exercise`, `save_foreign_exercise`.
  - `sessions.py` — `get_session_with_access`, `check_plan_edit_permission`, `get_last_sets_map` (повертає `reps`, `weight`, `duration_sec`, `rpe`, `is_warmup`, `date`), `save_session_as_template` (копіює `planned_reps_max` і `planned_rpe`).
- `api/`:
  - `exercises.py` (`/api/exercises`): CRUD, `/muscle-groups`, `/muscle-groups/seed`, `/{id}/save`, `/{id}/note`, `/{id}/media`.
  - `tags.py` (`/api/tags`): системні та користувацькі теги через `user_tags`.
  - `workout_days.py` (`/api/workout-days`): шаблони днів, `POST /{day_id}/copy-from/{source_day_id}` (порожня ціль копіює вправи + назву/опис; непорожня додає вправи в кінець без зміни назви/опису; використовує `.execution_options(populate_existing=True)`), `with_initial_set`, `target_reps_max`, `target_rpe`.
  - `programs.py` (`/api/programs`): програми, дні програми (`from-gallery` копіює `target_reps_max` та `target_rpe`).
  - `sessions.py` (`/api/sessions`):
    - `_get_session_exercise_or_404` (IDOR-захист на всіх set-ендпоінтах);
    - перевірка `WorkoutDay.owner_id` при `from_workout_day_id`;
    - `POST /{id}/copy-from/{source_day_id}`, `notify_student` (default `true` у схемі, UI створює сесії без автоспаму і має явну кнопку `POST /{id}/notify-student`);
    - `with_initial_set` (`completed=True` для минулих `DONE`-сесій);
    - `update_session_set` використовує `data.model_fields_set` (дозволяє явно очищати поля значенням `null`, напр. скидати `planned_reps_max` або `RPE`);
    - `complete-all-sets` заповнює `actual_rpe = actual_rpe ?? planned_rpe`.
  - `ws.py` (`/api/ws/sessions/{id}`): WebSocket live-синхронізація через JSON auth handshake (`{ "type": "auth", "init_data": "..." }`, без токенів у query string).
  - `stats.py` (`/api/stats`): `/muscle-load`, `/overview`, `/exercise-progress/{exercise_id}`, `/performed-exercises` (з повагою до `can_view_history_after`).
  - `measurements.py` (`/api/measurements`): частковий `upsert_measurement` (оновлює лише передані поля).
  - `coaching.py` (`/api/coaching`): `become-trainer`, `invite-link` (з `force_new`), `trainers`, `students`, `students/{id}/sessions`.
  - `internal.py` (`/api/internal/bot/*`): `register-user`, `check-invite` (**не спалює код**), `accept-coach` (валідує та спалює код атомарно в одній транзакції).

---

## 5. Структура фронтенду (`frontend/src/`)

- `types.ts`, `api.ts` — типізовані моделі та fetch-клієнт з `Authorization: Bearer <initData>`.
- `utils/`:
  - `format.ts` — `formatNum` (без зайвих нулів після коми), `computeWorkIndices`, `formatRepsRange`, `parseRepsRange` (`10`, `8-12`, `8–12`, нормалізує `12-8` → `8-12`), `parseRpe`, `detectTemplateColumns`, `detectSessionColumns` (якщо шаблон має `Повт + RPE` без ваги, у сесії `Вага (кг)` відкривається автоматично), `formatLastSetsSummary`.
  - `muscles.ts` — фільтрація вправ по батьківській групі м'язів + дочірніх підгрупах.
  - `naming.ts` — автонумерація нових шаблонів/програм/сесій.
  - `devAuth.ts` — локальний DEV-перемикач ролей.
- `hooks/`:
  - `useTelegram.ts` — `haptic` та стековий `useTelegramBackButton`.
  - `useSessionRealtime.ts` — WS-клієнт із JSON auth handshake; підключається лише для `IN_PROGRESS` або тренерських/учнівських сесій.
  - `useMobileKeyboard.ts` — слухає `visualViewport`, оновлює CSS `--kb-inset`, прокручує активний інпут лише якщо він перекритий клавіатурою, ховає клавіатуру при ручному скролі.
- `components/sets/`:
  - `SetIndexBadge.tsx` — компактний індекс робочого підходу або бейдж `Р` (розминочний) із портальним поповером (`createPortal(..., document.body)`) для перемикання і дублювання.
  - `ColumnConfigButton.tsx` — портальний поповер перемикання колонок (`Повтори`, `Вага (кг)`, `Час (сек)`, `RPE`) із захистом від вимкнення останньої колонки.
  - `AddSetDragBar.tsx` — 3-зонна панель: вузькі `↕` по боках для drag-to-add кількох підходів + широка центральна кнопка кліку; прев'ю-рядки відображають активні колонки (включно з `RPE`).
- `components/modals/`:
  - `FullscreenModal.tsx` — справжній повноекранний `100dvh` overlay з `tg-safe-top`/`tg-safe-bottom`, слотами `titleNode`, `headerCenter`, `footer`.
  - `BottomSheet.tsx`, `PopupModal.tsx` — обгортки на `vaul`.
  - `CalendarPickerModal.tsx` — власний календар із кольоровим кодуванням статусів днів.
  - `ExerciseFormModal.tsx` — об'єднане вікно створення/редагування вправи з миттєвим завантаженням кількох медіафайлів та полем особистої нотатки.
  - `ExerciseInfoModal.tsx` — картка перегляду вправи (особиста нотатка read-only).
  - `ExerciseSelectorModal.tsx` — вибір вправи з фільтром по м'язах (без редагування вправи в селекторі).
  - `InlineSetsEditor.tsx` — редактор підходів у шаблонах і програмах (`ColumnConfigButton`, діапазони повторень `8-12`, `RPE`, `AddSetDragBar`, `SetIndexBadge`).
  - `MediaLightboxModal.tsx` — повноекранний перегляд фото/відео з safe-area, `BackButton`, свайп-вниз, клік по фону, `Escape`.
  - `WorkoutDetailModal.tsx`, `ProgramDetailModal.tsx`, `TemplateSelectorModal.tsx`, `MusclePickerModal.tsx`, `TagPickerModal.tsx`.
- `components/sessions/`:
  - `SessionDetailModal.tsx` — редагування/виконання сесії (миттєве створення + автовидалення порожньої при закритті; редагування минулих `DONE`-сесій; `CalendarPickerModal`; кнопка «📩 Надіслати учню»; `ColumnConfigButton`; сірі `last_sets` placeholders + кнопка `↺ Підставити`).
  - `StepByStepModal.tsx` — покроковий режим із таймером відпочинку, гнучкими колонками, placeholder-діапазонами повторів, `RPE`, неруйнівним `↺ Підставити`.
  - *(Застарілий `CreateSessionModal.tsx` видалено.)*
- `pages/`: `GalleryPage.tsx`, `TrainingPage.tsx`, `CoachingPage.tsx`, `StatisticsPage.tsx`, `ProfilePage.tsx`.

---

## 6. Зафіксовані UX-рішення та вподобання користувача

Не змінюй ці рішення без явного запиту користувача:
- **Інвайт тренера** згорає **тільки після натискання «Прийняти»** (не на `/start` і не при відхиленні).
- **Заміри тіла** залишаються **особистими, без графіків**.
- **Видалення підходу** — в 1 клік без підтвердження; при додаванні вправи одразу створюється 1 порожній підхід (`with_initial_set: true`).
- **Розминочні підходи** позначаються бейджем **`Р` + поповер** (без емодзі `🔥`).
- **Поповери всередині карток з `overflow-hidden`** завжди рендерити через `createPortal(..., document.body)` із `position: fixed`.
- **`RPE`** — звичайне числове поле (`1–10`, крок `0.5`, `inputMode="decimal"`), **без пікера-поповера**.
- **Підстановка з минулого тренування** — сірі placeholders у порожніх полях + опціональна кнопка **`↺ Підставити`**, яка заповнює лише порожні поля (не перезаписує фіксовані значення шаблону).
- **Особисті нотатки до вправ** — нейтральний стиль (без `📌` і помаранчевого виділення); редагуються **лише** у `ExerciseFormModal`, read-only у `ExerciseInfoModal`, приховані на картках списку в Галереї.
- **Повноекранний режим Telegram** (`tg.requestFullscreen()`) вмикається **лише на мобільних платформах** (`android`, `ios`, `android_x`), не на десктопі.
- **`AddSetDragBar`** лишається 3-зонним (вузькі `↕` по боках для перетягування + широка центральна кнопка кліку).

---

## 7. Команди запуску та перевірки

```powershell
# Збірка та запуск усіх 6 сервісів
docker compose up -d --build

# Перевірка міграцій/логів бекенду
docker compose logs --tail=40 backend

# Запуск тестів бекенду (16 тестів)
docker compose exec -T backend pytest -v

# Перевірка здоров'я API
curl http://localhost:8080/api/db-test

# Ngrok тунель для Telegram Mini App
ngrok http --domain=<твій_NGROK_DOMAIN> 8080

# Локальна збірка фронтенду
npm --prefix frontend run build
```

---

## 8. Backlog / Наступні кроки

1. **Наповнити базову бібліотеку системних вправ** (`is_system = true`, через адмін-скрипт або UI під `SYSTEM_ADMIN_TG_IDS`).
2. **Мобільне QA у Telegram:** перевірити реальний WebView (iOS/Android) — клавіатура `--kb-inset`, свайп `MediaLightboxModal`, drag-to-add на `AddSetDragBar`, live WebSocket між двома акаунтами (тренер + учень), `can_view_history_after`, сповіщення бота.
3. **Технічні покращення:**
   - Замінити `datetime.utcnow()` на `datetime.now(timezone.utc)` (щоб прибрати deprecation warnings у pytest).
   - При виході в продакшн: підключити S3 / Cloudflare R2 реалізацію `StorageService`, налаштувати HTTPS/домен, вимкнути `DEV_AUTH_BYPASS` та `--reload` у `backend`.

---

## 9. Правила роботи для AI-асистента у цьому репозиторії

- Усі зміни схеми БД робити **виключно через Alembic-міграції** (`backend/alembic/versions/`), без `Base.metadata.create_all` чи сирих `ALTER TABLE` у `main.py`.
- **Не дублювати ORM-моделі в `bot/main.py`** — бот спілкується з бекендом тільки через `/api/internal/bot/*`.
- Зберігати строгу типізацію в `frontend/src/types.ts` та інвалідацію кешів `TanStack Query` після мутацій.
- Перевіряти зміни командами `docker compose exec -T backend pytest -v` та `npm --prefix frontend run build`.
- Покривати нову критичну бізнес-логіку тестами в `backend/tests/`.
