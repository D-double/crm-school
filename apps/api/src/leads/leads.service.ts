import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { and, asc, desc, eq, gt, isNull, or, sql, type SQL } from 'drizzle-orm';
import {
  chargeMonths,
  courses,
  fromLocal,
  groupStudents,
  groups,
  hashPassword,
  leadStatusHistory,
  leads,
  students,
  toLocal,
  users,
  type Db,
} from '@crm/db';
import { SITE_LEAD_SOURCE } from '@crm/shared';
import type {
  ConvertLeadInput,
  ConvertedLeadDto,
  LeadDto,
  LeadHistoryDto,
  LeadInput,
  LeadPatch,
  LeadStatus,
  SiteLeadInput,
} from '@crm/shared';
import type { AuthUser } from '../common/auth-user';
import { InjectDb } from '../db/db.module';
import { timeZone } from '../env';

type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
type LeadRow = typeof leads.$inferSelect;

const localDateTime = (at: Date) => {
  const { date, time } = toLocal(at, timeZone());
  return `${date}T${time}`;
};

@Injectable()
export class LeadsService {
  constructor(@InjectDb() private readonly db: Db) {}

  list(query: { managerId?: string }): Promise<LeadDto[]> {
    return this.find(query.managerId ? eq(leads.managerId, query.managerId) : undefined);
  }

  managers() {
    return this.db
      .select({ id: users.id, fullName: users.fullName })
      .from(users)
      .where(and(eq(users.role, 'manager'), eq(users.isActive, true)))
      .orderBy(asc(users.fullName));
  }

  /** Новый лид. Если ответственный не указан, а создаёт менеджер — ответственным становится он. */
  async create(actor: AuthUser, input: LeadInput): Promise<LeadDto> {
    const managerId = input.managerId === undefined && actor.role === 'manager' ? actor.id : input.managerId;
    return this.get(await this.insert({ ...input, managerId }, actor.id));
  }

  /** Заявка с сайта: лид без ответственного, автора в истории нет. */
  async createFromSite({ fullName, phone, courseId, question }: SiteLeadInput): Promise<void> {
    const comment = question ? `Вопрос с сайта: ${question}` : null;
    await this.insert({ fullName, phone, courseId, comment, source: SITE_LEAD_SOURCE }, null);
  }

  async update(id: string, patch: LeadPatch): Promise<LeadDto> {
    await this.db.transaction(async (tx) => {
      const before = await this.lock(tx, id);
      // Старые значения не перепроверяем: курс могли закрыть, а менеджера отключить
      await this.checkRefs(tx, {
        courseId: patch.courseId === before.courseId ? undefined : patch.courseId,
        managerId: patch.managerId === before.managerId ? undefined : patch.managerId,
      });
      if (Object.keys(patch).length > 0) await tx.update(leads).set(this.toRow(patch)).where(eq(leads.id, id));
    });
    return this.get(id);
  }

  /** Смена этапа и запись в историю — одной транзакцией. */
  async setStatus(actor: AuthUser, id: string, status: LeadStatus): Promise<LeadDto> {
    await this.db.transaction(async (tx) => {
      const lead = await this.lock(tx, id);
      if (lead.status === status) return;
      if (await this.studentOf(tx, id)) throw new ConflictException('Лид уже стал студентом, этап менять нельзя');
      await tx.update(leads).set({ status }).where(eq(leads.id, id));
      await tx
        .insert(leadStatusHistory)
        .values({ leadId: id, fromStatus: lead.status, toStatus: status, changedBy: actor.id });
    });
    return this.get(id);
  }

  async history(id: string): Promise<LeadHistoryDto[]> {
    await this.get(id);
    const rows = await this.db
      .select({
        id: leadStatusHistory.id,
        fromStatus: leadStatusHistory.fromStatus,
        toStatus: leadStatusHistory.toStatus,
        changedBy: users.fullName,
        changedAt: leadStatusHistory.changedAt,
      })
      .from(leadStatusHistory)
      .leftJoin(users, eq(users.id, leadStatusHistory.changedBy))
      .where(eq(leadStatusHistory.leadId, id))
      .orderBy(desc(leadStatusHistory.changedAt));
    return rows.map((r) => ({
      ...r,
      fromStatus: r.fromStatus as LeadStatus | null,
      toStatus: r.toStatus as LeadStatus,
      changedAt: localDateTime(r.changedAt),
    }));
  }

  /** Лид → студент: учётная запись, карточка студента и зачисление. Всё или ничего. */
  async convert(id: string, input: ConvertLeadInput): Promise<ConvertedLeadDto> {
    const passwordHash = await hashPassword(input.password); // до транзакции: хеш считается долго
    return this.db.transaction(async (tx) => {
      const lead = await this.lock(tx, id);
      if (await this.studentOf(tx, id)) throw new ConflictException('Лид уже стал студентом');
      if (lead.status !== 'paid') {
        throw new ConflictException('Сделать студентом можно только лида на этапе «Оплатил»');
      }

      const today = toLocal(new Date(), timeZone()).date;
      // Блокируем группу, чтобы два зачисления не заняли одно последнее место
      const [group] = await tx.select().from(groups).where(eq(groups.id, input.groupId)).for('update');
      if (!group) throw new BadRequestException('Группа не найдена');
      if (group.status === 'finished' || (group.endDate && group.endDate < today)) {
        throw new ConflictException(`Группа «${group.name}» уже завершена`);
      }
      const taken = await tx.$count(
        groupStudents,
        and(eq(groupStudents.groupId, group.id), or(isNull(groupStudents.leftAt), gt(groupStudents.leftAt, today))),
      );
      if (taken >= group.maxStudents) {
        throw new ConflictException(`В группе «${group.name}» нет мест: ${taken} из ${group.maxStudents}`);
      }

      const sameEmail = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(sql`lower(${users.email})`, input.email));
      if (sameEmail.length > 0) throw new ConflictException('Пользователь с таким email уже есть');

      const [user] = await tx
        .insert(users)
        .values({ email: input.email, passwordHash, fullName: lead.fullName, phone: lead.phone, role: 'student' })
        .returning({ id: users.id });
      const [student] = await tx
        .insert(students)
        .values({ userId: user.id, leadId: lead.id, fullName: lead.fullName, phone: lead.phone })
        .returning({ id: students.id });
      await tx.insert(groupStudents).values({ groupId: group.id, studentId: student.id, joinedAt: today });
      await chargeMonths(tx, { toMonth: today.slice(0, 7), studentId: student.id }); // первый месяц — сразу
      return { studentId: student.id, email: input.email, groupName: group.name };
    });
  }

  // ---------- внутреннее ----------

  /** Лид на этапе «новый» и первая запись в истории — одной транзакцией. */
  private insert(input: LeadInput, changedBy: string | null): Promise<string> {
    return this.db.transaction(async (tx) => {
      await this.checkRefs(tx, input);
      const [lead] = await tx
        .insert(leads)
        .values({ ...this.toRow(input), fullName: input.fullName })
        .returning({ id: leads.id });
      await tx.insert(leadStatusHistory).values({ leadId: lead.id, toStatus: 'new', changedBy });
      return lead.id;
    });
  }

  private toRow({ trialLessonAt, ...rest }: LeadPatch) {
    if (trialLessonAt === undefined) return rest;
    const [date, time] = trialLessonAt?.split('T') ?? [];
    return { ...rest, trialLessonAt: date ? fromLocal(date, time, timeZone()) : null };
  }

  private async lock(tx: Tx, id: string): Promise<LeadRow> {
    const [lead] = await tx.select().from(leads).where(eq(leads.id, id)).for('update');
    if (!lead) throw new NotFoundException('Лид не найден');
    return lead;
  }

  private async studentOf(tx: Tx, leadId: string): Promise<boolean> {
    return (await tx.$count(students, eq(students.leadId, leadId))) > 0;
  }

  private async checkRefs(tx: Tx, refs: { courseId?: string | null; managerId?: string | null }) {
    if (refs.courseId && (await tx.$count(courses, and(eq(courses.id, refs.courseId), eq(courses.isActive, true)))) === 0) {
      throw new BadRequestException('Курс не найден или закрыт');
    }
    if (refs.managerId) {
      const found = await tx.$count(
        users,
        and(eq(users.id, refs.managerId), eq(users.role, 'manager'), eq(users.isActive, true)),
      );
      if (found === 0) throw new BadRequestException('Менеджер не найден');
    }
  }

  private async get(id: string): Promise<LeadDto> {
    const [lead] = await this.find(eq(leads.id, id));
    if (!lead) throw new NotFoundException('Лид не найден');
    return lead;
  }

  private async find(where: SQL | undefined): Promise<LeadDto[]> {
    const rows = await this.db
      .select({
        id: leads.id,
        fullName: leads.fullName,
        phone: leads.phone,
        source: leads.source,
        courseId: leads.courseId,
        courseName: courses.name,
        managerId: leads.managerId,
        managerName: users.fullName,
        status: leads.status,
        trialLessonAt: leads.trialLessonAt,
        comment: leads.comment,
        createdAt: leads.createdAt,
        studentId: students.id,
      })
      .from(leads)
      .leftJoin(courses, eq(courses.id, leads.courseId))
      .leftJoin(users, eq(users.id, leads.managerId))
      .leftJoin(students, eq(students.leadId, leads.id))
      .where(where)
      .orderBy(desc(leads.createdAt));
    return rows.map((r) => ({
      ...r,
      trialLessonAt: r.trialLessonAt && localDateTime(r.trialLessonAt),
      createdAt: r.createdAt.toISOString(),
    }));
  }
}
