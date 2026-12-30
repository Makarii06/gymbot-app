# AI_CONTEXT.md — Інструкція та контекст для AI-асистента (GymBot)

> Цей файл призначений для швидкого введення в контекст нового чату Antigravity, підключеного до папки `C:\Projects\Project1\gym_bot-app`.
> Усі зміни схеми БД, API, безпеки, UX та документації актуальні станом на міграцію Alembic **`0004_coach_workspace_v13`**.

---

## 1. Коротко про проєкт

**GymBot** — Telegram Mini App (TMA) + Telegram-бот для планування, покрокового виконання та аналізу тренувань із підтримкою сценарію **Тренер ↔ Учень** (інвайти через бота, прив'язка персональних програм, live-хаб активних учнів, інбокс «На перевірку», звірка «План vs Факт», обмеження історії `can_view_history_after`, live-синхронізація активних сесій).

**Поточний стан:**
- **v1.0–v1.1:** UX-редізайн, виправлення безпеки (IDOR, HTML-escaping, WebSocket JSON auth handshake, інвайт згорає лише при прийнятті), гнучкі колонки підходів (`Повтори`, `Вага (кг)`, `Час (сек)`, `RPE`), діапазони повторень (`8-12`), підказки-placeholders із минулого тренування + `↺ Підставити`.
- **v1.2 (завершено):** 44-вузлова / 31-листкова ієрархія м'язів (`slug`, `body_region`, `view_side`, `role`, `activation_weight`), `details` і `tracking_type` на вправах, перевикористовувана SVG-мапа тіла (`gemini-svg.svg`, `580×550`), статистика «Радіальні кільця» (`MAX` на підхід, режими «Із коефіцієнтами» / «Тільки Primary»), `GET /api/stats/exercise-history/{id}`, повноекранні swipe-down шторки (`vaul`, без `✕`), оновлені двотабові `ExerciseInfoModal` та `ExerciseFormModal`, розгортання малих списків (`expandable`).
- **v1.3 (завершено):** робочий простір тренера — прив'язка програм до учнів (`assigned_student_id`), глибоке клонування програм, автопідсвітка «Наступне» у `TemplateSelectorModal`, стрічка **«Зараз у залі (LIVE)»** та швидкий **Live Switcher Strip** у `SessionDetailModal`, інбокс **«На перевірку»** (`reviewed_at`, `avg_rpe_delta`), звіт **«План vs Факт»** у `DONE`-сесіях, опціональний фідбек учня при завершенні (`1–5` + коментар), приватна нотатка тренера (`trainer_note`), **Варіант 4Б** (чистий поділ «план тренера / факт учня + додаткові підходи `is_extra`»), копіювання сесії на дату (`plan` / `actual`) і заборона переносити `DONE`-сесію на майбутню дату.
- **v1.4 (завершено):** ШІ-помічник (одноразові команди, `gemini-transcribe-1` STT, `gemini-3.5-flash-lite` Function Calling без запису в БД, передзаповнений `ExerciseFormModal`, `POST /api/sessions/from-draft`).
- **v1.5 (завершено):** **ШІ-середовище (`AiWorkspaceModal` / Draft Workspace)** — плаваюча кнопка `✨` перенесена вліво (`bottom-24 left-4`, не перекриває `+`), перемикач моделі **`gemini-3.5-flash-lite` / `gemini-helium`** (`localStorage: gymbot_ai_model`), 3-крокова схема агента (upfront pre-fetch `user_id`, списку учнів, усіх вправ і 31 м'яза + єдиний `get_planning_context` без фільтра `can_view_history_after` для останніх 5 сесій + обов'язковий `planned_rpe`), жорсткі правила генерації вправ (2–5 листкових м'язів, опис 3–7 слів з акцентом варіації, техніка `details`, без тегів), збереження отримувача `assign_to_student_id` при уточненнях, auto-promote інлайнових `new_exercise` у видимі вкладки, оновлений UI (`DraftExerciseCard`, повзунки з числовими вагами м'язів, 2 вкладки `Основне`/`М'язи`, опис блоку, пікер відпочинку), атомарні `POST /api/workout-days/from-draft` та `POST /api/programs/from-draft`, а також **генерація медіа техніки виконання вправи** (`ExerciseMediaGenerator`: `GIF 2×2` на `gemini-nano-banana-2.1` + `Pillow` або `Відео 4с` на `gemini-omni-1.2-flash`).
- **v1.6 (завершено):** **Представлення (View Mode) вправ/тренувань/програм, мапа м'язів тренувань, розвантаження кнопок сесій, нічні/минулі тренування та Hero-картка дня** — єдиний принцип у Галереї (`тап = Перегляд`, `✏️ = Редагування`, `+ = Створення`); двотабові перегляди шаблонів (`Вправи` / `М'язи`), програм (`Дні програми` / `М'язи (уся програма)`) і сесій (`PLANNED`/`DONE`); спільні `MuscleDetailPanel`, `WorkoutMuscleTab` (мапа `BodyMapSvg` із яскравістю від навантаження за правилом `MAX` на робочий підхід, режими `weighted`/`primary_only`), `ReadOnlyExerciseCard` і `ScheduleTemplateModal` (`📅 Запланувати`); у `SessionDetailModal` — `view`/`edit`/`IN_PROGRESS` режими, компактні `✏️`/`⋯` у шапці, закріплений контекстний `footer` (1–2 дії для атлета, учня й тренера), нічне вікно **до 05:00** для вчорашньої дати, запис минулих тренувань без фейкових `0 хв` та з опціональною тривалістю (`duration_minutes`), `client_today`, `↩ Продовжити` лише для свіжих `DONE`; у списках сесій — легкі зведені поля для великої **Hero-картки** на `TrainingPage` (вправи, підходи, топ-м'язи, міні-`BodyMapSvg`, швидкий старт); `days_count` у `GET /api/programs/`.
- **v1.7 (завершено):** **UX-пакет для залу, планування та галереї** — заміна вправи «на льоту» (`⇄`, `PATCH /api/sessions/{id}/exercises/{se_id}` із `exercise_id`, фільтр за L1-групою цільових м'язів, свіжі `last_sets` учня), міні-бар активного тренування поверх навігації (`GET /api/sessions/active`), легкий пульсуючий фон іконки `🤝 Тренер` (live/unreviewed), зворотний **countdown-таймер** `▶/⏸` (із fallback на вільний секундомір) для вправ на час у `SessionDetailModal` та `StepByStepModal`, перехід у `DONE`-звіт замість закриття вікна після завершення тренування, оновлений `StepByStepModal` (`−0:30` / `+0:30` + drag-to-adjust таймер `±10с`, смуга прогресу, `+ Підхід`, 2-рядна панель), виправлене `↺ Підставити` (створює відсутні робочі підходи та працює коректно для учня), швидке планування «З шаблону» на порожньому дні, `GET /api/programs/next-day` для атлета, свайп тижня + пілюля «Сьогодні», єдині Hero-картки на `TrainingPage` (`SessionPreviewCard`), нові прев'ю-картки тренувань і програм у Галереї та `CoachingPage` без `📋`/`📅` (з мапою `BodyMapSvg`), прибрано дубльовану смужку міні-тегів під перемикачем `Вправи / М'язи`, на вкладці `StatisticsPage` прибрано «Прогрес вправи» і додано список виконаних тренувань за 7/14/30 днів, глобальні `ToastViewport` / `confirmAction` замість `alert()`/`confirm()`, кнопка очищення `✕` у пошуку, редагування замірів тіла через `CalendarPickerModal`.
- **v1.8 (завершено):** **Редизайн фронтенду Pure Monochrome (+ стримані акценти)** — усі 6 хвиль завершені: `@theme` токени в `frontend/src/index.css` (`surface #09090B`, `surface-card #121215`, `surface-elevated #1A1A1E`, `outline #26262C`, `primary #FFFFFF`, точкові `danger`/`success`/`warning`), типографіка `IBM Plex Sans` + `IBM Plex Mono` (`font-mono tabular-nums`), іконки `lucide-react` (замінено всі UI-емодзі та legacy Unicode-гліфи, `0` залишків старих Tailwind-кольорів), `BodyMapSvg` у монохромі (`accentColor="#FAFAFA"`), IME-safe `Enter` submit у полях ШІ та тегів, `toast.error` замість `alert()` у `AiSessionDraftModal`, `unslop` Polish Pass (`0` `transition-all`, прибрано `uppercase tracking-wider` на дрібних лейблах), `scrollbar-none` у `<textarea>` ШІ-панелей та збільшена підкладка міні-беджів `RadialRingsChart`. Пройдено живу перевірку на `http://localhost:8080` (`390×844`).
- Docker Compose використовує стабільний `name: gymbot` (без хардкоду `container_name`).
- Alembic head: **`0004_coach_workspace_v13`** (міграції для v1.4–v1.8 не потрібні).
- Тести бекенду: **41 passed** (`docker compose exec -T backend pytest -v`).
- Збірка фронтенду: **`npm --prefix frontend run build`** проходить без помилок (`tsc -b && vite build`).

**Спілкування:** Завжди відповідай користувачу українською мовою.

---

## 2. Технологічний стек та сервіси (`docker-compose.yml`)

| Сервіс | Стек | Роль |
| :--- | :--- | :--- |
| `db` | `postgres:16-alpine` (`:5432`) | Основна БД, healthcheck через env-змінні `POSTGRES_USER` / `POSTGRES_DB`. |
| `redis` | `redis:7-alpine` (`:6379`) | Кешування груп м'язів (`muscle_groups:all:v2`) та Pub/Sub шина для live-синхронізації сесій. |
| `backend` | Python 3.12, FastAPI `0.115.5`, SQLAlchemy `2.0.36` (async + `asyncpg`), Alembic `1.14.0`, Pydantic `>=2.12.5`, `google-genai>=3.8.0`, `Pillow>=10.4.0`, `redis[hiredis]`, `httpx` | REST API + WebSocket + статика `/media` + ШІ-помічник і генерація медіа (Gemini Interactions API). При старті автоматично виконує `alembic upgrade head`. Підтримує `DEV_AUTH_BYPASS`, `PYTHONUNBUFFERED=1`, `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_TRANSCRIBE_MODEL`, `GEMINI_IMAGE_MODEL`, `GEMINI_VIDEO_MODEL`. |
| `frontend` | React `18.3.1`, TypeScript `5.6.2`, Vite `5.4.10`, TailwindCSS `4.3.1`, `@tanstack/react-query`, `vaul`, `lucide-react` | Telegram Mini App UI (`max-w-md`, тема **Pure Monochrome** `#09090B` зі стриманими `danger`/`success`/`warning`, шрифти `IBM Plex Sans` / `IBM Plex Mono`, справжній повноекранний `100dvh` режим для модалок і swipeable bottom sheets). Підтримує `VITE_DEV_AUTH`. |
| `gateway` | `nginx:alpine` (`:8080 → :80`) | Єдина точка входу: `/api/ws` (WebSocket), `/api`, `/media` → `backend:8000`; `/` (HMR) → `frontend:5173`. Ліміт `client_max_body_size 50M`. |
| `bot` | `aiogram 3.15.0`, `httpx` | Telegram-бот у режимі polling (`PYTHONUNBUFFERED=1`). **Не ходить у БД напряму** — викликає внутрішні HTTP-ендпоінти `/api/internal/bot/*` із заголовком `X-Internal-Secret`. |

---

## 3. Актуальна схема БД (19 таблиць)

Джерело істини: `backend/app/models.py` + Alembic-міграції:
- `0001_initial_schema` — базова схема v1.0 (19 таблиць).
- `0002_add_rpe_and_reps_max` — додано `target_reps_max`, `target_rpe` у `workout_set_templates` та `planned_reps_max`, `planned_rpe`, `actual_rpe` у `session_exercise_sets`.
- `0003_muscle_hierarchy_v12` — додано `slug` (UK), `body_region`, `view_side` у `muscle_groups` (очищено стару ієрархію); `role`, `activation_weight` у `exercise_muscles`; `details`, `tracking_type` у `exercises`.
- `0004_coach_workspace_v13` — додано `trainer_note` у `trainer_relationships`; `assigned_student_id` у `workout_programs`; `reviewed_at`, `student_feedback_rating`, `student_feedback_comment` у `training_sessions`; `is_extra` у `session_exercise_sets`.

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
        text trainer_note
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
        string slug UK
        string body_region
        string view_side
    }

    exercises {
        bigint id PK
        bigint owner_id FK
        bigint source_exercise_id FK
        string name
        text description
        text details
        string tracking_type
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
        string role
        numeric activation_weight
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
        bigint assigned_student_id FK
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
        datetime reviewed_at
        int student_feedback_rating
        text student_feedback_comment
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
        boolean is_extra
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
- `muscle_groups`: **44 вузли** (`7` L1 + `6` проміжних L2 + **`31` листок** зі слагами точно за `gemini-svg.svg`), CHECK на `body_region IN ('upper', 'lower', 'core')` та `view_side IN ('front', 'back', 'both')`; ідемпотентний upsert при старті (`seed_muscle_groups`). Без `is_primary_filter` і `movement_pattern`.
- `exercise_muscles`: вправи прив'язуються **виключно до 31 листка** (`validate_and_normalize_exercise_muscles`); `role IN ('primary', 'secondary', 'stabilizer')`, `activation_weight` — `Numeric(3, 2)` (`0.05..1.00`, дефолти `1.00 / 0.50 / 0.25`).
- Статистика `/api/stats/muscle-load`: враховує лише виконані нерозминочні підходи (`status = 'DONE'`, `completed = true`, `is_warmup = false`), агрегує до батьківських груп строго за правилом **`MAX` на підхід** (не сума).
- `exercises`: `CheckConstraint("(is_system = true AND owner_id IS NULL) OR (is_system = false AND owner_id IS NOT NULL)")`, `tracking_type IN ('reps', 'duration')` (default `'reps'`), окреме поле `details`, soft-delete через `archived_at`; `ON DELETE RESTRICT` на `workout_exercises.exercise_id` і `session_exercises.exercise_id`.
- `user_exercise_notes`: `UNIQUE(user_id, exercise_id)` — особиста нотатка на вправу, окремо від `workout_exercises.note` та `session_exercises.note`.
- `workout_programs.assigned_student_id`: nullable FK (`users.id ON DELETE SET NULL`) — прив'язка персональної програми до активного учня (`NULL` = особиста/загальний шаблон).
- `workout_days`: `program_id IS NULL` → шаблон у Галереї; `program_id IS NOT NULL` → день програми (`ON DELETE CASCADE`).
- `trainer_relationships`: `UNIQUE(trainer_id, student_id)`, `CHECK(trainer_id <> student_id)`, `can_view_history_after`, приватна `trainer_note` (віддається лише тренеру у `/students`, ніколи в `/trainers`).
- `training_sessions`: `CHECK(status IN ('PLANNED', 'IN_PROGRESS', 'DONE'))`, `CHECK(student_feedback_rating IS NULL OR student_feedback_rating BETWEEN 1 AND 5)`, `reviewed_at`. Колонка `is_editable_by_student` лишилась у БД для сумісності, але логіка прав перейшла на чистий поділ **План тренера / Факт учня**. Завершене тренування (`DONE`) не можна переносити на майбутню дату (`400`).
- `session_exercise_sets`: `is_extra` (default `false`) — додаткові фактичні підходи учня (усі `planned_* = NULL`), які він може додавати під час `IN_PROGRESS`/`DONE` і видаляти, не чіпаючи заплановані тренером рядки.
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
  - `exercises.py` — `ensure_exercise_accessible` (IDOR-захист), `seed_muscle_groups` (44/31 ієрархія з `slug`, `body_region`, `view_side`), `validate_and_normalize_exercise_muscles` (лише листки, `role`, `activation_weight`), `DEFAULT_ROLE_WEIGHTS`, `L1_ORDER`, нотатки, `saved_source_ids`, `soft_or_hard_delete_exercise`, `save_foreign_exercise` (копіює `details`, `tracking_type`, `role`, `activation_weight`).
  - `sessions.py` — `get_session_with_access`, `check_plan_edit_permission` (для сесій з `trainer_id IS NOT NULL` план редагує лише тренер), `get_last_sets_map`, `save_session_as_template` (пропускає `is_extra` підходи, якщо є планові), `session_list_summary_options`, `serialize_session_summary_list` (зведені поля для Hero-карток: `exercise_count`, `working_sets_count`, `completed_sets_count`, `total_sets_count`, `exercise_names`, `top_muscles`, `muscle_highlights` за правилом `MAX` на підхід), `apply_session_duration`.
  - `ai_assistant.py` — `transcribe_audio` (`gemini-transcribe-1`, `v1beta`, `mode="smart"`, `custom_vocabulary`), `run_ai_command` (v1.4 сумісність) і `run_ai_workspace` (v1.5 Draft Workspace: вибір `gemini-3.5-flash-lite` / `gemini-helium`, 12 read-only інструментів включно зі статистикою `can_view_history_after`, 8 нетермінальних `draft_*` інструментів із `draft:<temp_id>`, топологічне сортування та `depends_on`, уточнення через `current_drafts`).
  - `ai_media.py` — `generate_exercise_media`: `gif_2x2` (`gemini-nano-banana-2.1` + нарізка `Pillow` у ping-pong GIF із 6 кадрів `480×480`) та `video_omni` (`gemini-omni-1.2-flash`, `720p`, MP4).
- `api/`:
  - `exercises.py` (`/api/exercises`): CRUD (з `details`, `tracking_type`, `muscles`), рекурсивна фільтрація `?muscle_group_id=` по нащадках L1/L2/L3, `/muscle-groups` (кеш `muscle_groups:all:v2`, скидається при старті), `/muscle-groups/seed`, `/{id}/save`, `/{id}/note`, `/{id}/media`.
  - `tags.py` (`/api/tags`): системні та користувацькі теги через `user_tags`.
  - `workout_days.py` (`/api/workout-days`): шаблони днів, `POST /{day_id}/copy-from/{source_day_id}` (`populate_existing=True`), `with_initial_set`, `target_reps_max`, `target_rpe`.
  - `programs.py` (`/api/programs`): програми з `assigned_student_id` / `assigned_student_name` та зведеними полями (`days_count`, `day_titles`, `exercise_count`, `working_sets_count`, `top_muscles`, `muscle_highlights`), `GET /next-day` (підсвітка `✨ Наступне` для власних програм атлета), `POST /{id}/clone` (глибоке клонування програми з днями/вправами/підходами), дні програми (`from-gallery`).
  - `sessions.py` (`/api/sessions`):
    - `_get_session_exercise_or_404` (IDOR-захист); перевірка `WorkoutDay.owner_id` при `from_workout_day_id`;
    - `GET /` повертає легкі зведені поля для прев'ю-карток (`serialize_session_summary_list`);
    - `GET /active` — поточна `IN_PROGRESS` сесія зі зведенням для міні-бару поверх навігації;
    - `POST /` підтримує `client_today`, нічне вікно `is_night_window` (до 05:00 для вчорашньої дати лишається `PLANNED`) та опціональне `duration_minutes`; минулі сесії створюються/дублюються як `DONE` без фейкових `0 хв` (`started_at = None`, `finished_at = None`);
    - `PATCH /{id}` блокує перенесення `DONE`-сесії на майбутню дату з урахуванням `client_today` (`400`) і підтримує встановлення/очищення `duration_minutes`;
    - `PATCH /{id}/finish` приймає опціональний фідбек учня (`feedback_rating 1..5`, `feedback_comment`) та `duration_minutes`, скидає `reviewed_at` для перевірки тренером;
    - `PATCH /{id}/exercises/{se_id}` підтримує заміну вправи через `exercise_id` зі збереженням позиції та підходів і повертає свіжі `last_sets` саме власника сесії (учня, не тренера);
    - `POST /{id}/review` (лише тренер позначає `reviewed_at`);
    - `POST /{id}/duplicate` (`planned_date`, `source_mode: 'plan' | 'actual'`, `notify_student`, `client_today`);
    - `POST /{id}/copy-from/{source_day_id}` (при копіюванні в порожню сесію записує `source_workout_day_id`);
    - `POST /{id}/exercises/{se_id}/sets` і `DELETE .../sets/{set_id}` — Варіант 4Б (`is_extra=True` для учня під час `IN_PROGRESS`/`DONE`, заборона видаляти планові рядки тренера);
    - `update_session_set` використовує `model_fields_set` (дозволяє очищати поля значенням `null`; учень може перемикати `is_warmup` на своїх `is_extra`);
    - `POST /{id}/notify-student`, `complete-all-sets`.
  - `ws.py` (`/api/ws/sessions/{id}`): WebSocket live-синхронізація через JSON auth handshake (`{ "type": "auth", "init_data": "..." }`).
  - `stats.py` (`/api/stats`): `/muscle-load` (параметр `mode=weighted|primary_only`, `MAX` на підхід, дерево `groups` 7 L1→L2→L3, `leaf_loads`, `max_l1_load`, `total_working_sets`), `/overview`, `/exercise-progress/{exercise_id}`, `/performed-exercises`, **`/exercise-history/{exercise_id}`** (KPI: `max_weight`, Epley `estimated_1rm`, `best_set`, `best_session_volume`, `max_duration_sec`, `total_duration_sec` + історія підходів по датах; усе з повагою до `can_view_history_after`).
  - `measurements.py` (`/api/measurements`): частковий `upsert_measurement`.
  - `coaching.py` (`/api/coaching`): `become-trainer`, `invite-link` (`force_new`), `trainers`, `students` (з приватною `trainer_note`, активною сесією та `unreviewed_count`), `PATCH /students/{id}/note`, `GET /live-sessions`, `GET /unreviewed-sessions` (з `avg_rpe_delta` та фідбеком), `GET /students/{id}/next-program-day`, `students/{id}/sessions` (зі зведеними полями через `serialize_session_summary_list`).
  - `ai.py` (`/api/ai`): `POST /transcribe` (ліміт 15 МБ), `POST /command` (v1.4), `POST /workspace` (v1.5 Draft Workspace), `POST /generate-exercise-media` (повертає GIF або MP4 із `X-Generated-Filename`).
  - `workout_days.py` та `programs.py` доповнено атомарними `POST /api/workout-days/from-draft` та `POST /api/programs/from-draft` (створення/оновлення з `day_id_map` і захистом від осиротілих днів).
  - `sessions.py` доповнено атомарним `POST /api/sessions/from-draft` (створення сесії для себе/учня разом із новими вправами в одній транзакції).
  - `internal.py` (`/api/internal/bot/*`): `register-user`, `check-invite` (**не спалює код**), `accept-coach` (валідує та спалює код атомарно в одній транзакції).

---

## 5. Структура фронтенду (`frontend/src/`)

- `types.ts`, `api.ts` — типізовані моделі та fetch-клієнт з `Authorization: Bearer <initData>`.
- `utils/`:
  - `format.ts` — `formatNum`, `formatDuration`, `computeWorkIndices`, `formatRepsRange`, `parseRepsRange`, `parseRpe`, `detectTemplateColumns(sets, trackingType)`, `detectSessionColumns(sets, lastSets, trackingType)`, `formatLastSetsSummary`.
  - `muscles.ts` — рекурсивна фільтрація по L1→L2→L3 (`getDescendantIds`, `matchesMuscleFilter`), `getLeafMuscleGroups`, `isLeafMuscleGroup`, `DEFAULT_ROLE_WEIGHTS`, `ROLE_LABELS`.
  - `planVsActual.ts` — `analyzeSetPlanVsActual`, `computeSessionComparison` (статуси `extra`/`missed`/`on_target`/`below`/`above`, дельти повторів/ваги/часу/RPE, підсумкові KPI).
  - `dates.ts` — локальні дати (`toLocalDateStr`, `getLocalTodayStr`), нічне вікно до 05:00 (`NIGHT_WINDOW_END_HOUR = 5`, `isNightWindow`), `classifySessionDate`, `canStartSessionOnDate`, `canResumeDoneSession` (лише сьогодні/нічна або завершена < 6 год тому), `getSessionDurationMinutes`, `formatDurationMinutes`.
  - `workoutLoad.ts` — клієнтський розрахунок навантаження м'язів (`computeWorkoutMuscleLoad`, формула `MAX` на робочий підхід, режими `weighted`/`primary_only`, нормалізація `highlights`) та `estimateWorkoutMinutes`.
  - `naming.ts` — автонумерація нових шаблонів/програм/сесій.
  - `devAuth.ts` — локальний DEV-перемикач ролей.
- `hooks/`:
  - `useTelegram.ts` — `haptic` та стековий `useTelegramBackButton`.
  - `useSessionRealtime.ts` — WS-клієнт із JSON auth handshake.
  - `useMobileKeyboard.ts` — `visualViewport` → `--kb-inset`, плавний скрол перекритого інпуту, `blur` при ручному скролі.
- `components/muscles/`:
  - `bodyMapPaths.ts` — геометрія з `gemini-svg.svg` (`viewBox="0 0 580 550"`, 31 листок) + квадратні `L1_ZONE_CROPS` для 7 міні-беджів (одиночний фокус для «Плечі» та «Руки»).
  - `BodyMapSvg.tsx` — двоколірна SVG-мапа тіла без `<use href>` колізій ID та без дрібної клікабельності.
  - `MuscleDetailPanel.tsx` — спільна панель деталізації навантаження (KPI + stacked bar + L2 з акордеоном для L3), використовується в `StatisticsPage` та `WorkoutMuscleTab`.
- `components/ui/`:
  - `ToastProvider.tsx` — глобальні `toast.success/error/info` та стилізований `confirmAction` (`ToastViewport`, рендер через `createPortal`) замість браузерних `alert()`/`confirm()`.
- `components/workouts/`:
  - `WorkoutMuscleTab.tsx` — вкладка «М'язи» для шаблонів, програм і сесій (`BodyMapSvg` із яскравістю від навантаження, перемикач `weighted`/`primary_only`, чіпси активних L1-груп + `MuscleDetailPanel`).
  - `ReadOnlyExerciseCard.tsx` — чиста read-only картка вправи для перегляду шаблонів, днів програм, `PLANNED` і `DONE` сесій (`↺ Минулого разу`, дельти «План vs Факт»).
- `components/stats/`:
  - `RadialRingsChart.tsx` — єдиний масштабований SVG: 7 секторів L1 × 4 концентричні дуги (відносно максимуму за період) + 7 круглих міні-беджів (`useId()` `<clipPath>`, `preserveAspectRatio="xMidYMid meet"`).
- `components/sets/`:
  - `SetIndexBadge.tsx`, `ColumnConfigButton.tsx` — портальні поповери (`createPortal(..., document.body)`, `pointer-events-auto`).
  - `AddSetDragBar.tsx` — 3-зонна панель (`data-vaul-no-drag`).
- `components/modals/`:
  - `FullscreenModal.tsx` — портальний `100dvh` overlay (`createPortal`, `data-modal-layer`, `pointer-events-auto`, захист `Escape`). Використовується лише для `SessionDetailModal`.
  - `BottomSheet.tsx` — обгортка на `vaul` із `modal={false}`, `repositionInputs={false}`, `pointer-events-auto`, `onOpenAutoFocus` preventDefault, лічильником scroll-lock, `data-modal-layer`/`Escape`-захистом, підтримкою `fullHeight`, `hideCloseButton`, `titleNode`, `headerContent`, `footer` та **`expandable`** (Варіант B: `62dvh ↔ fullHeight` свайпом вгору по шапці, тапом по пілюлі або кнопкою `⌃/⌄`).
  - `PopupModal.tsx` — компактний `BottomSheet` із пробросом `expandable`.
  - `CalendarPickerModal.tsx` — власний календар із кольоровим кодуванням статусів і підтримкою `maxDate`.
  - `ExerciseFormModal.tsx` — `BottomSheet` (`fullHeight`, без `✕`), 2 вкладки: «Основне» (назва, `tracking_type`, опис, деталі, теги, медіа, особиста нотатка) та «М'язи» (жива мапа + додавання листків, роль, слайдер `activation_weight` з `data-vaul-no-drag`).
  - `ExerciseInfoModal.tsx` — `BottomSheet` (`fullHeight`, без `✕`), шапка (зліва назва/опис/теги, справа кнопка `✏️` за наявності `onEdit` + мініатюра медіа → `MediaLightboxModal`) + 2 вкладки: «Огляд» (мапа + список м'язів із роллю/коеф., `details`, **редагована** нейтральна особиста нотатка) та «Статистика та історія» (KPI + стрічка історії по датах).
  - `ExerciseSelectorModal.tsx` — `BottomSheet` (`fullHeight`, без `✕`), рекурсивний фільтр по м'язах і тегах, очищення пошуку `✕`, режим одиночного вибору `singleSelect` + `initialMuscleFilter` для заміни вправи `⇄`.
  - `WorkoutDetailModal.tsx`, `ProgramDetailModal.tsx` — `BottomSheet` (`fullHeight`, без `✕`), режими `view` / `edit` (тап відкриває перегляд із 2 вкладками: `Вправи`/`М'язи` або `Дні програми`/`М'язи (уся програма)` без дубльованої смужки міні-тегів під перемикачем, меню `⋯`, кнопка «📅 Запланувати»; у `ProgramDetailModal` — вибір `assigned_student_id` та клонування `📑 Копія`).
  - `ScheduleTemplateModal.tsx` — `PopupModal` планування шаблону/дня програми на дату (для себе або учня, опціонально сповіщення в Telegram).
  - `TemplateSelectorModal.tsx` — `expandable` `PopupModal`; підсвічує наступний день (`✨ Наступне`) як для учня, так і для власних програм атлета (`GET /api/programs/next-day`).
  - `MusclePickerModal.tsx` — 3-рівневе дерево L1→L2→L3, `expandable`, проп `leafOnly`.
  - `TagPickerModal.tsx` (`expandable`), `InlineSetsEditor.tsx` (`data-vaul-no-drag`, `tracking_type`), `MediaLightboxModal.tsx` (`pointer-events-auto`, `data-modal-layer`).
- `components/sessions/`:
  - `SessionPreviewCard.tsx` — спільна Hero-картка прев'ю тренування (статус, дата `showDate`, тривалість, лічильники, топ-м'язи, перші 5 вправ, компактна `BodyMapSvg`, прогрес-бар для `IN_PROGRESS` та швидкі кнопки дій); перевикористовується у `TrainingPage` та `StatisticsPage`.
  - `SessionDetailModal.tsx` (`FullscreenModal`) — режими `view` (`PLANNED`/`DONE` з 2 вкладками `Вправи`/`М'язи` без зайвої смужки міні-тегів), чистий `IN_PROGRESS` режим у залі та `edit` (`✏️`); компактні `✏️`/`⋯` у шапці й закріплений контекстний `footer` (1–2 дії для атлета, учня й тренера); заміна вправи `⇄`; зворотний countdown-таймер `▶/⏸` для вправ на час; модал запису минулих тренувань (опціональна тривалість без фейкових `0 хв`); нічне вікно до 05:00; перехід у `DONE`-звіт замість закриття після завершення; Live Switcher Strip, Варіант 4Б (`+ Додатковий підхід`, `is_extra`), `last_sets` placeholders + виправлене `↺ Підставити` (заповнює порожні та додає відсутні робочі підходи).
  - `AiSessionDraftModal.tsx` (`FullscreenModal`) — передзаповнена чернетка планування тренування від ШІ (повністю локальний стан до «✓ Створити тренування», бейдж `✨ Чернетка`, підтримка нових вправ `✨ Нова`, `last_sets` + `↺ Підставити`, перемикач сповіщення учня в Telegram).
  - `StepByStepModal.tsx` — оновлений покроковий режим із смугою загального прогресу, кнопкою заміни вправи `⇄`, заголовками колонок, `+ Підхід` / `+ Додатковий підхід`, countdown-таймером `▶/⏸` для вправ на час, оновленим `RestTimer` (`−0:30` / `+0:30` + горизонтальний drag `±10с` на `‹ ⏱ MM:SS ›`, не нижче `00:00`), 2-рядною нижньою панеллю та фіксованим `↺ Підставити`.
- `components/ai/`:
  - `AiAssistantLauncher.tsx` — плаваюча кнопка `✨` **зліва внизу** (`bottom-24 left-4`, ховається при відкритих `[data-modal-layer]` через `MutationObserver`), затемнений оверлей із вибором моделі (`⚡ Lite` / `🚀 Helium`) та `MediaRecorder` → `api.aiTranscribe`, відкриває `AiWorkspaceModal` і далі `SessionDetailModal`. Підключено в `App.tsx` із `key={devRole}`.
  - `AiWorkspaceModal.tsx` (`FullscreenModal`) — ШІ-середовище: відповідь ШІ + бейдж моделі, вкладки чернеток, «✓ Зберегти все» та індивідуальне збереження з автопідстановкою залежностей (`draft:<temp_id>` → реальні ID), двотабовий редактор вправи (`Основне` / `М'язи` з `BodyMapSvg`, повзунками й числовими коефіцієнтами активації, `personal_note` та `ExerciseMediaGenerator`), мета-дані сесії (плашка `Для учня` / `Для мене`, опис, пресети відпочинку), нижня панель уточнень/запитань із голосом.
  - `DraftExerciseCard.tsx` — спільна картка вправи у стилі `SessionDetailModal` (drag-handle `⋮⋮`, короткий опис, клік по `✨ З чернетки` / `ExerciseInfoModal`, `ColumnConfigButton`, `SetIndexBadge`, `AddSetDragBar`, `last_sets` placeholders + `↺ Підставити`, редагована нотатка `💬`).
  - `ExerciseMediaGenerator.tsx` — генератор техніки вправи з перемикачем `GIF (2×2 · Nano Banana)` / `Відео (4с · Omni Flash)` та прев'ю перед додаванням (підключено у `ExerciseFormModal` та `AiWorkspaceModal`).
- `pages/`:
  - `App.tsx` — коренева навігація з `<ToastViewport />`, міні-баром активного тренування поверх навігації (живий таймер + прогрес + відкриття `SessionDetailModal` поверх поточної вкладки) та легким пульсуючим фоном іконки `🤝 Тренер` (live/unreviewed).
  - `GalleryPage.tsx` — єдиний принцип `тап = Перегляд`, `✏️ = Редагування`, `+ = Створення`; очищення пошуку `✕`; прев'ю-картки шаблонів і програм у стилі Hero-картки без значків `📋`/`📅` (з мапою `BodyMapSvg`, вправами/днями, топ-м'язами); на вкладці «Програми» — фільтр `Усі / Мої / шаблони / Учнів` та бейдж учня.
  - `TrainingPage.tsx` — однакові Hero-картки (`SessionPreviewCard`) для будь-якої кількості тренувань на день, свайп тижня + пілюля `Сьогодні`, кнопки `📋 З шаблону` / `+ Нове` на порожньому дні.
  - `CoachingPage.tsx` — блок **«Зараз у залі (LIVE)»**, інбокс **«На перевірку»**, швидкий перемикач учнів (`▾`), вкладка **«Учень»** (приватна нотатка тренера + прев'ю-картки персональних програм учня з `BodyMapSvg`, `+ Нова` та `📑 З моїх`), діалоги через `confirmAction`/`toast`.
  - `StatisticsPage.tsx` — `RadialRingsChart`, перемикач періодів `7/14/30 днів`, перемикач «Із коефіцієнтами» / «Тільки Primary», спільна `MuscleDetailPanel`, список виконаних тренувань (`SessionPreviewCard` з датою) за вибраний проміжок (розділ «Прогрес вправи» прибрано).
  - `ProfilePage.tsx` — редагування замірів тіла по тапу на картку, `CalendarPickerModal` замість нативного `<input type="date">`.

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
- **Особисті нотатки до вправ** — нейтральний стиль (без `📌` і помаранчевого виділення); приховані на картках списку в Галереї; **редагуються як у `ExerciseFormModal`, так і в картці вправи `ExerciseInfoModal`**.
- **Приватні нотатки тренера про учня (`trainer_note`)** — видно тільки тренеру (вкладка «Учень»), ніколи не повертаються учню.
- **Модальні вікна та `vaul`:**
  - `SessionDetailModal` залишається на `FullscreenModal`.
  - `ExerciseInfoModal`, `ExerciseFormModal`, `ExerciseSelectorModal`, `WorkoutDetailModal`, `ProgramDetailModal` — повноекранні swipe-down шторки (`BottomSheet`, `fullHeight`, без `✕`).
  - Обов'язково тримати `modal={false}` та `repositionInputs={false}` у `BottomSheet.tsx` (інакше Radix `Dialog` блокує кліки в дочірніх оверлеях і закриває батьківську шторку, а `vaul` стискає шторку після закриття клавіатури). Усі не-`vaul` оверлеї та портальні поповери мають `pointer-events-auto`.
  - Малі списки (`MusclePickerModal`, `TagPickerModal`, `TemplateSelectorModal`, вибір шаблону в `ProgramDetailModal`) використовують `expandable` (Варіант B: плавний перехід `62dvh ↔ fullHeight` без `snapPoints`).
- **Мапа тіла та «Радіальні кільця»:** двоколірна мінімалістична схема без дрібної клікабельності по окремих м'язах; квадратні віддалені міні-беджі L1 (для «Плечі» — фокус на одному плечі, як і для «Руки»); єдина панель деталізації без перемикача `1/2/3` і без бейджа «Листок».
- **Права в тренерських сесіях (Варіант 4Б):** без перемикача `is_editable_by_student` — план веде тренер, факт заповнюють обидва; учень може додавати й видаляти лише власні додаткові підходи (`is_extra`), а пропущені планові підходи не видаляються (лишаються для звірки «План vs Факт»).
- **Програми та дати:** без авторозкидання днів програми по тижню — достатньо підсвітити бейджем `Наступне` у `TemplateSelectorModal`; завершену (`DONE`) сесію не можна переносити на майбутню дату (тільки копіювати через `duplicate`).
- **Повноекранний режим Telegram** (`tg.requestFullscreen()`) вмикається **лише на мобільних платформах** (`android`, `ios`, `android_x`), не на десктопі.
- **`AddSetDragBar`** лишається 3-зонним (вузькі `↕` по боках для перетягування + широка центральна кнопка кліку) із `data-vaul-no-drag`.
- **View/Edit принцип та прев'ю-картки:** у Галереї та `TrainingPage` тап відкриває представлення (`view`), `✏️` — редагування (`edit`), `+` — створення одразу в `edit`; всередині перегляду тренувань/програм/сесій **не дублювати** смужку міні-тегів м'язів під перемикачем `Вправи / М'язи` (на картках-прев'ю теги залишаються); на картках тренувань і програм — без декоративних квадратів `📋`/`📅`.
- **Нічні/минулі тренування та завершення:** нічне вікно до **05:00** локального часу дозволяє почати вчорашнє тренування без переносу дати; минулі сесії записуються без запуску таймера та без фейкових `0 хв` (тривалість опціональна); після завершення тренування вікно **не закривається**, а переходить на звіт `DONE`; `↩ Продовжити` доступне лише для свіжих `DONE`.
- **Таймери та сповіщення:** таймер підходу для вправ на час рахує **вниз** (countdown) до `0` і зберігає повну виконану тривалість (вільний секундомір — якщо ціль `0`); `RestTimer` у `StepByStepModal` має `−0:30` / `+0:30` та drag `±10с`; замість браузерних `alert()`/`confirm()` використовувати глобальні `toast` / `confirmAction`.
- **Вкладка «Статистика»:** без розділу «Прогрес вправи» — під радіальними кільцями та `MuscleDetailPanel` відображаються виконані тренування за вибраний період (7/14/30 днів).

---

## 7. Команди запуску та перевірки

```powershell
# Збірка та запуск усіх 6 сервісів
docker compose up -d --build

# Перевірка міграцій/логів бекенду
docker compose logs --tail=40 backend

# Запуск тестів бекенду (41 тест)
docker compose exec -T backend pytest -v

# Перевірка здоров'я API
curl http://localhost:8080/api/db-test

# Ngrok тунель для Telegram Mini App
ngrok http --domain=<твій_NGROK_DOMAIN> 8080

# Локальна збірка фронтенду
npm --prefix frontend run build

# Перестворити контейнер frontend після змін у package.json (анонімний том /app/node_modules)
docker compose up -d -V --force-recreate frontend
```

---

## 8. Backlog та наступний етап

> Етапи **v1.2** (44/31 м'язи, SVG-мапа, Радіальні кільця, `vaul`-шторки, оновлені картка/форма вправи), **v1.3** (Coach Workspace, План vs Факт, Варіант 4Б, прив'язка/клонування програм, LIVE-хаб, фідбек учня, приватна нотатка тренера, дублювання сесії), **v1.4** (ШІ-помічник MVP), **v1.5** (Draft Workspace з мульти-чернетками, `draft:<temp_id>`, Q&A-статистикою, вибором `gemini-3.5-flash-lite` / `gemini-helium`, кнопкою зліва та генерацією медіа `GIF 2×2` / `Відео 4с`), **v1.6** (View/Edit режими, мапа м'язів тренувань/програм, розвантаження кнопок сесій, нічні/минулі тренування до 05:00, Hero-картка дня), **v1.7** (UX-пакет: заміна вправи `⇄`, міні-бар активного тренування, пульсуюча іконка тренера, countdown-таймер вправ на час, drag-таймер відпочинку, виправлене `↺ Підставити`, `ToastViewport`/`confirmAction`, список виконаних тренувань у «Статистиці») та **v1.8** (редизайн фронтенду Pure Monochrome: `@theme` токени, `IBM Plex Sans`/`Mono`, `lucide-react`, 0 legacy-кольорів та UI-емодзі, `unslop` Polish Pass, жива перевірка `390×844`) **повністю реалізовані й перевірені**.

### Наступний розвиток ШІ-помічника (після тестування v1.5 з реальним `GEMINI_API_KEY`)
- Порівняти на реальних запитах швидкість/якість `gemini-3.5-flash-lite` vs `gemini-helium` і `GIF 2×2` vs `Відео 4с`, залишити оптимальні дефолти.
- Голосові команди напряму в Telegram-бот (через існуючий `/api/ai/*` пайплайн).

### Інші відкриті задачі з backlog
1. **Наповнити базову бібліотеку системних вправ** (`is_system = true`) вже з новою 44-вузловою схемою м'язів, `role`, `activation_weight`, `tracking_type` та `details`.
2. **Мобільне QA у Telegram:** перевірити реальний WebView (iOS/Android) — клавіатура `--kb-inset` після `repositionInputs={false}`, `expandable` малі вікна, `data-vaul-no-drag` у шторках, свайп `MediaLightboxModal`, `AddSetDragBar`, drag на `RestTimer`, live WebSocket між тренером та учнем.
3. **Технічні покращення:** замінити `datetime.utcnow()` на `datetime.now(timezone.utc)`; для продакшену — S3 / Cloudflare R2 реалізація `StorageService`, HTTPS/домен, вимкнути `DEV_AUTH_BYPASS` та `--reload` у `backend`.

---

## 9. Правила роботи для AI-асистента у цьому репозиторії

- Усі зміни схеми БД робити **виключно через Alembic-міграції** (`backend/alembic/versions/`), без `Base.metadata.create_all` чи сирих `ALTER TABLE` у `main.py`.
- **Не дублювати ORM-моделі в `bot/main.py`** — бот спілкується з бекендом тільки через `/api/internal/bot/*`.
- Зберігати строгу типізацію в `frontend/src/types.ts` та інвалідацію кешів `TanStack Query` після мутацій.
- Перевіряти зміни командами `docker compose exec -T backend pytest -v` та `npm --prefix frontend run build`.
- Покривати нову критичну бізнес-логіку тестами в `backend/tests/`.
