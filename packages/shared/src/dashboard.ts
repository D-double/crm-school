import type { StudentBalanceDto } from './billing';
import type { LeadStatus } from './leads';

/** Рабочие часы аудиторий: от них считается загрузка. Центр открыт каждый день с 09:00 до 21:00. */
export const ROOM_HOURS_PER_DAY = 12;

export interface PeriodDto {
  from: string;
  to: string;
}

/** Главная админа. Период действует на лиды, выручку, посещаемость и аудитории; долг — на конец периода, студенты — на сегодня. */
export interface DashboardDto {
  period: PeriodDto;
  /** Столько же дней прямо перед периодом — для сравнения */
  previous: PeriodDto;
  leads: {
    created: number;
    previousCreated: number;
    /**
     * Лиды, созданные за период. current — сейчас на этом этапе (как в колонке на доске),
     * reached — дошли до этапа: стоят на нём или дальше.
     */
    funnel: Array<{ status: LeadStatus; current: number; reached: number }>;
  };
  activeStudents: number;
  revenue: {
    total: string;
    previousTotal: string;
    /** Целые месяцы: не меньше 12, последний — месяц конца периода */
    months: Array<{ month: string; amount: string }>;
  };
  /** На конец периода: начислено и оплачено с самого начала по period.to включительно */
  debt: { total: string; debtors: number; top: StudentBalanceDto[] };
  attendance: {
    /** По всем отметкам за период, та же формула, что в отчёте по группе */
    percent: number | null;
    previousPercent: number | null;
    groups: Array<{ groupId: string; groupName: string; percent: number; marked: number; missed: number }>;
  };
  rooms: Array<{ roomId: string; roomName: string; lessons: number; minutes: number; percent: number }>;
}
