import type { MyAttendanceDto } from '@crm/shared';
import { AttendanceBadge, percentText } from '@/components/attendance-badge';
import { apiServerFetch } from '@/lib/api-server';
import { formatDate } from '@/lib/week';

export async function MyAttendance() {
  const res = await apiServerFetch('/me/attendance');
  if (!res.ok) {
    return (
      <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-danger">
        Не удалось загрузить посещаемость. Обновите страницу.
      </p>
    );
  }
  const data: MyAttendanceDto = await res.json();
  const { present, late, absent, excused } = data.counts;

  return (
    <section className="space-y-3 rounded-lg border border-border bg-surface p-4">
      <h2 className="text-lg font-semibold">Моя посещаемость</h2>
      {data.items.length === 0 ? (
        <p className="text-text-muted">Отметок пока нет.</p>
      ) : (
        <>
          <p>
            <span className="text-[28px] leading-9 font-semibold tabular-nums">{percentText(data.percent)}</span>{' '}
            <span className="text-text-muted">
              Уроков: {data.items.length}, пропусков: {absent + excused}
              {excused > 0 && ` (по уважительной причине: ${excused})`}, посещено: {present + late}
              {late > 0 && ` (с опозданием: ${late})`}
            </span>
          </p>
          <div className="max-h-96 overflow-auto">
            <table className="w-full">
              <thead className="sticky top-0 bg-surface-muted text-left text-xs text-text-muted">
                <tr>
                  <th className="px-4 py-2 font-medium">Дата</th>
                  <th className="px-4 py-2 font-medium">Группа</th>
                  <th className="px-4 py-2 font-medium">Отметка</th>
                </tr>
              </thead>
              <tbody>
                {data.items.map((i) => (
                  <tr key={i.lessonId} className="h-11 border-t border-border">
                    <td className="px-4 tabular-nums">
                      {formatDate(i.date)} {i.startTime}
                    </td>
                    <td className="px-4">{i.groupName}</td>
                    <td className="px-4">
                      <AttendanceBadge status={i.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
