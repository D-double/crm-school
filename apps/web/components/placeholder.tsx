export function Placeholder({ title, step, children }: { title: string; step: string; children?: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h1 className="text-2xl font-semibold">{title}</h1>
      {children}
      <div className="rounded-lg border border-border bg-surface p-4 text-text-muted">
        Раздел появится на шаге «{step}» (SPEC.md, раздел 13).
      </div>
    </section>
  );
}
