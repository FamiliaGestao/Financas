import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { evaluatePurchaseService, runWhatIfService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const simulatorSchema = z.discriminatedUnion("mode", [
  z.object({
    mode: z.literal("what_if"),
    name: z.string().trim().min(1),
    scenarioType: z.enum([
      "installment_purchase",
      "cash_purchase",
      "income_loss",
      "income_increase",
      "debt_payoff",
      "expense_reduction",
      "travel",
      "emergency",
      "new_financing",
      "goal_contribution_increase",
    ]),
    amountInput: z.string().min(1),
    installmentCount: z.number().int().min(1).max(120).optional(),
    saveScenario: z.boolean().optional(),
  }),
  z.object({
    mode: z.literal("can_buy"),
    itemName: z.string().trim().min(1),
    amountInput: z.string().min(1),
    paymentMethod: z.enum(["pix", "debit", "credit_card", "cash", "boleto", "transfer", "other"]),
    installmentCount: z.number().int().min(1).max(120),
    urgency: z.enum(["immediate", "soon", "flexible"]),
    necessity: z.enum(["essential", "important", "desire"]),
    creditCardId: z.string().optional(),
  }),
]);

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = simulatorSchema.parse(await request.json());
    return await runWithHouseholdDataset(sessionUserId, () => {
      if (body.mode === "what_if") {
        return NextResponse.json(runWhatIfService({ ...body, sessionUserId }));
      }
      return NextResponse.json(evaluatePurchaseService({ ...body, sessionUserId }));
    });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
