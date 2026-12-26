import { ATTENDANCE_LABELS, type AttendanceStatus } from '@crm/shared';

/** Цвет и значок всегда вместе с текстом (DESIGN.md, раздел 1). */
export const ATTENDANCE_STYLE: Record<AttendanceStatus, { icon: string; className: string }> = {
  present: { icon: '✓', className: 'bg-success-soft text-success' },
  absent: { icon: '✕', className: 'bg-danger-soft text-danger' },
  late: { icon: '⏱', className: 'bg-warning-soft text-warning' },
  excused: { icon: 'ⓘ', className: 'bg-primary-soft text-primary-hover' },
};

export function AttendanceBadge({ status }: { status: AttendanceStatus }) {
  const { icon, className } = ATTENDANCE_STYLE[status];
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${className}`}>
      <span aria-hidden>{icon}</span> {ATTENDANCE_LABELS[status]}
    </span>
  );
}

export const percentText = (percent: number | null) => (percent === null ? '—' : `${percent}%`);
