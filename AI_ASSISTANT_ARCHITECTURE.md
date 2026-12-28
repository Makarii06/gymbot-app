# Схема та архітектура ШІ-помічника GymBot (v1.5.1)

Документ описує актуальний принцип роботи ШІ-помічника в GymBot: **Draft Workspace** (один запит → ланцюжок видимих чернеток без прихованих записів у БД), голосовий ввід (`gemini-transcribe-1`), вибір текстової моделі (`gemini-3.5-flash-lite` / `gemini-helium`) та генерацію медіа техніки виконання вправ (`GIF 2×2` / `Відео 4с`).

> **Ключовий принцип:** ШІ **ніколи не записує дані в PostgreSQL напряму**. Усі створення та редагування потрапляють у віртуальні чернетки (`AiWorkspaceDraftItem`), які користувач бачить, редагує і підтверджує вручну у `AiWorkspaceModal`.

---

## 1. Загальна архітектура

```mermaid
flowchart TD
    FAB["Плаваюча кнопка (bottom-24 left-4)"] --> Overlay["Затемнений оверлей вводу"]
    FAB -. "ховається при [data-modal-layer]" .-> ModalGuard["Будь-яка відкрита модалка або шторка"]

    Overlay --> ModelPick["Вибір моделі: gemini-3.5-flash-lite або gemini-helium"]
    Overlay --> Mic["Голос (MediaRecorder)"]
    Mic --> Transcribe["POST /api/ai/transcribe"]
    Transcribe --> STT["gemini-transcribe-1 (v1beta, mode smart, custom_vocabulary)"]
    STT --> Overlay

    Overlay --> WorkspaceAPI["POST /api/ai/workspace (text, model, today, current_drafts)"]
    WorkspaceAPI --> Prefetch["Upfront Pre-fetch (user_id, учні, до 250 вправ, 31 м'яз, current_drafts)"]
    Prefetch --> AgentLoop["Цикл Function Calling (run_ai_workspace, до 12 кроків)"]

    AgentLoop --> ReadTools["Read-only інструменти (get_planning_context, get_workout_day_details, статистика)"]
    AgentLoop --> DraftTools["Draft-інструменти (draft_* та remove_draft у пам'яті)"]
    ReadTools --> AgentLoop
    DraftTools --> AgentLoop

    AgentLoop --> TopoSort["Заповнення depends_on + топологічне сортування"]
    TopoSort --> WSModal["AiWorkspaceModal (вкладки чернеток + Q&A відповідь)"]

    WSModal -- "Уточнити / запитати (current_drafts)" --> WorkspaceAPI
    WSModal -- "Зберегти по черзі або Зберегти все" --> Persist["Атомарне збереження в PostgreSQL"]

    Persist --> SaveEx["POST /api/exercises/ або PUT /api/exercises/{id}"]
    Persist --> SaveTpl["POST /api/workout-days/from-draft"]
    Persist --> SaveProg["POST /api/programs/from-draft (повертає day_id_map)"]
    Persist --> SaveSess["POST /api/sessions/from-draft"]
```

---

## 2. Послідовність виконання запиту

Приклад: тренер просить *"Створи вправу болгарські випади і заплануй для Івана день ніг з його програми на завтра, додавши її"*.

```mermaid
sequenceDiagram
    actor Coach as Тренер
    participant UI as Frontend (AiAssistantLauncher / AiWorkspaceModal)
    participant API as Backend (run_ai_workspace)
    participant DB as PostgreSQL
    participant LLM as Gemini API (Interactions)

    Coach->>UI: Текст або голосовий запит
    UI->>API: POST /api/ai/workspace (text, model, today)
    API->>DB: Upfront Pre-fetch (учні, до 250 вправ, 31 листок м'язів)
    API->>LLM: Turn 1 (system_instruction + tools + запит)

    LLM-->>API: function_call: get_planning_context(target_student_id)
    API->>DB: Останні 5 сесій учня (без cutoff) + програми учня і тренера
    API->>LLM: Turn 2 (function_result + previous_interaction_id)

    LLM-->>API: function_call: get_workout_day_details(workout_day_id)
    API->>DB: Вправи і підходи обраного дня програми
    API->>LLM: Turn 3 (function_result + previous_interaction_id)

    LLM-->>API: function_call: draft_create_exercise(temp_id="ex_1")
    Note over API: Пише лише в пам'ять drafts["ex_1"], без тегів, 0 записів у БД
    API->>LLM: Turn 4 (status drafted, ref "draft:ex_1")

    LLM-->>API: function_call: draft_plan_session(temp_id="sess_1", exercise_ref="draft:ex_1")
    Note over API: Гідратує вправи та last_sets, додає "ex_1" в depends_on
    API->>LLM: Turn 5 (status drafted, ref "draft:sess_1")

    LLM-->>API: Текстовий підсумок українською (без function_call)
    API-->>UI: AiWorkspaceResponse (answer_text, model_used, sorted items)
    UI-->>Coach: Відкривається AiWorkspaceModal із 2 вкладками (Вправа + Тренування)

    Coach->>UI: Переглядає, редагує, тисне "Зберегти все (2)"
    UI->>API: 1) POST /api/exercises/ (повертає реальний id)
    UI->>API: 2) POST /api/sessions/from-draft (підміняє draft:ex_1 на реальний id)
    API->>DB: Запис у БД в транзакціях + опціональне сповіщення учня в Telegram
```

> **Особливість Interactions API:** параметри `tools` і `system_instruction` є *interaction-scoped*, тому бекенд передає їх на кожному кроці циклу разом із `previous_interaction_id`. Застарілі параметри `temperature`, `top_p`, `top_k` **не використовуються**.

---

## 3. Upfront Pre-fetch та 3-крокова схема роботи

### Що передається моделі одразу до 1-го кроку (`_build_workspace_prefetch_context`)
| Блок у `system_instruction` | Що містить | Навіщо |
| :--- | :--- | :--- |
| **Хто звертається** | `user_id`, `full_name`, `@username`, роль (`Тренер` / `Атлет`), поточна дата та день тижня українською | Щоб модель чітко відрізняла запити «для себе» (`assign_to_student_id` = порожньо / `null`) від запитів «для учня» |
| **Активні учні** (лише для тренера) | `student_id`, `full_name`, `@username`, приватний `trainer_note` (до 120 символів) | Модель одразу знає точні ID учнів без зайвих викликів і враховує травми/обмеження |
| **Каталог доступних вправ** | Особисті та системні неархівовані вправи (до 250): `id`, `name`, `tracking_type`, короткий `description` (до 60 символів) | Зменшує кількість зайвих пошуків і запобігає створенню дублікатів |
| **31 листкова група м'язів** | Усі 31 листок у форматі `slug(Назва)`, згруповані за `body_region` (`upper`, `lower`, `core`) | Дозволяє одразу точно підібрати 2–5 реальних `slug` без окремого запиту |
| **Відкриті `current_drafts`** | Компактний JSON усіх незбережених чернеток (включно з `assign_to_student_id`, `assign_to_student_name`, `planned_date`, `description`, `source_workout_day_id`/`ref`, вправами й підходами) | При follow-up уточненнях модель бачить усі поля й не скидає призначення чи дату |

### 3 кроки роботи агента
1. **Аналіз:** модель розбирає запит разом із переданим стартовим контекстом і відкритими чернетками.
2. **Дочитування контексту планування:** якщо запит стосується планування чи зміни тренування/програми, модель на першому кроці викликає `get_planning_context(target_student_id?)`, а за потреби конкретного шаблону — `get_workout_day_details(workout_day_id)`.
3. **Формування чернеток і відповіді:** модель створює відсутні вправи через `draft_create_exercise`, потім збирає шаблон/програму/тренування з посиланнями `draft:<temp_id>` та повертає коротку відповідь українською (1–4 речення). Якщо запит суто аналітичний — повертає текстову відповідь без чернеток.

---

## 4. Інструменти агента (Function Calling)

### Read-only інструменти
| Інструмент | Доступ | Що повертає та особливості |
| :--- | :--- | :--- |
| `get_planning_context(target_student_id?)` | Усі (для учня — лише тренер) | Єдиний інструмент перед плануванням. Для себе: останні 5 тренувань + власні програми/шаблони. Для учня: `trainer_note`, **останні 5 тренувань учня незалежно від `can_view_history_after`**, персональні програми учня + `next_program_day` + загальні програми/шаблони тренера. |
| `get_workout_day_details(workout_day_id)` | Власник | Повний склад дня програми або шаблону (вправи, нотатки, підходи, ваги, повтори, `RPE`). |
| `get_program_details(program_id)` | Власник | Усі дні програми разом із вправами та підходами. |
| `get_exercise_details(exercise_id)` | Особиста або системна | Деталі, `tracking_type`, м'язи, теги, нотатка, прапорець `can_edit`. |
| `search_exercises(query?)` | Особисті та системні | Пошук за назвою/описом (із fallback на топ-80 для матчингу синонімів). |
| `list_my_programs_and_templates()` | Власник | Список програм із днями та окремих шаблонів Галереї (`program_id IS NULL`). |
| `list_muscle_groups()` / `list_tags()` | Усі | 31 листок м'язів / доступні системні та користувацькі теги. |
| `get_recent_sessions(student_id?, limit?)` | Власник або тренер | Останні `1..5` сесій із `planned_*`/`actual_*` та фідбеком (для учня враховує `can_view_history_after`). |
| `list_my_students()` / `get_student_planning_context(student_id)` | Лише тренер | Допоміжні/legacy інструменти списку учнів та контексту (для учня враховує `can_view_history_after`). |
| `get_muscle_load_stats(days?, student_id?, mode?)` | Власник або тренер | Q&A-статистика навантаження по 7 L1-групах + топ-листки (правило `MAX` на підхід, **поважає `can_view_history_after`**). |
| `get_exercise_history_stats(exercise_id, student_id?)` | Власник або тренер | KPI (макс. вага, 1RM, тоннаж) та останні 10 сесій (**поважає `can_view_history_after`**). |

### Нетермінальні Draft-інструменти (пишуть лише у віртуальний словник `drafts`)
| Інструмент | Призначення |
| :--- | :--- |
| `draft_create_exercise` | Чернетка нової вправи (`temp_id` → `draft:<temp_id>`). **Теги завжди порожні (`[]`)**. |
| `draft_update_exercise` | Чернетка редагування існуючої власної вправи (непередані поля наслідуються з БД). |
| `draft_create_workout_day` / `draft_update_workout_day` | Чернетка нового або оновленого шаблону тренування (Галерея). |
| `draft_create_program` / `draft_update_program` | Чернетка нової або оновленої багатоденної програми (кожен день може мати `temp_id` для посилань). |
| `draft_plan_session` | Чернетка запланованого тренування собі або учню; гідратує повні вправи та `last_sets`. |
| `remove_draft` | Видаляє чернетку з поточного Workspace за `temp_id`. |

---

## 5. Залежності, захисні механізми та бізнес-правила

### Система посилань `draft:<temp_id>` і порядок збереження
- Кожна чернетка отримує стабільний `temp_id` (наприклад `ex_1`, `prog_1`, `day_1`, `sess_1`).
- Програми, шаблони й тренування можуть посилатися на ще не створені вправи через `exercise_ref: "draft:ex_1"`, а сесія — на ще не створений день програми через `source_workout_day_ref: "draft:day_1"`.
- Після завершення циклу функція `_compute_dependencies_and_sort`:
  1. Заповнює `depends_on` для кожної чернетки (враховуючи зв'язок `day_temp_id -> program_temp_id`).
  2. Виконує топологічне сортування у порядку: `exercise_* → workout_day_* → program_* → session_plan`.
- У `AiWorkspaceModal` при натисканні **«✓ Зберегти»** (на конкретній чернетці) або **«✓ Зберегти все (N)»**:
  - Залежності автоматично зберігаються першими (`persistSingleItem` рекурсивно).
  - Реальні ID з відповідей бекенду (`saved.id`, `day_id_map`) підставляються замість `draft:<temp_id>` у наступні запити.

### Ключові захисти та правила
1. **Подвійний захист від прихованих нових вправ:**
   - На рівні схеми: у `draft_plan_session.exercises[]` прибрано поле `new_exercise` — дозволені лише `exercise_id` або `exercise_ref`.
   - На рівні коду (`_auto_promote_inline_exercise`): якщо модель усе ж передасть `new_exercise` інлайново (у сесії, шаблоні або програмі), бекенд автоматично створить **окрему видиму вкладку `exercise_create`**, прибере теги та підставить `exercise_ref="draft:..."`.
2. **Збереження отримувача при follow-up уточненнях:**
   - У `draft_plan_session` та `draft_create_program`/`draft_update_program`, якщо чернетка з таким `temp_id` уже є і ключ `"assign_to_student_id"` **не передано** явно — попередній учень зберігається автоматично.
   - Аналогічно у `draft_plan_session` зберігаються `planned_date`, `description`, `rest_duration_seconds`, `source_workout_day_id` та `source_workout_day_ref`.
3. **Жорсткі правила для нових вправ (`draft_create_exercise`):**
   - `muscles`: усі анатомічно доречні листкові м'язи (зазвичай 2–5: `primary 0.85–1.00`, `secondary 0.40–0.65`, `stabilizer 0.20–0.35`).
   - `description`: 3–7 слів українською; для конкретної варіації першим ділом вказується особливість (кут лавки, тип ручки, хват, акцент).
   - `details`: стисла структурована техніка виконання (вихідне положення, рух, дихання, типові помилки).
   - `tag_names`: примусово `[]` (без автоматичних тегів).
4. **Правила для планування тренувань:**
   - Повтори й ваги підбираються на основі програми або минулих тренувань цільового користувача.
   - У робочих підходах вимагається вказувати `planned_rpe` (орієнтир важкості, напр. `7–8.5`, особливо коли немає попередніх тренувань або невідомі ваги).
5. **Ізоляція прав (IDOR):**
   - Атлет не отримує інструментів `list_my_students` і `get_student_planning_context`, а будь-яка спроба передати чужий `student_id` у `get_planning_context`, `get_recent_sessions`, `get_muscle_load_stats`, `get_exercise_history_stats` або `draft_plan_session` відхиляється.
   - Усі `from-draft` ендпоінти додатково перевіряють права власності та активний `TrainerRelationship` при записі в БД.

---

## 6. Голосовий ввід та генерація медіа техніки вправи

```mermaid
flowchart LR
    subgraph VoiceFlow["Голосовий ввід (STT)"]
        Rec["MediaRecorder (webm/mp4/ogg)"] --> EpSTT["POST /api/ai/transcribe (до 15 МБ)"]
        EpSTT --> Vocab["custom_vocabulary (до 150 термінів: фітнес + учні + вправи)"]
        Vocab --> ModSTT["gemini-transcribe-1 (v1beta, mode smart)"]
        ModSTT --> TextBox["Текст у полі вводу"]
    end

    subgraph MediaFlow["Генерація техніки вправи"]
        Btn["ExerciseMediaGenerator (name, description, details, primary_muscles)"] --> Mode{"Вибір режиму"}
        Mode -- "gif_2x2" --> ImgMod["gemini-nano-banana-2.1 (2x2 сітка, 1:1, 1K)"]
        ImgMod --> Pillow["Pillow: нарізка 4 кадрів (відступ 2.5%, 480x480) -> ping-pong GIF (6 кадрів)"]
        Pillow --> Preview["Прев'ю + pendingMedia або upload"]

        Mode -- "video_omni" --> VidMod["gemini-omni-1.2-flash (16:9, 720p, 4с MP4)"]
        VidMod --> Preview
    end
```

- **Чому `mode="smart"` без діаризації:** `gemini-transcribe-1` автоматично прибирає слова-паразити й виправляє обмовки; API забороняє комбінувати `custom_vocabulary` з `diarization_mode` або `timestamp_granularities`, тому вони не передаються.
- **Чому `2×2` сітка для GIF:** один запит до `gemini-nano-banana-2.1` гарантує однакового персонажа, освітлення й ракурс камери в усіх 4 фазах руху, коштує в 4 рази дешевше та працює швидше за 4 окремі генерації.
- **Таймаут для відео:** у `nginx/nginx.conf` для `location /api` налаштовано `proxy_read_timeout 300s`, а клієнт `genai` для `video_omni` створюється з таймаутом `300_000` мс.
- **Безпечне збереження:** згенероване медіа при створенні нової вправи потрапляє у локальний `pendingMedia` (або `pendingMediaByTempId` у `AiWorkspaceModal`) і завантажується на сервер лише після натискання **«✓ Зберегти»**.

---

## 7. Моделі, змінні `.env` та карта файлів

### Змінні оточення (`backend/app/config.py` / `docker-compose.yml`)
| Змінна | Значення за замовчуванням | Роль |
| :--- | :--- | :--- |
| `GEMINI_API_KEY` | `""` (обов'язкова у `.env`) | Ключ доступу до Gemini API |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Дефолтна текстова модель (у UI перемикається між `gemini-3.5-flash-lite` та `gemini-helium`, вибір зберігається в `localStorage: gymbot_ai_model`) |
| `GEMINI_TRANSCRIBE_MODEL` | `gemini-transcribe-1` | Розпізнавання голосу (STT, `v1beta`) |
| `GEMINI_IMAGE_MODEL` | `gemini-nano-banana-2.1` | Генерація `2×2` сітки для GIF |
| `GEMINI_VIDEO_MODEL` | `gemini-omni-1.2-flash` | Генерація 4-секундного відео MP4 |

### Ключові файли проєкту
| Файл | Роль |
| :--- | :--- |
| [backend/app/services/ai_assistant.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/services/ai_assistant.py) | `transcribe_audio`, `run_ai_workspace` (v1.5.1), `run_ai_command` (legacy v1.4), upfront pre-fetch, read-only та draft-інструменти, auto-promote |
| [backend/app/services/ai_media.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/services/ai_media.py) | `generate_exercise_media` (`gif_2x2` + `Pillow`, `video_omni`) |
| [backend/app/api/ai.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/api/ai.py) | Ендпоінти `/api/ai/transcribe`, `/api/ai/command`, `/api/ai/workspace`, `/api/ai/generate-exercise-media` |
| [backend/app/api/sessions.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/api/sessions.py) | Атомарний `POST /api/sessions/from-draft` |
| [backend/app/api/workout_days.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/api/workout_days.py) | Атомарний `POST /api/workout-days/from-draft` |
| [backend/app/api/programs.py](file:///c:/Projects/Project1/gym_bot-app/backend/app/api/programs.py) | Атомарний `POST /api/programs/from-draft` (із `day_id_map`) |
| [backend/tests/test_ai_assistant.py](file:///c:/Projects/Project1/gym_bot-app/backend/tests/test_ai_assistant.py) | 14 юніт-тестів ШІ-логіки (з замоканим `google-genai` клієнтом) |
| [frontend/src/components/ai/AiAssistantLauncher.tsx](file:///c:/Projects/Project1/gym_bot-app/frontend/src/components/ai/AiAssistantLauncher.tsx) | Плаваюча кнопка `✨` (зліва внизу), автоприховування, затемнений оверлей, голос, вибір моделі |
| [frontend/src/components/ai/AiWorkspaceModal.tsx](file:///c:/Projects/Project1/gym_bot-app/frontend/src/components/ai/AiWorkspaceModal.tsx) | Повноекранне ШІ-середовище: вкладки чернеток, двотабовий редактор вправи з повзунками м'язів, редактори шаблонів/програм/сесій, «✓ Зберегти все», уточнення |
| [frontend/src/components/ai/DraftExerciseCard.tsx](file:///c:/Projects/Project1/gym_bot-app/frontend/src/components/ai/DraftExerciseCard.tsx) | Спільна картка вправи у стилі `SessionDetailModal` (`ColumnConfigButton`, `SetIndexBadge`, `AddSetDragBar`, `last_sets` + `↺ Підставити`, drag-reorder) |
| [frontend/src/components/ai/ExerciseMediaGenerator.tsx](file:///c:/Projects/Project1/gym_bot-app/frontend/src/components/ai/ExerciseMediaGenerator.tsx) | Перемикач `GIF (2×2 · Nano Banana)` / `Відео (4с · Omni Flash)` та прев'ю перед додаванням |
| [frontend/src/components/modals/ExerciseFormModal.tsx](file:///c:/Projects/Project1/gym_bot-app/frontend/src/components/modals/ExerciseFormModal.tsx) | Інтеграція `ExerciseMediaGenerator` та підтримка `initialDraft` |
