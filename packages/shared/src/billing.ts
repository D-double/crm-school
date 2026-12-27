import { z } from 'zod';
import { CURRENCY, isoDate } from './schedule';

export const PAYMENT_METHODS = ['cash', 'card', 'transfer'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];
export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: 'Наличные',
  card: 'Карта',
  transfer: 'Перевод',
};

/** Деньги везде строкой («700000.00»), как их отдаёт numeric из базы: без float и ошибок округления. */
const AMOUNT_MESSAGE = 'Сумма — число больше нуля, не больше двух знаков после запятой';
const amount = z
  .union([z.string(), z.number()], { error: 'Укажите сумму' })
  .transform((v) => String(v).replace(/\s/g, '').replace(',', '.'))
  .refine((v) => /^\d{1,10}(\.\d{1,2})?$/.test(v) && /[1-9]/.test(v), AMOUNT_MESSAGE);

export const PaymentInput = z.object({
  studentId: z.uuid('Выберите студента'),
  amount,
  paidAt: isoDate('Укажите дату оплаты'),
  method: z.enum(PAYMENT_METHODS, { error: 'Выберите способ оплаты' }),
  comment: z
    .string()
    .trim()
    .max(500, 'Комментарий — не длиннее 500 символов')
    .nullish()
    .transform((v) => v || null),
});
export type PaymentInput = z.infer<typeof PaymentInput>;

export const ChargeRunQuery = z.object({
  period: z.string({ error: 'Укажите месяц' }).regex(/^20\d{2}-(0[1-9]|1[0-2])$/, 'Месяц в формате ГГГГ-ММ'),
});
export type ChargeRunQuery = z.infer<typeof ChargeRunQuery>;

export const BalancesQuery = z.object({ groupId: z.uuid('Неверная группа').optional() });
export type BalancesQuery = z.infer<typeof BalancesQuery>;

/** Начислено, оплачено и долг. Долг больше нуля — студент должен, меньше — переплата. */
export interface Balance {
  charged: string;
  paid: string;
  debt: string;
}

export interface StudentBalanceDto extends Balance {
  studentId: string;
  fullName: string;
  phone: string | null;
  groups: string[];
}

export interface DebtorsDto {
  totalDebt: string;
  items: StudentBalanceDto[];
}

export interface ChargeDto {
  id: string;
  /** Месяц, ГГГГ-ММ */
  period: string;
  groupName: string;
  courseName: string;
  amount: string;
}

export interface PaymentDto {
  id: string;
  studentId: string;
  studentName: string;
  amount: string;
  /** Дата оплаты, ГГГГ-ММ-ДД */
  paidAt: string;
  method: PaymentMethod;
  acceptedBy: string | null;
  comment: string | null;
}

/** Свои деньги студента: без служебных полей (кто принял и комментарий менеджера). */
export interface MyBillingDto {
  balance: Balance;
  charges: ChargeDto[];
  payments: Array<Pick<PaymentDto, 'id' | 'amount' | 'paidAt' | 'method'>>;
}

export interface StudentBillingDto {
  student: { id: string; fullName: string; phone: string | null };
  balance: Balance;
  charges: ChargeDto[];
  payments: PaymentDto[];
}

/** «-300000.00» → «−300 000 сум». Копейки показываем, только если они есть. */
export function formatMoney(value: string): string {
  const [, sign, whole, cents] = /^(-?)(\d+)(?:\.(\d+))?$/.exec(value) ?? [];
  if (whole === undefined) return value;
  const fraction = cents && /[1-9]/.test(cents) ? `,${cents.padEnd(2, '0')}` : '';
  return `${sign ? '−' : ''}${whole.replace(/\B(?=(\d{3})+$)/g, '\u00a0')}${fraction}\u00a0${CURRENCY}`;
}

const MONTHS = [
  'январь', 'февраль', 'март', 'апрель', 'май', 'июнь',
  'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь',
];
/** «2026-12» → «декабрь 2026» */
export function formatPeriod(period: string): string {
  const [year, month] = period.split('-');
  return `${MONTHS[Number(month) - 1] ?? '?'} ${year}`;
}
