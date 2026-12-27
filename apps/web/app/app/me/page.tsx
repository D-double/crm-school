import { MyAttendance } from '@/components/my-attendance';
import { MyBilling } from '@/components/my-billing';
import { WeekSchedule } from '@/components/week-schedule';

export default async function MyStudyPage({ searchParams }: { searchParams: Promise<{ week?: string | string[] }> }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">Моё расписание</h1>
      <WeekSchedule apiPath="/me/schedule" pagePath="/app/me" week={(await searchParams).week} />
      <MyAttendance />
      <MyBilling />
    </section>
  );
}
