/**
 * Схема базы по docs/crm-er-diagram.png (SPEC.md, раздел 2).
 * То, что Drizzle не умеет описать (расширения, EXCLUDE, VIEW),
 * лежит в ручных SQL-миграциях в packages/db/migrations.
 */
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  pgView,
  smallint,
  text,
  time,
  timestamp,
  unique,
  uuid,
  vector,
} from 'drizzle-orm/pg-core';

const id = () => uuid('id').primaryKey().defaultRandom();
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const money = (name: string) => numeric(name, { precision: 12, scale: 2 });

// ---------- enum'ы ----------
export const userRole = pgEnum('user_role', ['admin', 'manager', 'teacher', 'student']);
export const leadStatus = pgEnum('lead_status', ['new', 'contacted', 'trial', 'paid']);
export const studentStatus = pgEnum('student_status', ['active', 'paused', 'left']);
export const groupStatus = pgEnum('group_status', ['planned', 'active', 'finished']);
export const lessonStatus = pgEnum('lesson_status', ['planned', 'done', 'cancelled']);
export const attendanceStatus = pgEnum('attendance_status', ['present', 'absent', 'late', 'excused']);
export const paymentMethod = pgEnum('payment_method', ['cash', 'card', 'transfer']);
export const aiChannel = pgEnum('ai_channel', ['crm', 'site', 'telegram', 'mcp']);
export const aiRole = pgEnum('ai_role', ['user', 'assistant']);

// ---------- доступ и пользователи ----------
export const users = pgTable('users', {
  id: id(),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  role: userRole('role').notNull(),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: createdAt(),
});

export const apiTokens = pgTable('api_tokens', {
  id: id(),
  userId: uuid('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
  name: text('name').notNull(),
  tokenHash: text('token_hash').notNull().unique(),
  expiresAt: timestamp('expires_at', { withTimezone: true }),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
});

// ---------- курсы ----------
export const courses = pgTable(
  'courses',
  {
    id: id(),
    name: text('name').notNull(),
    description: text('description'),
    level: text('level'),
    priceMonth: money('price_month').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [check('courses_price_month_nonneg', sql`${t.priceMonth} >= 0`)],
);

// ---------- продажи ----------
export const leads = pgTable(
  'leads',
  {
    id: id(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    source: text('source'),
    courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
    managerId: uuid('manager_id').references(() => users.id, { onDelete: 'set null' }),
    status: leadStatus('status').notNull().default('new'),
    trialLessonAt: timestamp('trial_lesson_at', { withTimezone: true }),
    comment: text('comment'),
    createdAt: createdAt(),
  },
  (t) => [index('leads_status_idx').on(t.status), index('leads_manager_idx').on(t.managerId)],
);

export const leadStatusHistory = pgTable('lead_status_history', {
  id: id(),
  leadId: uuid('lead_id').notNull().references(() => leads.id, { onDelete: 'cascade' }),
  fromStatus: text('from_status'),
  toStatus: text('to_status').notNull(),
  changedBy: uuid('changed_by').references(() => users.id, { onDelete: 'set null' }),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
});

// ---------- студенты и родители ----------
export const students = pgTable('students', {
  id: id(),
  userId: uuid('user_id').unique().references(() => users.id, { onDelete: 'set null' }),
  leadId: uuid('lead_id').unique().references(() => leads.id, { onDelete: 'set null' }),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  birthDate: date('birth_date'),
  status: studentStatus('status').notNull().default('active'),
  createdAt: createdAt(),
});

export const parents = pgTable('parents', {
  id: id(),
  studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
  fullName: text('full_name').notNull(),
  phone: text('phone'),
  telegramChatId: bigint('telegram_chat_id', { mode: 'number' }).unique(),
  linkCode: text('link_code').unique(),
});

// ---------- аудитории, группы, расписание ----------
export const rooms = pgTable(
  'rooms',
  {
    id: id(),
    name: text('name').notNull().unique(),
    capacity: integer('capacity').notNull(),
    isActive: boolean('is_active').notNull().default(true),
  },
  (t) => [check('rooms_capacity_positive', sql`${t.capacity} > 0`)],
);

export const groups = pgTable(
  'groups',
  {
    id: id(),
    name: text('name').notNull(),
    courseId: uuid('course_id').notNull().references(() => courses.id),
    teacherId: uuid('teacher_id').references(() => users.id, { onDelete: 'set null' }),
    startDate: date('start_date').notNull(),
    endDate: date('end_date'),
    maxStudents: integer('max_students').notNull().default(12),
    status: groupStatus('status').notNull().default('planned'),
  },
  (t) => [
    index('groups_teacher_idx').on(t.teacherId),
    check('groups_dates_order', sql`${t.endDate} IS NULL OR ${t.endDate} >= ${t.startDate}`),
  ],
);

export const groupStudents = pgTable(
  'group_students',
  {
    id: id(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
    joinedAt: date('joined_at').notNull().defaultNow(),
    leftAt: date('left_at'),
  },
  (t) => [
    unique('group_students_group_student_uq').on(t.groupId, t.studentId),
    index('group_students_student_idx').on(t.studentId),
  ],
);

export const scheduleSlots = pgTable(
  'schedule_slots',
  {
    id: id(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id').notNull().references(() => rooms.id),
    weekday: smallint('weekday').notNull(),
    startTime: time('start_time').notNull(),
    endTime: time('end_time').notNull(),
  },
  (t) => [
    check('schedule_slots_weekday_range', sql`${t.weekday} BETWEEN 1 AND 7`),
    check('schedule_slots_time_order', sql`${t.endTime} > ${t.startTime}`),
    check('schedule_slots_min_duration', sql`${t.endTime} - ${t.startTime} >= interval '30 minutes'`),
  ],
);

export const lessons = pgTable(
  'lessons',
  {
    id: id(),
    groupId: uuid('group_id').notNull().references(() => groups.id, { onDelete: 'cascade' }),
    roomId: uuid('room_id').notNull().references(() => rooms.id),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    topic: text('topic'),
    status: lessonStatus('status').notNull().default('planned'),
  },
  (t) => [
    index('lessons_group_starts_idx').on(t.groupId, t.startsAt),
    check('lessons_time_order', sql`${t.endsAt} > ${t.startsAt}`),
    check('lessons_min_duration', sql`${t.endsAt} - ${t.startsAt} >= interval '30 minutes'`),
    // EXCLUDE по аудитории и времени (lessons_room_no_overlap, lessons_room_gap) — в ручных миграциях
  ],
);

export const attendance = pgTable(
  'attendance',
  {
    id: id(),
    lessonId: uuid('lesson_id').notNull().references(() => lessons.id, { onDelete: 'cascade' }),
    studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
    status: attendanceStatus('status').notNull(),
    markedBy: uuid('marked_by').references(() => users.id, { onDelete: 'set null' }),
    markedAt: timestamp('marked_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    unique('attendance_lesson_student_uq').on(t.lessonId, t.studentId),
    index('attendance_student_idx').on(t.studentId),
  ],
);

// ---------- деньги ----------
export const charges = pgTable(
  'charges',
  {
    id: id(),
    enrollmentId: uuid('enrollment_id')
      .notNull()
      .references(() => groupStudents.id, { onDelete: 'cascade' }),
    period: date('period').notNull(),
    amount: money('amount').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique('charges_enrollment_period_uq').on(t.enrollmentId, t.period),
    check('charges_amount_positive', sql`${t.amount} > 0`),
  ],
);

export const payments = pgTable(
  'payments',
  {
    id: id(),
    studentId: uuid('student_id').notNull().references(() => students.id, { onDelete: 'cascade' }),
    amount: money('amount').notNull(),
    paidAt: timestamp('paid_at', { withTimezone: true }).notNull().defaultNow(),
    method: paymentMethod('method').notNull(),
    acceptedBy: uuid('accepted_by').references(() => users.id, { onDelete: 'set null' }),
    comment: text('comment'),
  },
  (t) => [
    index('payments_student_paid_idx').on(t.studentId, t.paidAt),
    check('payments_amount_positive', sql`${t.amount} > 0`),
  ],
);

/** Долг = начислено − оплачено. Само представление создаёт миграция 0002, здесь — только его описание. */
export const studentBalance = pgView('v_student_balance', {
  studentId: uuid('student_id').notNull(),
  charged: money('charged').notNull(),
  paid: money('paid').notNull(),
  debt: money('debt').notNull(),
}).existing();

// ---------- ИИ и RAG ----------
export const documents = pgTable('documents', {
  id: id(),
  courseId: uuid('course_id').references(() => courses.id, { onDelete: 'set null' }),
  title: text('title').notNull(),
  sourceFile: text('source_file'),
  uploadedBy: uuid('uploaded_by').references(() => users.id, { onDelete: 'set null' }),
  createdAt: createdAt(),
});

export const documentChunks = pgTable(
  'document_chunks',
  {
    id: id(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => documents.id, { onDelete: 'cascade' }),
    chunkIndex: integer('chunk_index').notNull(),
    content: text('content').notNull(),
    embedding: vector('embedding', { dimensions: 1536 }),
    metadata: jsonb('metadata'),
  },
  (t) => [index('document_chunks_embedding_hnsw').using('hnsw', t.embedding.op('vector_cosine_ops'))],
);

export const aiMessages = pgTable(
  'ai_messages',
  {
    id: id(),
    userId: uuid('user_id').references(() => users.id, { onDelete: 'set null' }),
    channel: aiChannel('channel').notNull(),
    sessionId: uuid('session_id').notNull(),
    role: aiRole('role').notNull(),
    content: text('content').notNull(),
    sources: jsonb('sources'),
    createdAt: createdAt(),
  },
  (t) => [index('ai_messages_session_idx').on(t.sessionId, t.createdAt)],
);
