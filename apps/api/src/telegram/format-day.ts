import { weekdayLabel } from '@crm/shared';

/** 2027-01-12 → «вт 12.01» */
export const formatDay = (date: string) =>
  `${weekdayLabel(new Date(`${date}T00:00:00Z`).getUTCDay() || 7)} ${date.slice(8)}.${date.slice(5, 7)}`;
