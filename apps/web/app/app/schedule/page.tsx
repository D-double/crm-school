import { WeekSchedule } from '@/components/week-schedule';

export default async function SchedulePage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Расписание</h1>
      <WeekSchedule apiPath="/lessons" pagePath="/app/schedule" week={(await searchParams).week} />
    </section>
  );
}
