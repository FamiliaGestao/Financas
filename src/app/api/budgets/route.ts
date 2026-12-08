import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import type { ForecastHorizonDays, ForecastScenario } from "@/engines/cffe/cash-flow";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  addSeasonalEventService,
  approveBudgetVersionService,
  createOrUpdateBudgetService,
  getPlanningOverview,
  proposeAdaptiveBudgetService,
} from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

export const dynamic = "force-dynamic";

const createBudgetSchema = z.object({
  action: z.enum(["create_budget", "add_seasonal", "propose"]).default("create_budget"),
  name: z.string().trim().min(1).optional(),
  periodType: z.enum(["monthly", "quarterly", "annual"]).optional(),
  periodYear: z.number().int().min(2000).max(2100).optional(),
  periodMonth: z.number().int().min(1).max(12).nullable().optional(),
  plannedIncomeInput: z.string().optional(),
  safetyMarginInput: z.string().optional(),
  approveImmediately: z.boolean().optional(),
  envelopes: z
    .array(
      z.object({
        categoryId: z.string().min(1),
        envelopeName: z.string().trim().min(1),
        plannedInput: z.string().min(1),
        isSeasonalProvision: z.boolean().optional(),
        isContinuous: z.boolean().optional(),
      }),
    )
    .optional(),
  seasonal: z
    .object({
      name: z.string().trim().min(1),
      categoryId: z.string().optional(),
      expectedMonth: z.number().int().min(1).max(12),
      expectedAmountInput: z.string().min(1),
      recurrenceKind: z.enum(["annual", "one_time"]).optional(),
    })
    .optional(),
});

const approveSchema = z.object({
  budgetId: z.string().min(1),
});

export async function GET(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const horizonParam = Number(request.nextUrl.searchParams.get("horizonDays") ?? "30");
    const validHorizons = new Set([7, 30, 60, 90, 180, 365]);
    const horizonDays = (validHorizons.has(horizonParam) ? horizonParam : 30) as ForecastHorizonDays;
    const scenario = (request.nextUrl.searchParams.get("scenario") ?? "realistic") as ForecastScenario;
    const overview = await runWithHouseholdDataset(sessionUserId, () =>
      getPlanningOverview({ sessionUserId, horizonDays, scenario }),
    );
    return NextResponse.json(overview, { headers: { "Cache-Control": "no-store" } });
  } catch (err) {
    return apiErrorResponse(err, 500);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createBudgetSchema.parse(await request.json());

    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "add_seasonal" && body.seasonal) {
        return NextResponse.json(
          addSeasonalEventService({ ...body.seasonal, sessionUserId }),
          { status: 201 },
        );
      }

      if (body.action === "propose") {
        return NextResponse.json(
          proposeAdaptiveBudgetService({
            expectedMonthlyIncomeInput: body.plannedIncomeInput ?? "0",
            sessionUserId,
          }),
          { status: 200 },
        );
      }

      const now = new Date();
      const result = createOrUpdateBudgetService({
        name: body.name ?? "Orçamento Mensal",
        periodType: body.periodType ?? "monthly",
        periodYear: body.periodYear ?? now.getUTCFullYear(),
        periodMonth: body.periodMonth === undefined ? now.getUTCMonth() + 1 : body.periodMonth,
        plannedIncomeInput: body.plannedIncomeInput ?? "0",
        safetyMarginInput: body.safetyMarginInput,
        approveImmediately: body.approveImmediately,
        envelopes: body.envelopes ?? [],
        sessionUserId,
      });
      return NextResponse.json(result, { status: 201 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = approveSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      approveBudgetVersionService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
