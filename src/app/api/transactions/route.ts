import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { recordTransactionService, reverseTransactionService } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const createTxSchema = z.object({
  idempotencyKey: z.string().optional(),
  kind: z.enum([
    "opening_balance",
    "income",
    "expense",
    "transfer",
    "card_purchase",
    "card_payment",
    "refund",
    "chargeback",
    "cancellation",
    "fee_or_interest",
    "reserve_contribution",
    "reserve_withdrawal",
    "debt_principal",
    "adjustment",
  ]),
  status: z.enum(["posted", "planned"]).optional(),
  description: z.string().trim().min(1, "Informe a descrição."),
  amountInput: z.string().min(1, "Informe o valor."),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dueDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  paymentMethod: z.enum(["pix", "debit", "credit_card", "cash", "boleto", "transfer", "other"]).optional(),
  accountId: z.string().optional(),
  destinationAccountId: z.string().optional(),
  creditCardId: z.string().optional(),
  categoryId: z.string().optional(),
  installmentCount: z.number().int().min(1).max(120).optional(),
  visibility: z.enum(["shared", "private"]).optional(),
  notes: z.string().optional(),
});

const reverseTxSchema = z.object({
  transactionId: z.string().min(1),
  reason: z.string().trim().min(1, "Informe o motivo do estorno."),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createTxSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      recordTransactionService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = reverseTxSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      reverseTransactionService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
