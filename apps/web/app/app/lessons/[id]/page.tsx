import Link from 'next/link';
import { notFound } from 'next/navigation';
import { weekdayLabel, type LessonAttendanceDto } from '@crm/shared';
import { apiServerFetch } from '@/lib/api-server';
import { formatDate } from '@/lib/week';
import { AttendanceForm } from './attendance-form';

export default async function LessonPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const res = await apiServerFetch(`/lessons/${encodeURIComponent(id)}/attendance`);
  if (res.status === 404 || res.status === 400) notFound(); // нет такого урока или он чужой
  if (!res.ok) throw new Error(`API урока: ${res.status}`);
  const { lesson: l, lockedReason, students }: LessonAttendanceDto = await res.json();

  return (
    <section className="max-w-3xl space-y-4">
      <Link href={`/app/schedule?week=${l.date}`} className="text-primary hover:underline">
        ← К расписанию
      </Link>
      <div>
        <h1 className="text-2xl font-semibold">Урок группы {l.groupName}</h1>
        <p className="text-text-muted tabular-nums">
          {weekdayLabel(new Date(`${l.date}T00:00:00Z`).getUTCDay() || 7)}, {formatDate(l.date)}, {l.startTime}–{l.endTime}{' '}
          · ауд. {l.roomName} · {l.courseName} · {l.teacherName ?? 'без преподавателя'}
        </p>
      </div>
      <AttendanceForm key={l.id} lessonId={l.id} lockedReason={lockedReason} initial={students} />
    </section>
  );
}
