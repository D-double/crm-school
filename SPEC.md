# SPEC — CRM учебного центра

Версия 1.0 · 2026-12-16
Что и зачем — в [PRD.md](PRD.md), внешний вид — в [DESIGN.md](DESIGN.md).
Схема базы и потоки данных — [docs/crm-er-diagram.png](docs/crm-er-diagram.png) и [docs/crm-data-flow-diagram.png](docs/crm-data-flow-diagram.png). Этот документ им следует; отступления перечислены в разделе 2.4.

---

## 1. Архитектура монорепозитория

```
crm-school/
├─ apps/
│  ├─ web/        Next.js (App Router): CRM-интерфейс, публичный сайт с RAG-чатом, MCP-сервер (`/mcp`)
│  └─ api/        Nest.js: REST API, вход, роли, бизнес-правила, ИИ, Telegram-вебхук
├─ packages/
│  ├─ db/         Drizzle: схема, SQL-миграции, сид с вымышленными данными
│  └─ shared/     Роли, enum'ы, zod-схемы DTO, общие типы
├─ docs/          Диаграммы
├─ .env.example
└─ pnpm-workspace.yaml
```

**Поток запроса (процесс 1 на схеме потоков данных):** все входы — веб, ИИ-ассистент, MCP, Telegram — проходят через `apps/api`. Там guard определяет пользователя и роль, а сервисы фильтруют данные по владельцу. Веб никогда не ходит в базу напрямую.

| Вход | Как определяется пользователь |
|---|---|
| Веб (CRM) | JWT в httpOnly-cookie `session` |
| MCP-сервер | `Authorization: Bearer <api_token>` → хеш сравнивается с `api_tokens.token_hash` → `users` |
| Telegram-бот | `telegram_chat_id` → `parents` → один студент |
| Чат на сайте | Аноним. Доступ только к RAG по `documents`, ни к одной таблице CRM |

**Технологии:**
- pnpm workspaces (скрипты в корневом `package.json`), TypeScript 5.9 strict. Пакеты `packages/*` собираются в `dist` (CommonJS) до запуска приложений.
- `apps/web`: Next.js, Tailwind CSS, shadcn/ui, TanStack Table, React Hook Form + zod, Recharts.
- `apps/api`: Nest.js 11 (CommonJS; Nest 12 вышел только в ESM и пока неудобен для тестов на Jest), Drizzle ORM, драйвер `pg` (node-postgres) с pooled-строкой Neon, argon2id (`@node-rs/argon2`) для хешей, `@nestjs/jwt`, `@nestjs/throttler`, Jest + supertest.
- `apps/web`: Next.js 16. Защита страниц по ролям — в `proxy.ts` (в Next 16 так называется бывший middleware).
- Файлы (документы для RAG): **Neon Object Storage**, приватный бакет `uploads` (объявлен в `neon.ts`). S3-совместимый, ветвится вместе с базой. Доступ через AWS S3 SDK, скачивание — по временной подписанной ссылке на 5 минут. В `documents.source_file` хранится ключ объекта.
- ИИ-ассистент в CRM: Google Gemini (`@google/genai`) с вызовом функций, те же модели, что у чата на сайте.
- RAG (чат на сайте): **Google Gemini** через SDK `@google/genai`, один ключ `GEMINI_API_KEY`.
  - Ответы: `gemini-3.8-flash`, при недоступности автоматически `gemini-3.5-flash-lite` (раздел 8).
  - Эмбеддинги: `gemini-embedding-2` с `outputDimensionality: 1536`. Это совпадает с `vector(1536)` в ER-схеме и входит в рекомендованные Google значения (768 / 1536 / 3072). Для этой модели Google сам нормализует векторы нестандартной длины, ручная нормализация не нужна.
  - Источник: официальная документация https://aistudio.google.com/docs/embeddings.
- Чтобы cookie не была кросс-доменной, web проксирует `/api/*` в API через `rewrites` в `next.config`. Браузер видит один домен.

**Модули Nest (`apps/api/src`):** `auth`, `users`, `leads`, `students`, `parents`, `courses`, `rooms`, `groups`, `schedule`, `lessons`, `attendance`, `billing` (charges, payments, balance), `dashboard`, `documents` (загрузка и индексация), `rag`, `assistant`, `mcp-tokens`, `telegram`, `common` (guards, декораторы, фильтры ошибок).

---

## 2. База данных (по ER-схеме)

Postgres на Neon. Расширения: `pgcrypto` (`gen_random_uuid()`), `vector`, `btree_gist`. Все `id` имеют тип `uuid`.

### 2.1 Таблицы

**Доступ и пользователи**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `users` | email, password_hash, full_name, phone, role `user_role(admin, manager, teacher, student)`, is_active, created_at | email UQ |
| `api_tokens` | user_id, name, token_hash, expires_at, last_used_at | user_id → users; token_hash UQ |

**Продажи**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `leads` | full_name, phone, source, course_id, manager_id, status `lead_status(new, contacted, trial, paid)`, trial_lesson_at, comment, created_at | course_id → courses (0..1); manager_id → users (0..1) |
| `lead_status_history` | lead_id, from_status, to_status, changed_by, changed_at | lead_id → leads; changed_by → users |

**Студенты и родители**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `students` | user_id, lead_id, full_name, phone, birth_date, status `student_status(active, paused, left)`, created_at | user_id → users UQ (связь 1:1, может быть пусто — студент без входа); lead_id → leads UQ, может быть пусто |
| `parents` | student_id, full_name, phone, telegram_chat_id, link_code | student_id → students; telegram_chat_id UQ; link_code UQ |

**Курсы, группы, расписание**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `courses` | name, description, level, price_month, is_active | — |
| `rooms` | name, capacity, is_active | name UQ |
| `groups` | name, course_id, teacher_id, start_date, end_date, max_students, status `group_status(planned, active, finished)` | course_id → courses; teacher_id → users (role = teacher) |
| `group_students` | group_id, student_id, joined_at, left_at | UQ(group_id, student_id) |
| `schedule_slots` | group_id, room_id, weekday smallint 1–7, start_time, end_time | CHECK end_time > start_time |
| `lessons` | group_id, room_id, starts_at, ends_at, topic, status `lesson_status(planned, done, cancelled)` | EXCLUDE по аудитории и времени (раздел 5) |
| `attendance` | lesson_id, student_id, status `attendance_status(present, absent, late, excused)`, marked_by, marked_at | UQ(lesson_id, student_id) |

**Деньги**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `charges` | enrollment_id, period (date, первое число месяца), amount, created_at | enrollment_id → group_students |
| `payments` | student_id, amount, paid_at, method `payment_method(cash, card, transfer)`, accepted_by, comment | accepted_by → users; CHECK amount > 0 |
| `v_student_balance` (VIEW) | student_id, charged, paid, debt | см. раздел 4 |

**ИИ и RAG**
| Таблица | Поля | Ключи и ограничения |
|---|---|---|
| `documents` | course_id (пусто = общий документ), title, source_file, uploaded_by, created_at | course_id → courses (0..1) |
| `document_chunks` | document_id, chunk_index, content, embedding vector(1536), metadata jsonb | document_id → documents ON DELETE CASCADE; HNSW-индекс `vector_cosine_ops` |
| `ai_messages` | user_id (пусто = сайт), channel `ai_channel(crm, site, telegram, mcp)`, session_id uuid, role `ai_role(user, assistant)`, content, sources jsonb, created_at | индекс (session_id, created_at) |

### 2.2 Связи (кратко)

- `users 1 — 0..1 students`, `users 1 — N api_tokens`, `users 1 — N groups` (преподаватель), `users 0..1 — N leads` (менеджер).
- `leads 1 — N lead_status_history`, `leads 0..1 — 0..1 students`.
- `courses 1 — N groups`, `courses 0..1 — N leads`, `courses 0..1 — N documents`.
- `groups 1 — N group_students`, `groups 1 — N schedule_slots`, `groups 1 — N lessons`.
- `students 1 — N group_students`, `students 1 — N payments`, `students 1 — N attendance`, `students 1 — N parents`.
- `group_students 1 — N charges`.
- `rooms 1 — N schedule_slots`, `rooms 1 — N lessons`.
- `lessons 1 — N attendance`.
- `documents 1 — N document_chunks`.
- Поля `*_by` и `ai_messages.user_id` ссылаются на `users.id`.

### 2.3 Индексы

`leads(status)`, `leads(manager_id)`, `groups(teacher_id)`, `lessons(group_id, starts_at)`, `attendance(student_id)`, `payments(student_id, paid_at)`, `charges(enrollment_id, period)`, `group_students(student_id)`.

### 2.4 Дополнения к ER-схеме

Это ограничения, которые не меняют таблицы и связи, но защищают данные:
1. `UQ(charges.enrollment_id, period)` — одно начисление за месяц на одно зачисление, чтобы повторный запуск не задвоил долг.
2. `CHECK` на суммы (> 0), на время (`ends_at > starts_at`) и на `weekday BETWEEN 1 AND 7`.
3. EXCLUDE на `lessons` не учитывает отменённые уроки (`WHERE status <> 'cancelled'`), чтобы отменённый урок не блокировал аудиторию.
4. Второй EXCLUDE на `lessons` (`lessons_room_gap`): между уроками **разных групп** в одной аудитории не меньше 15 минут. Своя группа может заниматься подряд.
5. `CHECK` на длину занятия: не меньше 30 минут в `schedule_slots` и `lessons`.

Расширения, EXCLUDE-ограничение, VIEW и HNSW-индекс пишутся вручную в SQL-миграции: Drizzle генерирует только таблицы.

---

## 3. Страницы по ролям (`apps/web`)

Публичные страницы:
- `/` — лендинг с курсами из `courses` и чатом на сайте (RAG).
- `/login` — вход.

CRM (`/app/*`, доступна после входа). Меню строится по роли, но права всё равно проверяет API.

| Страница | Админ | Менеджер | Преподаватель | Студент |
|---|:-:|:-:|:-:|:-:|
| `/app` — дашборд (цифры и графики) | ✅ | — | — | — |
| `/app/leads` — канбан и таблица лидов, карточка, история этапов | ✅ | ✅ | — | — |
| `/app/students` — список, карточка: группы, посещаемость, баланс, родители | ✅ | ✅ | — | — |
| `/app/payments` — оплаты, начисления, должники | ✅ | ✅ | — | — |
| `/app/courses` — курсы | ✅ | 👁 | — | — |
| `/app/rooms` — аудитории | ✅ | 👁 | — | — |
| `/app/groups` — группы, состав, шаблон расписания | ✅ | 👁 + зачисление | свои 👁 | — |
| `/app/schedule` — календарь уроков (неделя) | ✅ | 👁 | свои | — |
| `/app/lessons/[id]` — урок и отметка посещаемости | ✅ | 👁 | свои ✏️ | — |
| `/app/attendance` — отчёт о посещаемости группы за период. Процент = (был + опоздал) / отмеченные уроки | ✅ | — | — | — |
| `/app/users` — пользователи: создание сотрудников, блокировка, сброс пароля | ✅ | — | — | — |
| `/app/documents` — документы для RAG, загрузка | ✅ | — | — | — |
| `/app/settings` — настройки: выдача и отзыв MCP-токенов | ✅ | — | — | — |
| `/app/me` — моё расписание, посещаемость, начисления, оплаты, долг | — | — | — | ✅ |
| Панель ИИ-ассистента (на всех страницах `/app`) | ✅ | ✅ | ✅ | ✅ |

👁 — только просмотр, ✏️ — редактирование.

---

## 4. Как считается долг

Долг никогда не вводят руками и не хранят. Его считает представление `v_student_balance`:

```sql
CREATE VIEW v_student_balance AS
SELECT s.id AS student_id,
       COALESCE(c.charged, 0)                      AS charged,
       COALESCE(p.paid, 0)                         AS paid,
       COALESCE(c.charged, 0) - COALESCE(p.paid, 0) AS debt
FROM students s
LEFT JOIN (SELECT gs.student_id, SUM(ch.amount) AS charged
           FROM charges ch JOIN group_students gs ON gs.id = ch.enrollment_id
           GROUP BY gs.student_id) c ON c.student_id = s.id
LEFT JOIN (SELECT student_id, SUM(amount) AS paid
           FROM payments GROUP BY student_id) p ON p.student_id = s.id;
```

Суммы считаются в подзапросах до JOIN, иначе оплаты умножились бы на количество начислений.

- **Начисления создаются сами.** API при запуске и затем раз в час досоздаёт недостающие начисления по текущий месяц включительно (в том числе пропущенные прошлые месяцы); при превращении лида в студента первый месяц начисляется сразу. Кнопка «Начислить за месяц» у админа и менеджера делает то же для выбранного месяца, будущие месяцы — 400. Общий код — `chargeMonths` в `packages/db/src/billing.ts`.
- **Кому начисляется.** Для каждого зачисления, активного в этом месяце (`joined_at` ≤ конец месяца и (`left_at` пусто или `left_at` ≥ начало месяца)), группа в этом месяце идёт (`start_date`…`end_date`) и не в статусе `finished`, студент не в статусе `left`, создаётся `charges` с суммой `courses.price_month`. Повторный запуск ничего не дублирует: `ON CONFLICT DO NOTHING` по UQ из раздела 2.4. Новая цена курса действует только на новые начисления. Неполные месяцы не пересчитываются — это упрощение MVP.
- **На Vercel** API не работает постоянно, поэтому вместо часового таймера Vercel Cron раз в сутки (00:30 по Ташкенту) вызывает `GET /cron/charges` с секретом `CRON_SECRET`.
- **Оплаты.** Менеджер вносит `payments`: студент, сумма, дата (не в будущем), способ, комментарий; `accepted_by` = текущий пользователь. Оплата относится к студенту, а не к группе, поэтому в фильтре должников по группе показан весь долг студента.
- `debt > 0` — студент должен, `debt < 0` — переплата (аванс), `debt = 0` — расчёт закрыт.
- Ошибочную оплату или начисление может удалить только админ, с обязательным комментарием в логе действий (пока не реализовано: таблицы лога нет в ER-схеме).
- Деньги хранятся как `numeric(12,2)`, в коде — строкой или decimal, без float.

---

## 5. Как не допускается двойная бронь аудитории

Защита в три слоя. Главный — база: даже при одновременных запросах или ошибке в коде двойная бронь невозможна.

1. **База (главный слой):**
   ```sql
   ALTER TABLE lessons ADD CONSTRAINT lessons_room_no_overlap
     EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, ends_at, '[)') WITH &&)
     WHERE (status <> 'cancelled');
   ```
   Диапазон `[)`: два занятия одной группы 10:00–11:00 и 11:00–12:00 не конфликтуют.

   Перерыв 15 минут между разными группами держит второе ограничение: конец урока продлевается на 15 минут, `group_id WITH <>` пропускает уроки своей группы.
   ```sql
   ALTER TABLE lessons ADD CONSTRAINT lessons_room_gap
     EXCLUDE USING gist (room_id WITH =, group_id WITH <>,
       tsrange(starts_at AT TIME ZONE 'UTC', (ends_at AT TIME ZONE 'UTC') + interval '15 minutes', '[)') WITH &&)
     WHERE (status <> 'cancelled');
   ```
   Те же числа в коде — `ROOM_GAP_MINUTES` и `MIN_LESSON_MINUTES` в `packages/shared/src/schedule.ts`.
2. **API:** перед вставкой сервис проверяет пересечения и возвращает понятную ошибку `409 Conflict`: «Аудитория 204 занята: группа "Python-1", 12.01 10:00–11:30». Если гонку всё же поймала база (код ошибки Postgres `23P01`), фильтр ошибок превращает её в тот же 409.
3. **UI:** при выборе аудитории и времени показываются занятые слоты, чтобы не довести до ошибки.

**Генерация уроков из шаблона.** `POST /groups/:id/lessons/generate` проходит по `schedule_slots` от `start_date` до `end_date` и создаёт уроки в одной транзакции. Если хоть один урок конфликтует, ничего не создаётся, а в ответе приходит список всех конфликтов. Время хранится в `timestamptz`, часовой пояс центра задаётся через `APP_TIMEZONE` (по умолчанию `Asia/Tashkent`).

**Сохранение шаблона.** При сохранении `schedule_slots` API заранее проверяет, нет ли пересечения с другими слотами той же аудитории в тот же день недели и в пересекающиеся даты групп. Это даёт раннее предупреждение, а гарантию всё равно даёт ограничение на `lessons`.

---

## 6. API и правила доступа

REST, префикс `/api`, JSON, ошибки на русском в формате `{ "message", "code" }`. Входные данные проверяются zod-схемами из `packages/shared`.

### 6.1 Как устроена проверка

- `AuthGuard` (сессия, а на эндпоинтах с `@TokenAccess()` — MCP-токен) кладёт в запрос `user { id, role, studentId? }`.
- `@Roles(...)` + `RolesGuard` — грубая проверка: пускает ли роль к эндпоинту вообще.
- **Скоупинг в сервисах** — точная проверка: какие строки видны. Каждый метод сервиса принимает `actor` и добавляет условие в запрос:
  - преподаватель: `groups.teacher_id = actor.id`, а для уроков и посещаемости — через группу;
  - студент: `students.user_id = actor.id`.
- Чужой объект возвращает **404**, а не 403, чтобы нельзя было узнать, существует ли он.
- Те же сервисы вызывают ИИ-ассистент, MCP и бот. Отдельного пути к данным в обход скоупинга нет.

### 6.2 Эндпоинты и матрица доступа

A — админ, M — менеджер, T — преподаватель, S — студент. «свои» — со скоупингом.

| Метод и путь | A | M | T | S |
|---|:-:|:-:|:-:|:-:|
| `POST /auth/login`, `POST /auth/logout`, `GET /auth/me` | ✅ | ✅ | ✅ | ✅ |
| `GET/POST/PATCH /users`, `POST /users/:id/reset-password` | ✅ | — | — | — |
| `GET/POST/PATCH /leads`, `GET /leads/:id/history` | ✅ | ✅ | — | — |
| `PATCH /leads/:id/status` (пишет `lead_status_history`) | ✅ | ✅ | — | — |
| `POST /leads/:id/convert` → студент (+ учётка, если нужно) | ✅ | ✅ | — | — |
| `GET/POST/PATCH /students`, `GET /students/:id` | ✅ | ✅ | — | — |
| `GET/POST /students/:id/parents`, `POST /parents/:id/link-code`, `DELETE /parents/:id` | ✅ | ✅ | — | — |
| `GET /courses`, `GET /rooms` | ✅ | ✅ | ✅ | — |
| `POST/PATCH /courses`, `POST/PATCH /rooms` | ✅ | — | — | — |
| `GET /groups`, `GET /groups/:id` | ✅ | ✅ | свои | — |
| `POST/PATCH /groups`, `PUT /groups/:id/slots`, `POST /groups/:id/lessons/generate` | ✅ | — | — | — |
| `POST/DELETE /groups/:id/students` (зачисление) | ✅ | ✅ | — | — |
| `GET /lessons?from&to&groupId&roomId` | ✅ | ✅ | свои | — |
| `POST/PATCH /lessons/:id` (перенос, отмена, тема) | ✅ | — | свои: только тема и статус `done` | — |
| `GET /lessons/:id/attendance`, `PUT /lessons/:id/attendance` | ✅ | 👁 | свои | — |
| `POST /charges/run?period=YYYY-MM` | ✅ | ✅ | — | — |
| `GET /payments?from&to`, `POST /payments` | ✅ | ✅ | — | — |
| `DELETE /payments/:id`, `DELETE /charges/:id` | ✅ | — | — | — |
| `GET /balances?groupId&date`, `GET /balances/debtors?groupId&date` (`date` — долг на конец дня, без неё — на сегодня) | ✅ | ✅ | — | — |
| `GET /students/:id/billing` (долг, начисления, история оплат) | ✅ | ✅ | — | — |
| `GET /groups/:id/attendance?from&to` (отчёт: процент и пропуски) | ✅ | — | — | — |
| `GET /me/schedule`, `GET /me/attendance`, `GET /me/billing` | — | — | — | ✅ |
| `GET /dashboard?from&to` | ✅ | — | — | — |
| `GET/POST/DELETE /documents` (загрузка запускает индексацию), `POST /documents/:id/index` | ✅ | — | — | — |
| `GET/POST/DELETE /tokens` (MCP-токены всех пользователей) | ✅ | — | — | — |
| `GET /mcp/me`, `POST /mcp/tools/:name` — вход **только** по MCP-токену, сессия не подходит | ✅ | ✅ | свои | — |
| `POST /assistant/chat` (CRM-ассистент) | ✅ | ✅ | ✅ | ✅ |
| `POST /public/chat` (RAG, без входа, rate limit) | аноним |
| `POST /public/leads` (заявка → лид «новый», rate limit) | аноним |
| `GET /public/courses` | аноним |
| `POST /telegram/webhook` (проверяет secret token Telegram) | Telegram |

### 6.3 Вход

- `POST /auth/login { email, password }` → argon2id verify → JWT (`sub`, `role`, срок 8 ч) в cookie `httpOnly; Secure; SameSite=Lax`.
- Rate limit на вход: 5 попыток в минуту с одного IP и email и 10 неудачных за 15 минут на один email с любых адресов (IP берётся из `X-Forwarded-For`, его можно подменить). Удачный вход счётчик обнуляет.
- Счётчики лимитов — в памяти процесса: на Vercel у каждого экземпляра API они свои.
- Непредвиденные ошибки пишутся в лог через `describeError`: у ошибок базы — только код и место, без значений запроса.
- Неактивный пользователь (`is_active = false`) не входит, его действующий токен отклоняется. Блокирует админ на `/app/users`; самого себя заблокировать нельзя. `POST /users` создаёт только сотрудников: студент появляется из лида. `PATCH /users/:id` меняет имя, телефон и статус, роль и email не меняются. `GET /users` отдаёт активных, с `?all=true` — всех. Сброс пароля не закрывает уже открытую сессию (до 8 часов), для этого нужна блокировка. Демо-аккаунты сида (`isDemoAccount` в `packages/shared`) нельзя заблокировать и сменить им пароль — 403: их пароли опубликованы в README.
- Пароль, хеш и токены не попадают в логи и ответы API.

---

### 6.4 Дашборд: как считаются цифры

`GET /dashboard?from&to` (только админ) считает всё из базы при каждом запросе, `apps/api/src/dashboard`. Даты включительно, по времени центра. Сравнение — со столькими же днями прямо перед периодом.

| Цифра | Правило | С чем совпадает |
|---|---|---|
| Новые лиды | `leads.created_at` в периоде | `/app/leads?from&to` |
| Конверсия по этапам | лиды, созданные за период: сколько **сейчас** стоит на этапе или дальше ÷ все; возврат лида на прошлый этап уменьшает конверсию | сумма колонок доски от этапа и правее |
| Активные студенты | `students.status = 'active'`, на сегодня | — |
| Выручка | сумма `payments` по `paid_at` за период | `/app/payments?from&to` |
| Выручка по месяцам | целые месяцы, не меньше 12, последний — месяц конца периода | то же, за месяц |
| Общий долг и топ-5 | на конец периода: все начисления за месяцы и все оплаты по `to` включительно; если период заканчивается сегодня или позже — `v_student_balance`; тот же код, что у должников | `/app/payments?from&to` |
| Посещаемость | формула отчёта по группе; средняя — по всем отметкам периода, а не среднее процентов групп | `/app/attendance` |
| Загрузка аудиторий | часы неотменённых уроков ÷ рабочие часы: 12 ч в день, каждый день (`ROOM_HOURS_PER_DAY` в `packages/shared`) | расписание |

---

## 7. ИИ-ассистент в CRM

Код: `apps/api/src/assistant`, панель — `apps/web/components/assistant-panel.tsx`.

- `POST /assistant/chat { sessionId, message }`. Ответ идёт потоком (SSE): `tool` (что сейчас смотрит), `text`, `reset` (показанный текст — не ответ), `done`, `error`.
- Модель получает **набор инструментов, отфильтрованный по роли**. Каждый инструмент — обёртка над методом сервиса с тем же `actor`, поэтому скоупинг из раздела 6.1 работает и здесь. Модель не пишет SQL. Группу и студента она называет по имени, id ищет API и только среди доступных пользователю.

| Инструмент | A | M | T | S |
|---|:-:|:-:|:-:|:-:|
| `list_groups` | ✅ | ✅ | свои | — |
| `search_students(student)` | ✅ | ✅ | только из своих групп | — |
| `get_schedule(from, to, group?)` | ✅ | ✅ | свои | — |
| `get_group_attendance(from, to, group?)`, без группы — все доступные сразу | ✅ | ✅ | свои | — |
| `get_student_attendance(student, from, to)` | ✅ | ✅ | свои | — |
| `find_free_rooms(date, startTime, endTime)` — с перерывом 15 минут | ✅ | ✅ | ✅, чужие группы не называются | — |
| `list_leads(status?, created…, trial…)` — в том числе пробные уроки | ✅ | ✅ | — | — |
| `list_debtors(group?, date?)` | ✅ | ✅ | — | — |
| `get_student_billing(student)`, `list_payments(from, to)` | ✅ | ✅ | — | — |
| `get_dashboard_stats(from, to)` | ✅ | — | — | — |
| `get_my_schedule`, `get_my_attendance`, `get_my_billing` | — | — | — | ✅ |

- Страница отчёта о посещаемости и `GET /groups/:id/attendance` остаются только у админа; через ассистента пропуски видят ещё менеджер (все группы) и преподаватель (свои).
- Все суммы и итоги считает код, а не модель. В ответе инструмента есть фактический период и `note`, если отметок нет.
- Системный промпт: роль пользователя, текущая дата, правила. Отвечать только по данным из инструментов; не знаешь — так и скажи; не выдумывай цифры; вне роли — «У вас нет доступа к этим данным».
- Защита от prompt injection: даже если модель «уговорят», инструмента вне роли у неё нет, API перед запуском сверяет роль ещё раз, а сервис проверяет `actor`.
- Только чтение. Телефоны и комментарии менеджеров в Gemini не отправляются; имена, суммы и посещаемость — отправляются.
- Всё пишется в `ai_messages` (channel `crm`); модель, инструменты и их аргументы — в `sources`. Сбой тоже пишется, с `error: true`. Чужой `sessionId` — 404. Модель помнит последние 10 сообщений диалога.
- Модели — из `GEMINI_CHAT_MODELS`. Ошибка 404/408/429/5xx или молчание 15 секунд — вопрос уходит следующей модели, а сбоившая 5 минут (после 429 — минуту) не пробуется первой. Ошибка 400/403 модель не переключает.
- Лимиты: 6 вызовов инструментов на ответ, 15 вопросов в минуту на пользователя, вопрос до 2000 символов, ответ до 4096 токенов вместе с размышлениями модели.

---

## 8. RAG: чат на сайте

Код: `apps/api/src/documents` (индексация), `apps/api/src/site` (чат и заявки), `apps/web/app/page.tsx` и `components/site-chat.tsx` (сайт).

**Индексация (процесс 9, только админ, страница `/app/documents`):**
1. Админ загружает `.pdf`, `.docx`, `.txt` или `.md` (до 4 МБ: больше не пропускает Vercel) и выбирает курс или «общий». Файл кладётся в бакет `uploads` по ключу `documents/<id>.<ext>`, создаётся запись в `documents`.
2. Текст извлекается: PDF — `pdf-parse` по страницам, DOCX — `mammoth`, TXT — UTF-8, UTF-16 или Windows-1251. Файл без текста (скан) отклоняется: распознавания нет.
3. Текст режется на фрагменты до ~800 токенов (2400 символов) с перекрытием ~100, по границам абзацев, строк, предложений. Страница PDF всегда начинает новый фрагмент, чтобы источник указывал на верную страницу. Не больше 500 фрагментов на документ.
4. Эмбеддинги считаются пачками по 20 через `ai.models.embedContent`; каждый фрагмент — отдельный `Content`, иначе Google склеит их в один вектор. Размерность 1536 задана в коде: она обязана совпадать с колонкой `vector(1536)`.
   - У `gemini-embedding-2` нет параметра `task_type`: тип задачи передаётся префиксом. Для фрагмента: `title: {название документа} | text: {фрагмент}`.
   - В `document_chunks.metadata` — страница и модель эмбеддинга. Поиск идёт только по фрагментам текущей модели: после смены модели документы нужно проиндексировать заново.
5. Если Gemini недоступен, документ сохраняется с 0 фрагментов, админ видит причину и повторяет кнопкой «Проиндексировать» (`POST /documents/:id/index`). Старые фрагменты заменяются одной транзакцией, когда готовы все новые.

**Ответ (процесс 8):**
1. `POST /public/chat { sessionId, message }` → эмбеддинг вопроса с префиксом `task: question answering | query: {вопрос}`. Для уточнений («а сколько длится?») ищем ещё и вместе с прошлым вопросом.
2. Поиск: 5 ближайших фрагментов по косинусному расстоянию не дальше порога. Порог 0,43 подобран на демо-документах (вопросы по теме — до 0,36, посторонние — от 0,44), меняется переменной `RAG_MAX_DISTANCE`.
3. Если подходящих фрагментов нет, модель не вызывается. Ответ: «В документах о курсах этого нет. Оставьте заявку — менеджер ответит».
4. Иначе Gemini получает пронумерованные фрагменты, вопрос и последние 6 сообщений диалога и возвращает JSON `{ answered, answer, used }`. Ответ без ссылки на настоящий фрагмент считается выдумкой и заменяется отказом из п. 3. Температура — по умолчанию.
   - **Переключение моделей:** порядок задаёт `GEMINI_CHAT_MODELS`. Ошибка 404/408/429/5xx, молчание 15 секунд или неверный JSON — вопрос уходит следующей модели, а сбоившая временно не пробуется первой (как в разделе 7). Ошибка 400 модель не переключает. Если недоступны все: «Консультант временно недоступен. Оставьте заявку…».
5. Ответ: `{ answered, answer, sources: [{ n, documentId, title, page, chunkIndex, snippet }] }`. Под ответом — название документа и фрагмент; если ответа нет — кнопка «Оставить заявку».
6. Всё пишется в `ai_messages` (channel `site`, user_id пусто); модель и источники — в `sources`.
7. Лимит 20 вопросов в 10 минут с одного IP и 300 со всего сайта, вопрос не длиннее 1000 символов.

**Чат не имеет доступа к данным CRM — это проверяет сама база.** Запросы чата идут через `SiteDb` под ролью Postgres `site_chat` (миграция `0005`, `SET LOCAL ROLE` на время транзакции, войти под ней нельзя). Роли разрешено читать `document_chunks`, у `documents` — только `id` и `title`, а в `ai_messages` политики RLS открывают лишь сообщения сайта. Остальные таблицы для неё закрыты. Инструментов у модели нет.

**Заявка:** `POST /public/leads { fullName, phone, courseId?, question? }` — обычная форма, ИИ в ней не участвует. Создаётся лид на этапе «новый» с источником «Чат на сайте», вопрос — в комментарии. Этап, менеджера и источник посетитель задать не может. Лимит 5 заявок в час с IP и 60 со всего сайта, скрытое поле против ботов; данные лида наружу не возвращаются.

Демо-документы (вымышленные курсы, правила оплаты, частые вопросы) лежат в `packages/db/seed/docs/`, загружает их `pnpm docs:seed` через API под демо-админом.

---

## 9. MCP-сервер (бонус)

Код: `apps/web/app/mcp/route.ts` (сервер, `mcp-handler`), `apps/api/src/mcp` и `apps/api/src/tokens` (API). Как подключить — [README.md](README.md).

- Адрес `/mcp` на домене сайта, транспорт Streamable HTTP без сессий. Отдельный процесс не нужен.
- Токен проверяется до разбора запроса: без него или с неверным, отозванным, истёкшим — 401, не виден даже список инструментов.
- Токены создаёт и отзывает **админ** на `/app/settings`: название, владелец (админ, менеджер или преподаватель), срок 30, 90 или 365 дней. Открытый токен (`crm_` + 256 случайных бит) показывается **один раз**, в `api_tokens` хранится только SHA-256. Отзыв удаляет запись. `last_used_at` обновляется не чаще раза в минуту.
- Сервер сам данные не читает: каждый инструмент вызывает `POST /mcp/tools/:name` с `Authorization: Bearer`. API находит владельца токена и выполняет тот же инструмент, что у ассистента (раздел 7), с его ролью и скоупингом. Владельца заблокировали — токен не работает.
- MCP-токен открывает **только** `/mcp/*` в API: ни обычные эндпоинты, ни выпуск токенов ему недоступны. Только чтение. Лимит — 60 вызовов в минуту на токен.

| Инструмент MCP | Инструмент API | A | M | T |
|---|---|:-:|:-:|:-:|
| `group_week_schedule(group, week?)` | `get_schedule` | ✅ | ✅ | свои |
| `list_debtors(group?, date?)` | `list_debtors` | ✅ | ✅ | — |
| `student_attendance(student, from?, to?)`, по умолчанию 30 дней | `get_student_attendance` | ✅ | ✅ | свои |
| `leads_by_stage(stage?, createdFrom?, createdTo?)` | `list_leads` | ✅ | ✅ | — |
| `free_rooms(date, startTime, endTime)` | `find_free_rooms` | ✅ | ✅ | ✅ |

- Ошибка возвращается обычным текстом на русском с `isError`: нет прав, группа не найдена (со списком доступных), подходит несколько студентов, неверная дата, API недоступен.
- Вызовы инструментов пишутся в `ai_messages` (channel `mcp`, `session_id` = id токена): инструмент, аргументы, удался ли. Сами данные и токен не пишутся.

---

## 10. Telegram-бот для родителей (бонус)

Код: `apps/api/src/telegram` (webhook и команды), `apps/api/src/parents` (родители и коды), `apps/web/components/parents.tsx`. Как подключить — [README.md](README.md).

- Webhook: `POST /api/telegram/webhook`, доступен и через домен сайта. Пускает только с заголовком `X-Telegram-Bot-Api-Secret-Token`, равным `TELEGRAM_WEBHOOK_SECRET`; секрет не задан — webhook закрыт для всех.
- Ответ бота уходит в теле ответа на webhook (`method: sendMessage`), без отдельного вызова Bot API и фоновой работы — удобно для Vercel. Библиотека для этого не нужна.
- **Привязка:** админ или менеджер на странице студента (`/app/payments/:id`, вход и из `/app/students`) добавляет родителя и сразу получает одноразовый `link_code` из 8 случайных символов. Родитель пишет боту `/start КОД` (можно и просто код). Бот сохраняет `telegram_chat_id` и гасит код в одной транзакции. Срока действия у кода нет (в ER-схеме нет поля), но его можно перевыпустить: прежний сразу перестаёт работать.
- Один чат — один студент (`telegram_chat_id` уникален). Новый код переключает чат на другого ребёнка. Удаление родителя закрывает доступ сразу.
- **Команды:** `/schedule` — уроки на 7 дней, начиная с сегодня, `/debt` — начислено, оплачено, долг, `/absences` — пропуски за 30 дней, `/help`.
- Доступ: бот находит `parents` по `chat_id` и вызывает те же сервисы, что и CRM, с правами студента — этого ребёнка. Непривязанный чат получает только инструкцию. В группах бот молчит: там ответ увидели бы посторонние.
- **Сообщение о пропуске** (`absence-notifier.ts`): когда сохраняют посещаемость, всем привязанным родителям студентов, у которых появилась отметка `absent`, бот сам пишет имя ребёнка, дату, время и группу. Уходит только при новой или изменённой отметке: повторное сохранение и другие статусы сообщений не дают. Отправка идёт после сохранения и не задерживает ответ (`waitUntil` не даёт Vercel остановить функцию раньше). Ошибка Telegram не ломает сохранение: в лог пишется только код ответа, без токена, чата и имени. Повторных попыток нет.
- Только команды, без LLM, поэтому в `ai_messages` бот не пишет.

---

## 11. План тестов

| Уровень | Инструмент | Что проверяем |
|---|---|---|
| Unit | Jest (api) | Разбиение на фрагменты; генерация уроков из слотов (границы дат, дни недели, часовой пояс); выбор зачислений для начисления |
| Интеграционные с БД | Jest + Neon-ветка `test` (или локальный Postgres с pgvector в Docker) | **Долг:** начисления + частичные оплаты → `v_student_balance`; переплата; повторный запуск начислений не дублирует. **Аудитории:** пересечение → 409; другая группа ближе 15 минут → 409, ровно через 15 проходит; своя группа встык проходит; занятие короче 30 минут → 400; отменённый урок не блокирует; два параллельных insert → один падает с 23P01 → 409. Уникальность посещаемости |
| Матрица доступа (e2e) | Jest + supertest | Табличный тест: каждая роль × каждый эндпоинт из 6.2 → ожидаемый код 200, 403 или 404. Отдельно: преподаватель не видит чужую группу, студент не видит чужой баланс, неактивный пользователь отклоняется |
| ИИ | Jest с замоканным LLM | Набор инструментов по роли; ассистент студента и преподавателя не получает `list_debtors` и оплаты; RAG без фрагментов не вызывает модель и честно отвечает; источники возвращаются; при ошибке 503 у `gemini-3.8-flash` ответ приходит от `gemini-3.5-flash-lite`, при 400 переключения нет |
| Бот | Jest | Отметка `absent` ставит уведомление только родителям этого студента; непривязанный `chat_id` не получает данных |
| UI smoke | Playwright | Вход под 4 ролями, проход лида по этапам, отметка посещаемости, приём оплаты, конфликт аудитории показывает ошибку |
| Безопасность | скрипт `pnpm check:secrets` (gitleaks) + pre-commit | В коммите нет секретов; `.env` в `.gitignore` |

CI (GitHub Actions, `.github/workflows/tests.yml`) на каждый push: типы → миграции на пустую базу → сид → `pnpm test`. База — Postgres 18 с pgvector в контейнере прогона, пароли и ключ JWT случайные, секреты репозитория не нужны. Без `AWS_*` файлы документов хранятся в памяти теста (`test/storage-setup.ts`), а два теста настоящего Object Storage пропускаются.

Матрица доступа — `apps/api/test/access.e2e.test.ts`: список эндпоинтов берётся из самого приложения, поэтому новый эндпоинт без строки в таблице роняет тест.

Не сделано: Playwright, `pnpm check:secrets`, линтер.

---

## 12. План деплоя (Vercel + Neon)

**Neon:**
1. Проект Neon `broad-darkness-95850552`, основная ветка `production`. Сервисы описаны кодом в `neon.ts` (Postgres + бакет `uploads`) и применяются командой `neon deploy`, она же кладёт переменные в `.env`. Для разработки и тестов — ветки от `production` через `neon checkout <имя> --create` (по `neon.ts` им ставится срок жизни 7 дней).
2. Расширения `vector`, `btree_gist`, `pgcrypto` создаются первой миграцией.
3. Для приложения — pooled connection string (`-pooler`), для миграций — прямая.
4. Миграции: `pnpm db:migrate` (drizzle-kit) запускается вручную или в CI перед деплоем. Сид: `pnpm db:seed` — 4 демо-пользователя, курсы, аудитории, группы, лиды, оплаты, документы. Всё вымышленное.

**Vercel — два проекта из одного репозитория:**
1. `crm-school-web` — Root Directory `apps/web`, https://crm-school-web.vercel.app.
2. `crm-school-api` — Root Directory `apps/api`, Nest как serverless-функция (`api/index.js` оборачивает собранное Nest-приложение, `vercel.json` с rewrite всех путей). Регион `cle1` — рядом с базой (us-east-2).
3. В web: `rewrites` `/api/:path*` → URL API, поэтому cookie остаётся на домене web.
4. Переменные окружения задаются в Vercel и никогда не попадают в Git:

```
DATABASE_URL=            # Neon pooled
JWT_SECRET=              # одинаковый в web и API, не такой, как в локальном .env
CRON_SECRET=             # Vercel Cron присылает его в Authorization
AWS_ACCESS_KEY_ID= AWS_SECRET_ACCESS_KEY= AWS_ENDPOINT_URL_S3= AWS_REGION=   # Neon Object Storage
NODEJS_HELPERS=0         # тело запроса разбирает Nest, а не Vercel
ENABLE_EXPERIMENTAL_COREPACK=1   # версия pnpm из package.json
GEMINI_API_KEY=          # ассистент, чат на сайте, эмбеддинги
GEMINI_CHAT_MODELS=gemini-3.8-flash,gemini-3.5-flash-lite
GEMINI_EMBEDDING_MODEL=gemini-embedding-2
TELEGRAM_BOT_TOKEN=
TELEGRAM_WEBHOOK_SECRET=
APP_TIMEZONE=Asia/Tashkent
API_URL=                 # для web rewrites
RAG_MAX_DISTANCE=
```

   Сайту нужны только `JWT_SECRET`, `API_URL`, `APP_TIMEZONE` и `ENABLE_EXPERIMENTAL_COREPACK`, остальное — API. `DATABASE_URL_UNPOOLED` и пароли демо-пользователей в Vercel не нужны: миграции и сид запускаются с компьютера. `TELEGRAM_*` — от бота @CrmSchoolBot, webhook подключён к домену сайта.

5. После деплоя API регистрируется вебхук бота: `pnpm bot:set-webhook https://домен-сайта`.
6. Переменные заведены только для Production: preview-деплои к базе не подключаются.
7. Автодеплой: оба проекта связаны с GitHub, собирается только ветка `main` (`git.deploymentEnabled` в `vercel.json`). Новая версия получает домен после успешного задания `tests` из `.github/workflows/tests.yml` (Vercel → Settings → Deployment Checks). Если переименовать задание, проверку на Vercel нужно поправить. Миграции применяются вручную до пуша.
8. MCP-сервер деплоится вместе с `apps/web` и доступен по адресу `/mcp`; ему нужен `API_URL`.

**Проверка после деплоя:** вход под 4 демо-ролями, создание урока в занятую аудиторию даёт 409, `/` отвечает в чате с источниками, `/debt` в боте.

---

## 13. Порядок задач агенту

По ТЗ проект строится снизу вверх: сначала основа, потом ИИ, потом бонусы. Одна задача — один промпт, после каждой — проверка и запись в PROMPTS.md.

| # | Задача | Модуль ТЗ | Готово, когда |
|---|---|---|---|
| 1 | Каркас монорепо, `.env.example`, `.gitignore`, проверка секретов, CI | — | `pnpm dev` поднимает web и api, `pnpm check:secrets` чист |
| 2 | Схема БД по ER-схеме, миграции (EXCLUDE, VIEW, pgvector), сид | — | Миграции применены к Neon `dev`, сид создал 4 демо-пользователей |
| 3 | Вход, роли, guards, скоупинг, тест матрицы доступа | M1 | 4 роли входят, чужие данные → 404 |
| 4 | Лиды: канбан, этапы, история, конвертация в студента | M2 | Лид проходит 4 этапа и становится студентом |
| 5 | Курсы, аудитории, группы, шаблон расписания, генерация уроков, конфликт аудиторий | M3 | Конфликт даёт 409, тесты проходят |
| 6 | Посещаемость | M3 | Преподаватель отмечает только свои группы |
| 7 | Начисления, оплаты, долг, страница студента | M4 | Тесты долга проходят |
| 8 | Дашборд админа | M5 | 5 цифр и 4 графика на данных из базы |
| 9 | Первый деплой на Vercel + Neon `main` | — | Открывается по ссылке, демо-доступы работают |
| 10 | ИИ-ассистент CRM | M6 | Отвечает по базе, отказывает вне роли |
| 11 | RAG: загрузка документов, индексация, чат на сайте с источниками и переключением моделей | M7 | Отвечает по документам с источниками, вне темы честно отказывает |
| 12 | MCP-сервер и токены | M8 | Claude Desktop / Claude Code получают данные по токену |
| 13 | Telegram-бот: привязка, команды, уведомления о пропусках | M8 | Родитель видит своего ребёнка и получает сообщение о пропуске |
| 14 | README с демо-доступами, финальная проверка по критериям PRD | — | Все пункты раздела 5 PRD отмечены |

**Готовность к живой задаче на защите** (например, «добавить скидку студенту»): бизнес-правила собраны в сервисах API, расчёт денег — в одном месте (`billing` + `v_student_balance`), на всё есть тесты. Небольшое изменение — это миграция, правка одного сервиса, теста и формы.

