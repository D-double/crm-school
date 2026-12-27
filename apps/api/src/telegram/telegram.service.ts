import { Injectable, Logger } from '@nestjs/common';
import { addDays, toLocal } from '@crm/db';
import {
  ATTENDANCE_LABELS,
  LINK_CODE_ALPHABET,
  LINK_CODE_LENGTH,
  LessonsQuery,
  formatMoney,
  isMissed,
  weekdayLabel,
} from '@crm/shared';
import { AttendanceService } from '../attendance/attendance.service';
import { BillingService } from '../billing/billing.service';
import type { AuthUser } from '../common/auth-user';
import { describeError } from '../common/describe-error';
import { parse } from '../common/parse';
import { timeZone } from '../env';
import { LessonsService } from '../lessons/lessons.service';
import { ParentsService, type LinkedParent } from '../parents/parents.service';

const ABSENCE_DAYS = 30;
const MAX_TEXT = 4096;
const BOT_NAME_RETRY_MS = 60_000;

const COMMANDS = [
  '/schedule — расписание на неделю',
  '/debt — текущий долг',
  '/absences — пропуски за месяц',
].join('\n');
const HOW_TO_LINK =
  'Это бот учебного центра для родителей.\n\n' +
  'Чтобы видеть данные ребёнка, отправьте код привязки: /start КОД\n' +
  'Код выдаёт менеджер учебного центра.';

const CODE = new RegExp(`^[${LINK_CODE_ALPHABET}]{${LINK_CODE_LENGTH}}$`);
/** «abcd-2345» и «ABCD 2345» — тот же код. */
const toCode = (text: string) => text.toUpperCase().replace(/[\s-]/g, '');

/** 2027-01-12 → «вт 12.01» */
const day = (date: string) =>
  `${weekdayLabel(new Date(`${date}T00:00:00Z`).getUTCDay() || 7)} ${date.slice(8)}.${date.slice(5, 7)}`;

/** Что нужно боту из обновления Telegram. */
export interface TelegramUpdate {
  message?: { text?: string; chat?: { id?: number; type?: string } };
}

/**
 * Бот для родителей (SPEC.md, раздел 10). Данные берёт из тех же сервисов, что и CRM,
 * с правами студента — ребёнка этого родителя: чужое не отдаст сам сервис.
 */
@Injectable()
export class TelegramService {
  private readonly logger = new Logger(TelegramService.name);
  private bot: { name: string | null; at: number } | undefined;

  constructor(
    private readonly parents: ParentsService,
    private readonly lessons: LessonsService,
    private readonly attendance: AttendanceService,
    private readonly billing: BillingService,
  ) {}

  /** Ответ на сообщение или null, если отвечать не на что. */
  async reply(update: TelegramUpdate): Promise<{ chatId: number; text: string } | null> {
    const chatId = update?.message?.chat?.id;
    if (typeof chatId !== 'number' || !Number.isSafeInteger(chatId)) return null;
    // В группе ответ увидели бы посторонние
    if (update.message!.chat!.type !== 'private') return null;
    const text = typeof update.message!.text === 'string' ? update.message!.text : '';
    try {
      return { chatId, text: (await this.answer(chatId, text.trim())).slice(0, MAX_TEXT) };
    } catch (e) {
      // Текст сообщения не пишем: в нём может быть код привязки
      this.logger.error(`Бот не смог ответить: ${describeError(e)}`);
      return { chatId, text: 'Не получилось получить данные. Попробуйте ещё раз через минуту.' };
    }
  }

  private async answer(chatId: number, text: string): Promise<string> {
    const [, command, rest = ''] = /^\/(\w+)(?:@\w+)?(?:\s+([\s\S]*))?$/.exec(text) ?? [];
    const code = toCode(command?.toLowerCase() === 'start' ? rest : command ? '' : text);
    // Код можно прислать и без /start: многие сначала нажимают «Запустить», а потом пишут код
    if (code && (command || CODE.test(code))) return this.link(chatId, code);

    const parent = await this.parents.byChat(chatId);
    if (!parent) return HOW_TO_LINK;
    switch (command?.toLowerCase()) {
      case 'schedule':
        return this.schedule(parent);
      case 'debt':
        return this.debt(parent);
      case 'absences':
        return this.absences(parent);
      case 'start':
      case 'help':
        return `Вы видите данные студента: ${parent.studentName}.\n\n${COMMANDS}`;
      default:
        return `Я понимаю только команды:\n\n${COMMANDS}`;
    }
  }

  private async link(chatId: number, code: string): Promise<string> {
    const parent = CODE.test(code) ? await this.parents.link(chatId, code) : null;
    if (parent) {
      return `Готово! Теперь здесь видны данные студента: ${parent.studentName}.\n\n${COMMANDS}`;
    }
    const current = await this.parents.byChat(chatId);
    return (
      'Код не подошёл: он неверный или уже использован. Попросите у менеджера новый код.' +
      (current ? `\n\nСейчас вы видите данные студента: ${current.studentName}.` : '')
    );
  }

  private async schedule(parent: LinkedParent): Promise<string> {
    const from = today();
    const lessons = await this.lessons.list(asStudent(parent), parse(LessonsQuery, { from, to: addDays(from, 6) }));
    const title = `${parent.studentName}: расписание на неделю`;
    if (lessons.length === 0) return `${title}\n\nВ ближайшие 7 дней уроков нет.`;
    return `${title}\n\n${lessons
      .map(
        (l) =>
          `${day(l.date)}, ${l.startTime}–${l.endTime} — ${l.groupName}, ауд. ${l.roomName}` +
          (l.status === 'cancelled' ? ' (отменён)' : ''),
      )
      .join('\n')}`;
  }

  private async debt(parent: LinkedParent): Promise<string> {
    const { charged, paid, debt } = (await this.billing.mine(asStudent(parent))).balance;
    const total = !/[1-9]/.test(debt)
      ? 'Долга нет'
      : debt.startsWith('-')
        ? `Долга нет, переплата ${formatMoney(debt.slice(1))}`
        : `Долг: ${formatMoney(debt)}`;
    return `${parent.studentName}\n\n${total}\nНачислено: ${formatMoney(charged)}\nОплачено: ${formatMoney(paid)}`;
  }

  private async absences(parent: LinkedParent): Promise<string> {
    const from = addDays(today(), -ABSENCE_DAYS);
    const recent = (await this.attendance.mine(asStudent(parent))).items.filter((i) => i.date >= from);
    const missed = recent.filter((i) => isMissed(i.status));
    const title = `${parent.studentName}: пропуски за ${ABSENCE_DAYS} дней`;
    // Без отметок «пропусков нет» прозвучало бы как «на всех уроках был»
    if (recent.length === 0) return `${title}\n\nПосещаемость за это время ещё не отмечена.`;
    if (missed.length === 0) return `${title}\n\nПропусков нет. Отмечено уроков: ${recent.length}.`;
    return `${title}\n\nПропущено ${missed.length} из ${recent.length} отмеченных уроков:\n${missed
      .map((i) => `${day(i.date)}, ${i.startTime} — ${i.groupName} (${ATTENDANCE_LABELS[i.status].toLowerCase()})`)
      .join('\n')}`;
  }

  /** Имя бота для ссылки t.me. Страница студента открывается и без него, поэтому любая ошибка — просто null. */
  async botName(): Promise<string | null> {
    const token = process.env.TELEGRAM_BOT_TOKEN;
    if (!token) return null;
    if (this.bot && (this.bot.name || Date.now() - this.bot.at < BOT_NAME_RETRY_MS)) return this.bot.name;
    let name: string | null = null;
    try {
      const res = await fetch(`https://api.telegram.org/bot${token}/getMe`, { signal: AbortSignal.timeout(3000) });
      name = ((await res.json()) as { result?: { username?: string } }).result?.username ?? null;
    } catch {
      // Саму ошибку не пишем: в адресе запроса токен
      this.logger.warn('Telegram не ответил на getMe');
    }
    this.bot = { name, at: Date.now() };
    return name;
  }
}

const today = () => toLocal(new Date(), timeZone()).date;

/** Родитель видит ровно то же, что и сам ребёнок в разделе «Моя учёба». */
const asStudent = (p: LinkedParent): AuthUser => ({
  id: p.id,
  email: '',
  fullName: p.studentName,
  role: 'student',
  studentId: p.studentId,
});
