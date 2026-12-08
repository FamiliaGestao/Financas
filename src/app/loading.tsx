export default function Loading() {
  return (
    <main aria-busy="true" aria-label="Carregando tela financeira" className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8">
      <p role="status" className="mb-5 text-sm font-medium text-[var(--vita-text-secondary)]">Carregando informações financeiras…</p>
      <div aria-hidden="true" className="space-y-4 motion-safe:animate-pulse">
        <div className="h-32 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)]" />
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="h-28 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)]" />
          <div className="h-28 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)]" />
        </div>
        <div className="h-48 rounded-2xl border border-[var(--vita-border)] bg-[var(--vita-surface)]" />
      </div>
    </main>
  );
}
