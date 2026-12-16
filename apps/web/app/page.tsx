import Link from 'next/link';

export default function HomePage() {
  return (
    <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center gap-6 p-6">
      <h1 className="text-2xl font-semibold">Учебный центр</h1>
      <p className="text-text-muted">
        Здесь появятся курсы и чат-консультант для будущих студентов. Сотрудники и студенты входят в CRM.
      </p>
      <div>
        <Link href="/login" className="inline-flex h-9 items-center rounded-md bg-primary px-4 font-medium text-white hover:bg-primary-hover">
          Войти в CRM
        </Link>
      </div>
    </main>
  );
}
