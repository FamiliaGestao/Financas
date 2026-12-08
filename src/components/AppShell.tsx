"use client";

import { useSyncExternalStore } from "react";
import Link from "next/link";
import { FinanceBrandMark } from "./FinanceBrandMark";
import { FinanceThemeToggle } from "./FinanceThemeToggle";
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
  { href: "/acessos", label: "Gestão de Acessos", icon: ShieldCheck },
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
      <aside data-testid="desktop-sidebar" className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-40 lg:flex lg:w-64 lg:min-h-0 lg:flex-col lg:border-r lg:border-[var(--stravix-sidebar-border)] lg:bg-[var(--stravix-sidebar-bg)]  lg:px-4 lg:py-6 lg:text-[var(--stravix-sidebar-text)]">
        <div className="mb-6 shrink-0 px-2">
          <Link href="/" className="flex items-center gap-2.5">
            <FinanceBrandMark size={32} />
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-base font-black tracking-tight leading-tight text-white">Stravix <span className="font-normal opacity-85">Finance</span></p>
              </div>
              <p className="mt-1 inline-flex items-center rounded-md border border-[var(--stravix-sidebar-border)] bg-[var(--stravix-sidebar-surface)] px-2 py-0.5 text-[11px] font-medium text-[#CBD5E1]">
                {householdName}
              </p>
            </div>
          </Link>
          {isDemoData ? (
            <div className="mt-3 rounded-lg border border-dashed border-amber-400/40 bg-amber-500/15 px-2.5 py-1.5 text-xs font-medium text-amber-200">
              Modo Demonstração
            </div>
          ) : null}
        </div>

        <div data-testid="sidebar-navigation-scroll" className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain [scrollbar-width:thin]">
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
                    ? "border border-[#8394CF]/25 bg-[var(--stravix-sidebar-surface)] text-white shadow-sm"
                    : "text-[var(--stravix-sidebar-muted)] hover:bg-white/5 hover:text-white"
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                <span>{item.label}</span>
                {active ? (
                  <span className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--stravix-accent-cyan)]" aria-hidden="true" />
                ) : null}
              </Link>
            );
          })}
        </nav>

        <div className="mt-6 border-t border-[var(--stravix-sidebar-border)] pt-5">
          <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-wider text-[var(--stravix-sidebar-muted)]">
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
                      ? "bg-white/10 font-semibold text-white"
                      : "text-[var(--stravix-sidebar-muted)] hover:bg-white/5 hover:text-white"
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                  <span>{item.label}</span>
                </Link>
              );
            })}
          </nav>
        </div>

        </div>

        <div className="shrink-0 pt-4">
          <FinanceThemeToggle />
          {onQuickEntry ? (
            <button
              type="button"
              onClick={onQuickEntry}
              className="flex w-full items-center justify-center gap-2 rounded-2xl bg-[image:var(--stravix-brand-gradient)] px-4 py-3 text-sm font-semibold text-white shadow-md transition hover:opacity-95"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>Lançamento rápido</span>
            </button>
          ) : null}
          <div className="mt-4 flex items-center gap-2 px-2 text-xs text-[var(--stravix-sidebar-muted)]">
            <ShieldCheck className="h-4 w-4 text-[#34D399]" aria-hidden="true" />
            <span>Ledger determinístico ativo</span>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div data-testid="app-content" className="flex min-w-0 flex-1 flex-col lg:ml-64">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-[var(--stravix-sidebar-border)] bg-[var(--stravix-sidebar-bg)]/95 px-4 py-3 text-white backdrop-blur lg:hidden">
          <Link href="/" className="flex items-center gap-2">
            <FinanceBrandMark size={28} />
            <div>
              <p className="text-sm font-black tracking-tight leading-none text-white">Stravix <span className="font-normal opacity-85">Finance</span></p>
              <p className="mt-0.5 text-[11px] text-[#CBD5E1]">{householdName}</p>
            </div>
          </Link>
          <div className="flex items-center gap-1.5">
            <FinanceThemeToggle compact />
            <Link
              href="/contas"
              className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/15"
            >
              Contas
            </Link>
            <Link
              href="/cartoes"
              className="rounded-lg bg-white/10 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-white/15"
            >
              Cartões
            </Link>
            <Link
              href="/configuracoes"
              aria-label="Configurações e Privacidade"
              className="rounded-lg p-1.5 text-[#CBD5E1] hover:bg-white/10 hover:text-white"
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
          className="fixed bottom-20 right-4 z-30 flex h-14 w-14 items-center justify-center rounded-full bg-[image:var(--stravix-brand-gradient)] text-white shadow-lg transition hover:scale-105 lg:hidden"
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
