import { centsToJsonString, type Cents } from "@/domain/money";
import type { MonthlyClosure } from "@/domain/types";
import type { EngineResult } from "@/engines/contracts";

export const CLOSURE_VERSION = "closure-v1.0.0";

export interface ClosureChecklist {
  hasIncomeMappedOrConfirmed: boolean;
  hasZeroReconciliationDiff: boolean;
  pendingAccountsCount: number;
  overdueStatementsCount: number;
  budgetApprovedForMonth: boolean;
}

export interface ClosureSummarySnapshot {
  cycleYear: number;
  cycleMonth: number;
  v1ConsumptionCents: string;
  v2CommitmentsCents: string;
  v3InflowsCents: string;
  v3OutflowsCents: string;
  v3NetCashFlowCents: string;
  netWorthCents: string;
  totalDebtBalanceCents: string;
  totalReservesCents: string;
  reconciliationDiffCents: string;
  checklist: ClosureChecklist;
  notes: string[];
}

/**
 * Avalia elegibilidade e gera snapshot executivo de Fechamento Mensal.
 * Nunca marca isReconciled = true quando houver divergência de conciliação não resolvida.
 */
export function buildMonthlyClosureSnapshot(params: {
  cycleYear: number;
  cycleMonth: number;
  totalReconciliationDiffCents: Cents;
  v1ConsumptionCents: Cents;
  v2CommitmentsCents: Cents;
  v3InflowsCents: Cents;
  v3OutflowsCents: Cents;
  netWorthCents: Cents;
  totalDebtBalanceCents: Cents;
  totalReservesCents: Cents;
  checklist: ClosureChecklist;
  traceId?: string;
}): EngineResult<{
  isReconciled: boolean;
  reconciliationDiffCents: Cents;
  snapshot: ClosureSummarySnapshot;
}> {
  const {
    cycleYear,
    cycleMonth,
    totalReconciliationDiffCents,
    v1ConsumptionCents,
    v2CommitmentsCents,
    v3InflowsCents,
    v3OutflowsCents,
    netWorthCents,
    totalDebtBalanceCents,
    totalReservesCents,
    checklist,
    traceId = `closure-${cycleYear}-${cycleMonth}`,
  } = params;

  const isReconciled = totalReconciliationDiffCents === 0n && checklist.hasZeroReconciliationDiff;
  const notes: string[] = [];
  if (!isReconciled) {
    notes.push(
      `Existem diferenças de conciliação de ${totalReconciliationDiffCents.toString()} centavos; o mês foi registrado como fechado com pendência de conciliação.`,
    );
  }
  if (checklist.overdueStatementsCount > 0) {
    notes.push(`Há ${checklist.overdueStatementsCount} fatura(s) em atraso ou pendente(s) no fechamento.`);
  }

  return {
    meta: {
      engineId: "closure.monthly",
      version: CLOSURE_VERSION,
      computedAt: new Date().toISOString(),
      dataNature: isReconciled ? "realized" : "unreconciled",
      coverageRatio: 1,
      assumptions: [
        "Fechamento mensal preserva snapshot versionado imutável; reaberturas geram nova versão auditada.",
      ],
      limitations: notes,
      traceId,
    },
    data: {
      isReconciled,
      reconciliationDiffCents: totalReconciliationDiffCents,
      snapshot: {
        cycleYear,
        cycleMonth,
        v1ConsumptionCents: centsToJsonString(v1ConsumptionCents),
        v2CommitmentsCents: centsToJsonString(v2CommitmentsCents),
        v3InflowsCents: centsToJsonString(v3InflowsCents),
        v3OutflowsCents: centsToJsonString(v3OutflowsCents),
        v3NetCashFlowCents: centsToJsonString(v3InflowsCents - v3OutflowsCents),
        netWorthCents: centsToJsonString(netWorthCents),
        totalDebtBalanceCents: centsToJsonString(totalDebtBalanceCents),
        totalReservesCents: centsToJsonString(totalReservesCents),
        reconciliationDiffCents: centsToJsonString(totalReconciliationDiffCents),
        checklist,
        notes,
      },
    },
  };
}

/**
 * Reabre um fechamento mensal exigindo motivo explícito e preservando o histórico versionado.
 */
export function reopenMonthlyClosure(params: {
  existing: MonthlyClosure;
  reopenedBy: string;
  reason: string;
  nowIso: string;
}): MonthlyClosure {
  if (!params.reason.trim()) {
    throw new Error("Motivo da reabertura do fechamento mensal é obrigatório.");
  }
  if (params.existing.status !== "closed") {
    throw new Error("Somente um fechamento em status 'closed' pode ser reaberto.");
  }
  return {
    ...params.existing,
    status: "reopened",
    reopenedBy: params.reopenedBy,
    reopenedAt: params.nowIso,
    reopenReason: params.reason.trim(),
  };
}
