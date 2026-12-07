"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  ArrowLeftRight,
  Brain,
  Calendar,
  Compass,
  CreditCard,
  FileSpreadsheet,
  Home,
  Landmark,
  LogOut,
  Plus,
  Settings,
  ShieldCheck,
  Target,
  Users,
  WifiOff,
} from "lucide-react";

const PRIMARY_NAV = [
  { href: "/", label: "Início", icon: Home },
  { href: "/movimentacoes", label: "Movimentações", icon: ArrowLeftRight },
  { href: "/planejamento", label: "Planejamento", icon: Compass },
  { href: "/objetivos", label: "Objetivos", icon: Target },
  { href: "/inteligencia", label: "Inteligência", icon: Brain },
];

const SECONDARY_NAV = [
  { href: "/contas", label: "Contas", icon: Landmark },
  { href: "/cartoes", label: "Cartões", icon: CreditCard },
  { href: "/calendario", label: "Calendário", icon: Calendar },
  { href: "/importacao", label: "Importação CSV", icon: FileSpreadsheet },
  { href: "/familia", label: "Família", icon: Users },
  { href: "/onboarding", label: "Diagnóstico", icon: Compass },
  { href: "/configuracoes", label: "Privacidade e Ajustes", icon: Settings },
  { href: "/login", label: "Sessão e Acesso", icon: LogOut },
];

export function AppShell({
  children,
  householdName,
  isDemoData,
  onQuickEntry,
}: {
  children: React.ReactNode;
  householdName: string;
  isDemoData?: boolean;
  onQuickEntry?: () => void;
}) {
  const pathname = usePathname();
  const isOffline = useSyncExternalStore(
    (onStoreChange) => {
      window.addEventListener("offline", onStoreChange);
      window.addEventListener("online", onStoreChange);
      return () => {
        window.removeEventListener("offline", onStoreChange);
        window.removeEventListener("online", onStoreChange);
      };
    },
    () => !navigator.onLine,
    () => false,
  );

  return (
    <div className="min-h-screen bg-[var(--vita-canvas)] text-[var(--vita-text-primary)] lg:flex">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-[var(--vita-border)] lg:bg-[var(--vita-surface)] lg:px-4 lg:py-6">
        <div className="mb-6 px-2">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[var(--vita-brand)] font-display text-lg font-bold text-[var(--vita-on-brand)]">
              V
            </span>
            <div>
              <p className="font-display text-base font-bold leading-tight">VITA Finance</p>
              <p className="text-xs text-[var(--vita-text-secondary)]">{householdName}</p>
            </div>
          </Link>
          {isDemoData ? (
            <div className="mt-3 rounded-lg border border-dashed border-[var(--vita-warning)]/50 bg-[var(--vita-warning)]/10 px-2.5 py-1.5 text-xs font-medium text-[var(--vita-warning-text)]">
              Modo Demonstração
            </div>
          ) : null}
        </div>

        <nav aria-label="Navegação principal" className="space-y-1">
          {PRIMARY_NAV.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href;
            return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
                  active
                    ? "bg-[var(--vita-brand)] text-[var(--vita-on-brand)]"
                    : "text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)] hover:text-[var(--vita-text-primary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="mt-6 border-t border-[var(--vita-border)] pt-5">
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--vita-text-secondary)]">
            Operação &amp; Família
          </p>
          <nav aria-label="Recursos secundários" className="space-y-1">
            {SECONDARY_NAV.map((item) => {
              const Icon = item.icon;
              const active = pathname === item.href;
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className={`flex items-center gap-3 rounded-xl px-3 py-2 text-sm transition-colors ${
                    active
                      ? "bg-[var(--vita-subtle)] font-semibold text-[var(--vita-text-primary)]"
                      : "text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)] hover:text-[var(--vita-text-primary)]"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        <div className="mt-auto pt-6">
          {onQuickEntry ? (
            <button
              type="button"
              onClick={onQuickEntry}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[var(--vita-brand)] px-4 py-3 text-sm font-semibold text-[var(--vita-on-brand)] shadow-sm transition hover:opacity-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Lançamento rápido</span>
            </button>
          ) : null}
          <div className="mt-4 flex items-center gap-2 px-2 text-xs text-[var(--vita-text-secondary)]">
            <ShieldCheck className="h-4 w-4 text-[var(--vita-positive)]" aria-hidden="true" />
            <span>Ledger determinístico ativo</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--vita-border)] bg-[var(--vita-surface)]/95 px-4 py-3 backdrop-blur lg:hidden">
          <Link href="/" className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-xl bg-[var(--vita-brand)] font-display text-sm font-bold text-[var(--vita-on-brand)]">
              V
            </span>
            <div>
              <p className="font-display text-sm font-bold leading-none">VITA Finance</p>
              <p className="mt-0.5 text-[11px] text-[var(--vita-text-secondary)]">{householdName}</p>
            </div>
          </Link>
          <div className="flex items-center gap-2">
            <Link
              href="/contas"
              className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--vita-text-primary)]"
            >
              Contas
            </Link>
            <Link
              href="/cartoes"
              className="rounded-lg bg-[var(--vita-subtle)] px-2.5 py-1.5 text-xs font-medium text-[var(--vita-text-primary)]"
            >
              Cartões
            </Link>
            <Link
              href="/configuracoes"
              aria-label="Configurações e Privacidade"
              className="rounded-lg p-1.5 text-[var(--vita-text-secondary)] hover:bg-[var(--vita-subtle)]"
            >
              <Settings className="h-4 w-4" />
            </Link>
          </div>
        </header>

        {isOffline ? (
          <div
            role="status"
            className="mx-auto mt-3 flex w-full max-w-6xl items-center gap-2 rounded-2xl border border-[var(--vita-warning)]/40 bg-[var(--vita-warning)]/10 px-4 py-2 text-xs font-semibold text-[var(--vita-warning-text)] sm:px-6 lg:px-8"
          >
            <WifiOff className="h-4 w-4 shrink-0" aria-hidden="true" />
            <span>
              Modo offline detectado: apenas navegação em cache; nenhuma gravação financeira local em navegador foi ativada.
            </span>
          </div>
        ) : null}

        <main className="mx-auto w-full max-w-6xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:pb-12 lg:pt-8">
          {children}
        </main>
      </div>

      {/* Mobile Floating Action Button (FAB) */}
      {onQuickEntry ? (
        <button
          type="button"
          onClick={onQuickEntry}
          aria-label="Novo lançamento rápido"
          data-testid="fab-quick-entry"
          className="fixed bottom-20 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[var(--vita-brand)] text-[var(--vita-on-brand)] shadow-lg transition hover:scale-105 lg:hidden"
        >
          <Plus className="h-6 w-6" aria-hidden="true" />
        </button>
      ) : null}

      {/* Mobile Bottom Navigation (5 Destinos) */}
      <nav
        aria-label="Navegação móvel"
        className="fixed inset-x-0 bottom-0 z-20 grid grid-cols-5 border-t border-[var(--vita-border)] bg-[var(--vita-surface)]/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden"
      >
        {PRIMARY_NAV.map((item) => {
          const Icon = item.icon;
          const active = pathname === item.href;
          return (
              <Link
                key={item.href}
                href={item.href}
                className={`flex min-w-0 flex-col items-center justify-center gap-1 px-1 py-2.5 text-[10px] font-medium tracking-tight ${
                  active ? "text-[var(--vita-brand)]" : "text-[var(--vita-text-secondary)]"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span className="max-w-full truncate">{item.label}</span>
              </Link>
          );
        })}
      </nav>
    </div>
  );
}
