"use client";

import { CheckCircle2, Clock, Compass, HelpCircle, LineChart, AlertTriangle } from "lucide-react";
import type { DataNature } from "@/domain/types";

const CONFIG: Record<
  DataNature,
  { label: string; style: string; icon: typeof CheckCircle2 }
> = {
  realized: {
    label: "Realizado",
    style: "border-[var(--vita-positive)]/35 bg-[var(--vita-positive)]/10 text-[var(--vita-positive-text)]",
    icon: CheckCircle2,
  },
  planned: {
    label: "Previsto",
    style: "border-dashed border-[var(--vita-warning)]/50 bg-[var(--vita-warning)]/10 text-[var(--vita-warning-text)]",
    icon: Clock,
  },
  estimated: {
    label: "Estimado",
    style: "border-dotted border-[var(--vita-warning)]/50 bg-[var(--vita-subtle)] text-[var(--vita-text-secondary)]",
    icon: Compass,
  },
  projected: {
    label: "Projetado",
    style: "border-dashed border-[var(--vita-projection)]/45 bg-[var(--vita-projection)]/10 text-[var(--vita-projection-text)]",
    icon: LineChart,
  },
  unreconciled: {
    label: "Não conciliado",
    style: "border-[var(--vita-risk)]/40 bg-[var(--vita-risk)]/10 text-[var(--vita-risk-text)]",
    icon: AlertTriangle,
  },
  unavailable: {
    label: "Indisponível",
    style: "border-[var(--vita-border)] bg-[var(--vita-subtle)] text-[var(--vita-text-secondary)]",
    icon: HelpCircle,
  },
};

export function DataNatureBadge({ nature }: { nature: DataNature }) {
  const cfg = CONFIG[nature];
  const Icon = cfg.icon;
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-medium ${cfg.style}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{cfg.label}</span>
    </span>
  );
}
