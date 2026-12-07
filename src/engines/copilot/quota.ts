import type { AiQuotaConfig, AiUsageLedgerEntry } from "@/domain/types";

export interface QuotaReservationResult {
  allowed: boolean;
  reason?: string;
  usedCallsInMonth: number;
  remainingCalls: number;
  usedCostUsdMicros: bigint;
  remainingBudgetUsdMicros: bigint;
}

/**
 * Validação de cota e teto mensal de IA (Seção 17 & Casos D03, D08, D19).
 * Avalia chamadas concorrentes acumuladas no mês antes de autorizar consumo externo.
 */
export function evaluateAndReserveQuota(params: {
  config: AiQuotaConfig;
  usageLedger: readonly AiUsageLedgerEntry[];
  usageMonth: string; // YYYY-MM
  estimatedInputTokens: number;
  estimatedOutputTokens: number;
  estimatedCostUsdMicros: bigint;
}): QuotaReservationResult {
  const {
    config,
    usageLedger,
    usageMonth,
    estimatedInputTokens,
    estimatedOutputTokens,
    estimatedCostUsdMicros,
  } = params;

  const monthEntries = usageLedger.filter(
    (e) => e.householdId === config.householdId && e.usageMonth === usageMonth,
  );
  const usedCallsInMonth = monthEntries.reduce((acc, e) => acc + e.callsCount, 0);
  const usedCostUsdMicros = monthEntries.reduce((acc, e) => acc + e.estimatedCostUsdMicros, 0n);

  const remainingCalls = Math.max(0, config.monthlyCallLimit - usedCallsInMonth);
  const remainingBudgetUsdMicros =
    config.monthlyBudgetUsdMicros > usedCostUsdMicros
      ? config.monthlyBudgetUsdMicros - usedCostUsdMicros
      : 0n;

  if (!config.isEnabled || !config.familyConsentGranted) {
    return {
      allowed: false,
      reason: "AI_CONSENT_REQUIRED: cota ou consentimento familiar desativado.",
      usedCallsInMonth,
      remainingCalls,
      usedCostUsdMicros,
      remainingBudgetUsdMicros,
    };
  }

  if (estimatedInputTokens + estimatedOutputTokens > config.perOperationMaxTokens) {
    return {
      allowed: false,
      reason: `AI_OPERATION_TOKEN_LIMIT_EXCEEDED: operação excede ${config.perOperationMaxTokens} tokens.`,
      usedCallsInMonth,
      remainingCalls,
      usedCostUsdMicros,
      remainingBudgetUsdMicros,
    };
  }

  if (usedCallsInMonth + 1 > config.monthlyCallLimit) {
    return {
      allowed: false,
      reason: `AI_QUOTA_EXCEEDED: limite mensal de ${config.monthlyCallLimit} chamadas atingido (D08).`,
      usedCallsInMonth,
      remainingCalls: 0,
      usedCostUsdMicros,
      remainingBudgetUsdMicros,
    };
  }

  if (usedCostUsdMicros + estimatedCostUsdMicros > config.monthlyBudgetUsdMicros) {
    return {
      allowed: false,
      reason: "AI_QUOTA_EXCEEDED: teto financeiro mensal de IA atingido (D08).",
      usedCallsInMonth,
      remainingCalls,
      usedCostUsdMicros,
      remainingBudgetUsdMicros: 0n,
    };
  }

  return {
    allowed: true,
    usedCallsInMonth,
    remainingCalls,
    usedCostUsdMicros,
    remainingBudgetUsdMicros,
  };
}
