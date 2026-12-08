import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { isAutomatedTestEnvironment, resolvePersistenceMode } from "@/repositories/runtime-mode";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  createIncomeSourceService,
  loadDemoScenarioService,
  resetToEmptyWorkspaceService,
  saveOnboardingService,
} from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const onboardingSchema = z.object({
  action: z.enum(["save_step", "add_income_source", "load_demo", "reset_empty"]),
  confirmDestructiveReset: z.boolean().optional(),
  householdName: z.string().optional(),
  stage: z.enum(["started", "income", "accounts", "expenses", "completed"]).optional(),
  essentialMonthlyEstimateInput: z.string().nullable().optional(),
  essentialDataStatus: z.enum(["confirmed", "estimated", "unknown", "not_applicable"]).optional(),
  desiredStandardMonthlyInput: z.string().nullable().optional(),
  hasConfirmedNoDebts: z.boolean().optional(),
  incomeSource: z
    .object({
      name: z.string().trim().min(1),
      classification: z.enum(["fixed", "variable", "extraordinary"]),
      predictability: z.enum(["high", "medium", "low"]),
      expectedDay: z.number().int().min(1).max(31).nullable(),
      defaultAmountInput: z.string().optional(),
      dataStatus: z.enum(["confirmed", "estimated", "unknown", "not_applicable"]),
      accountId: z.string().optional(),
      visibility: z.enum(["shared", "private"]).optional(),
    })
    .optional(),
});

export async function POST(request: NextRequest) {
  try {
    const body = onboardingSchema.parse(await request.json());
    if (body.action === "reset_empty") {
      if (!isAutomatedTestEnvironment()) {
        await requireAuthenticatedUserId();
      }
      if (resolvePersistenceMode() === "supabase") {
        return NextResponse.json(
          {
            error:
              "Esta ação está disponível apenas no modo local de demonstração. Em produção, seus dados são mantidos com segurança no banco remoto.",
          },
          { status: 400 },
        );
      }
      return NextResponse.json(
        resetToEmptyWorkspaceService({
          explicitUserConfirmation: body.confirmDestructiveReset,
        }),
        { status: 200 },
      );
    }
    const sessionUserId = await requireAuthenticatedUserId();
    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.action === "load_demo") {
        if (resolvePersistenceMode() === "supabase") {
          return NextResponse.json(
            {
              error:
                "Esta ação está disponível apenas no modo local de demonstração. Em produção, seus dados são mantidos com segurança no banco remoto.",
            },
            { status: 400 },
          );
        }
        return NextResponse.json(
          loadDemoScenarioService({
            explicitUserConfirmation: body.confirmDestructiveReset ?? true,
          }),
          { status: 200 },
        );
      }
      if (body.action === "add_income_source") {
        if (!body.incomeSource) {
          return NextResponse.json({ error: "Dados da fonte de renda ausentes." }, { status: 400 });
        }
        return NextResponse.json(
          createIncomeSourceService({ ...body.incomeSource, sessionUserId }),
          { status: 201 },
        );
      }
      const result = saveOnboardingService({
        householdName: body.householdName,
        stage: body.stage ?? "started",
        essentialMonthlyEstimateInput: body.essentialMonthlyEstimateInput,
        essentialDataStatus: body.essentialDataStatus,
        desiredStandardMonthlyInput: body.desiredStandardMonthlyInput,
        hasConfirmedNoDebts: body.hasConfirmedNoDebts,
        sessionUserId,
      });
      return NextResponse.json(result, { status: 200 });
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
