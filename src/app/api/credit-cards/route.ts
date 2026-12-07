import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { createCreditCardService, payCardStatementService } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const createCardSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome do cartão."),
  last4: z.string().trim().max(4).optional(),
  limitInput: z.string().min(1, "Informe o limite do cartão."),
  closingDay: z.number().int().min(1).max(31),
  dueDay: z.number().int().min(1).max(31),
  defaultPaymentAccountId: z.string().optional(),
  visibility: z.enum(["shared", "private"]).optional(),
});

const payStatementSchema = z.object({
  statementId: z.string().min(1),
  accountId: z.string().min(1),
  amountInput: z.string().min(1),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createCardSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      createCreditCardService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = payStatementSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      payCardStatementService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
