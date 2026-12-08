import { NextRequest, NextResponse } from "next/server";
import { sanitizeUntrustedCsvText } from "@/engines/importer/csv-import";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  getIntelligentMonthlyReportService,
  getReceiptItemsComparisonService,
  getWeeklySummaryService,
} from "@/services/copilot-service";
import { apiErrorResponse } from "../_helpers";

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const url = new URL(request.url);
    const type = url.searchParams.get("type") ?? "weekly";
    const format = url.searchParams.get("format") === "csv" ? "csv" : "json";
    const scope = url.searchParams.get("scope") === "personal" ? "personal" : "shared";
    const todayOverride = url.searchParams.get("today") ?? undefined;
    const itemQuery = url.searchParams.get("query") ?? undefined;

    return await runWithHouseholdDataset(sessionUserId, () => {
      if (type === "receipt_items") {
        const data = getReceiptItemsComparisonService({
          sessionUserId,
          query: itemQuery,
        });
        return NextResponse.json(data, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }

      if (type === "monthly") {
        const report = getIntelligentMonthlyReportService({
          sessionUserId,
          scope,
          todayOverride,
        });
        if (format === "csv") {
          const lines = [
            "campo;valor",
            `ciclo;${String(report.cycleMonth).padStart(2, "0")}/${report.cycleYear}`,
            `diagnostico;${sanitizeUntrustedCsvText(report.diagnosis).replace(/;/g, ",")}`,
            `comparavel;${report.isComparablePeriod ? "sim" : "parcial"}`,
            `economia_potencial_cents;${report.potentialSavingsMonthlyCents}`,
            `economia_observada_cents;${report.observedSavingsCents}`,
            `patrimonio_liquido_cents;${report.netWorthCents}`,
            `divida_total_cents;${report.totalDebtCents}`,
            `fhs_score;${report.fhsScore ?? "indisponivel"}`,
            `metodo_previsao;${report.forecastRecommendedMethod ?? "n/a"}`,
          ].join("\n");
          return new NextResponse(lines, {
            status: 200,
            headers: {
              "Content-Type": "text/csv; charset=utf-8",
              "Content-Disposition": `attachment; filename="vita-relatorio-mensal-${report.cycleYear}-${String(report.cycleMonth).padStart(2, "0")}.csv"`,
              "Cache-Control": "no-store",
            },
          });
        }
        return NextResponse.json(report, {
          status: 200,
          headers: { "Cache-Control": "no-store" },
        });
      }

      const weekly = getWeeklySummaryService({
        sessionUserId,
        scope,
        todayOverride,
      });
      if (format === "csv") {
        const lines = [
          "campo;valor",
          `semana_inicio;${weekly.weekStart}`,
          `semana_fim;${weekly.weekEnd}`,
          `safe_to_spend_cents;${weekly.safeToSpendMonthlyCents}`,
          `entradas_semana_cents;${weekly.recentInflowsCents}`,
          `saidas_semana_cents;${weekly.recentOutflowsCents}`,
          `vencimentos_proximos_qtd;${weekly.upcomingDueCount}`,
          `vencimentos_proximos_cents;${weekly.upcomingDueTotalCents}`,
          `atrasadas_qtd;${weekly.overdueCount}`,
        ].join("\n");
        return new NextResponse(lines, {
          status: 200,
          headers: {
            "Content-Type": "text/csv; charset=utf-8",
            "Content-Disposition": `attachment; filename="vita-resumo-semanal-${weekly.weekEnd}.csv"`,
            "Cache-Control": "no-store",
          },
        });
      }

      return NextResponse.json(weekly, {
        status: 200,
        headers: { "Cache-Control": "no-store" },
      });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
