"use client";

import { useEffect, useSyncExternalStore } from "react";
import { Moon, Sun } from "lucide-react";

const eventName = "finance-theme-change";
const key = "stravix-finance-theme";
function getTheme() { return document.documentElement.dataset.financeTheme === "light" ? "light" : "dark"; }
function subscribe(notify: () => void) {
  window.addEventListener(eventName, notify);
  return () => window.removeEventListener(eventName, notify);
}
function applyTheme(theme: "dark" | "light") {
  document.documentElement.dataset.financeTheme = theme;
  window.dispatchEvent(new Event(eventName));
}
export function FinanceThemeToggle({ compact = false }: { compact?: boolean }) {
  const theme = useSyncExternalStore(subscribe, getTheme, () => "dark" as const);
  useEffect(() => {
    try { const saved = localStorage.getItem(key); if (saved === "light" || saved === "dark") applyTheme(saved); } catch { /* storage unavailable */ }
  }, []);
  const next = theme === "dark" ? "light" : "dark";
  const Icon = theme === "dark" ? Sun : Moon;
  const label = theme === "dark" ? "Ativar tema claro" : "Ativar tema escuro";
  return <button type="button" aria-label={label} title={label} onClick={() => { applyTheme(next); try { localStorage.setItem(key, next); } catch { /* preference is still applied */ } }} className={`inline-flex items-center gap-2 rounded-lg border border-current/15 px-2 py-1.5 text-xs font-medium hover:bg-white/10 ${compact ? "" : "w-full"}`}><Icon className="h-4 w-4 shrink-0" aria-hidden="true" />{compact ? null : label}</button>;
}
