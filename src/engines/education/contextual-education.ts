import { formatBrl, sumCents, type Cents } from "@/domain/money";
import type {
  ContextualEducationCard,
  CostCreepFinding,
  FinancialReserve,
  SavingsVerificationResult,
} from "@/domain/types";
import type { BudgetEvaluationReport } from "@/engines/bie/budget";
import type { DebtManagementReport } from "@/engines/dme/debt";
import type { GoalPlanningReport } from "@/engines/gpe/goals";
import type { SafeToSpendReport } from "@/engines/safe-to-spend/safe-to-spend";

export const EDUCATION_VERSION = "edu-v1.0.0";

/**
 * Educação financeira determinística orientada a eventos reais da família (Seção 17).
 * Zero dependência de IA generativa.
 */
export function buildContextualEducationCards(params: {
  safeToSpend: SafeToSpendReport;
  budgetReport: BudgetEvaluationReport | null;
  debtReport: DebtManagementReport;
  hasHighCostDebt: boolean;
  goalReport: GoalPlanningReport;
  reserves: readonly FinancialReserve[];
  costCreepFindings: readonly CostCreepFinding[];
  savingsResults: readonly SavingsVerificationResult[];
  futureInstallmentsCents: Cents;
  monthlyIncomeCents: Cents;
}): ContextualEducationCard[] {
  const cards: ContextualEducationCard[] = [];
  const totalReserves = sumCents(params.reserves.map((r) => r.balanceCents));

  if (params.safeToSpend.untilEndOfMonth.cashDeficitRiskCents > 0n) {
    const risk = params.safeToSpend.untilEndOfMonth.cashDeficitRiskCents;
    cards.push({
      id: "edu-monthly-deficit",
      eventKey: "monthly_deficit",
      title: "Por que o déficit projetado exige proteção imediata do caixa",
      context: "Risco de saldo negativo antes do próximo recebimento.",
      explanation:
        "Quando compromissos confirmados superam o saldo líquido disponível no calendário, qualquer gasto extra amplia juros ou atrasos.",
      evidence: `Déficit projetado até o fim do mês: ${formatBrl(risk)}.`,
      example: "Postergar compras flexíveis de R$ 200 até a próxima entrada pode evitar cheque especial.",
      practicalAction: "Congelar despesas não essenciais até a próxima renda e conferir o fluxo no Planejamento.",
      potentialBenefit: `Evitar juros e zerar o risco de ${formatBrl(risk)}.`,
    });
  }

  if (
    params.monthlyIncomeCents > 0n &&
    params.futureInstallmentsCents * 10n >= params.monthlyIncomeCents * 3n
  ) {
    cards.push({
      id: "edu-excess-installments",
      eventKey: "excess_installments",
      title: "Efeito cascata de compras parceladas na renda futura",
      context: "Parcelamentos acumulados comprometem fatias relevantes dos próximos meses.",
      explanation:
        "Parcelas pequenas isoladas reduzem a margem de segurança dos meses seguintes mesmo quando o limite do cartão ainda parece disponível.",
      evidence: `Parcelas programadas identificadas: ${formatBrl(params.futureInstallmentsCents)}.`,
      example: "Evitar novos parcelamentos por 30 dias libera fôlego automático conforme parcelas atuais terminam.",
      practicalAction: "Consultar o avaliador 'Podemos comprar?' antes de parcelar novas despesas.",
      potentialBenefit: "Recuperar flexibilidade mensal no orçamento sem cortes bruscos.",
    });
  }

  if (params.hasHighCostDebt) {
    cards.push({
      id: "edu-interest-or-fees",
      eventKey: "interest_or_fees",
      title: "Custo composto de juros rotativos e cheque especial",
      context: "Modalidade de juros elevados ativa no cadastro de dívidas.",
      explanation:
        "Juros mensais elevados crescem muito acima da inflação e consomem a capacidade de poupança familiar.",
      evidence: `Comprometimento mensal estimado de dívidas: ${formatBrl(params.debtReport.totalMonthlyInstallmentsCents)}.`,
      example: "Trocar uma dívida de 12% a.m. por crédito consignado/parcelado de menor CET reduz drasticamente o saldo final pago.",
      practicalAction: "Comparar as estratégias Avalanche e Bola de Neve na aba Dívidas.",
      potentialBenefit: "Reduzir o custo financeiro total e destravar o FHS.",
    });
  }

  if (totalReserves === 0n && params.monthlyIncomeCents > 0n) {
    cards.push({
      id: "edu-missing-reserve",
      eventKey: "missing_reserve",
      title: "O papel da reserva protegida fora da conta corrente",
      context: "Reserva financeira inicial ainda zerada.",
      explanation:
        "Separar uma reserva protegida impede que imprevistos virem parcelas ou dívidas caras, estabilizando o SafeToSpend.",
      evidence: "Saldo atual em reservas protegidas: R$ 0,00.",
      example: "Começar guardando 5% da renda no início do mês cria hábito antes dos gastos variáveis.",
      practicalAction: "Definir uma meta de Reserva de Emergência em Objetivos.",
      potentialBenefit: "Avançar para o estágio 3 (Segurança) da jornada.",
    });
  }

  if (params.budgetReport && params.budgetReport.envelopes.some((e) => e.status === "exceeded")) {
    const exceeded = params.budgetReport.envelopes.filter((e) => e.status === "exceeded");
    cards.push({
      id: "edu-budget-overrun",
      eventKey: "budget_overrun",
      title: "Reequilíbrio orçamentário sem abandono do plano",
      context: `${exceeded.length} envelope(s) ultrapassaram o valor planejado.`,
      explanation:
        "Estourar um envelope não invalida o orçamento do mês: o ajuste consciente compensa o excesso em categorias flexíveis.",
      evidence: exceeded
        .slice(0, 2)
        .map((e) => `${e.envelopeName} (${e.utilizationPercent !== null ? `${e.utilizationPercent.toFixed(0)}%` : "excedido"})`)
        .join(", "),
      example: "Reduzir lazer na última semana do mês para compensar despesa imprevista de manutenção.",
      practicalAction: "Ajustar envelopes na versão rascunho de Orçamento em Planejamento.",
      potentialBenefit: "Preservar o SafeToSpend e fechar o mês dentro da renda.",
    });
  }

  if (params.goalReport.goals.some((g) => g.viability === "unfeasible")) {
    const unfeasible = params.goalReport.goals.find((g) => g.viability === "unfeasible")!;
    cards.push({
      id: "edu-goal-infeasible",
      eventKey: "goal_infeasible",
      title: "Como tornar uma meta realista sem sufocar o mês",
      context: `Meta "${unfeasible.name}" exige aporte acima da capacidade mensal livre.`,
      explanation:
        "Metas desconectadas da capacidade real geram frustração; ajustar prazo ou priorizar metas evita abandono.",
      evidence: unfeasible.requiredMonthlyContributionCents
        ? `Aporte exigido: ${formatBrl(unfeasible.requiredMonthlyContributionCents)}/mês.`
        : "Prazo incompatível com sobra atual.",
      example: "Estender o prazo em 6 meses reduz o esforço mensal sem comprometer despesas essenciais.",
      practicalAction: "Usar o Planejamento Reverso (RFPE) na aba Objetivos.",
      potentialBenefit: "Aumentar previsibilidade mantendo qualidade de vida.",
    });
  }

  if (params.costCreepFindings.length > 0) {
    const topCreep = params.costCreepFindings[0]!;
    cards.push({
      id: "edu-cost-creep",
      eventKey: "cost_creep",
      title: "Atenção ao deslizamento gradual de custos (cost creep)",
      context: `Aumento observado em ${topCreep.normalizedMerchant}.`,
      explanation:
        "Pequenos aumentos recorrentes passam despercebidos mês a mês, mas reduzem silenciosamente a sobra anual.",
      evidence: `Elevação observada de ${formatBrl(topCreep.deltaCents)} (+${topCreep.percentageIncrease.toFixed(1)}%).`,
      example: "Revisar anualmente pacotes de internet, streaming e seguros costuma recuperar margem sem perda de serviço.",
      practicalAction: "Revisar o histórico na aba Padrões de consumo e decidir se mantém ou renegocia.",
      potentialBenefit: `Recuperar até ${formatBrl(topCreep.deltaCents)} por ciclo.`,
    });
  }

  const proven = params.savingsResults.find(
    (s) => s.classification === "observed" || s.classification === "validated_recurring",
  );
  if (proven) {
    cards.push({
      id: "edu-recurring-savings",
      eventKey: "recurring_savings",
      title: "Da economia observada à conquista de projetos",
      context: "Economia real comprovada sem compensação equivalente em outras categorias.",
      explanation:
        "Economizar só vira patrimônio quando o valor liberado recebe destino explícito (reserva ou meta), evitando absorção pelo dia a dia.",
      evidence: proven.summary,
      example: "Transferir a economia comprovada no início do mês seguinte diretamente para o objetivo prioritário.",
      practicalAction: "Alocar a economia observada em uma reserva ou meta ativa.",
      potentialBenefit: `Acelerar objetivos com ${formatBrl(proven.observedCents)} reais.`,
    });
  }

  return cards;
}
