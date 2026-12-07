import type { CycleELongitudinalContract } from "@/domain/types";

export const CYCLE_E_PREP_VERSION = "cycle-e-prep-v1.0.0";

/**
 * Contratos preparatórios para o Ciclo E — VITA FUTURE (Seção 29).
 * Funcionalidades que dependem de histórico familiar longitudinal real permanecem desacopladas
 * e não bloqueiam a Release Candidate 1.0.
 */
export function evaluateCycleEReadiness(params: {
  fullMonthsAvailable: number;
  hasVerifiedSavingsHistory: boolean;
  hasReceiptItemsHistory: boolean;
}): CycleELongitudinalContract {
  const { fullMonthsAvailable, hasVerifiedSavingsHistory, hasReceiptItemsHistory } = params;

  return {
    contractVersion: CYCLE_E_PREP_VERSION,
    requiresRealHistoryMonths: 24,
    capabilities: [
      {
        key: "longitudinal_learning",
        ready: fullMonthsAvailable >= 6 && hasVerifiedSavingsHistory,
        prerequisite: "Ao menos 6 meses completos reais com economia verificada.",
      },
      {
        key: "validated_annual_seasonality",
        ready: fullMonthsAvailable >= 24,
        prerequisite: "Ao menos 24 meses completos reais (2 ciclos anuais completos).",
      },
      {
        key: "supermarket_unit_price_intelligence",
        ready: hasReceiptItemsHistory,
        prerequisite: "Cadastro opcional de itens detalhados de cupom/nota fiscal.",
      },
      {
        key: "open_finance_sync",
        ready: false,
        prerequisite: "Integração Open Finance desacoplada com autorização explícita no Ciclo E.",
      },
    ],
    openFinanceConsentRequired: true,
    predictiveAccuracyVerifiedInProd: false,
  };
}
