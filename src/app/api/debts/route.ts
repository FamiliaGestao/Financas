import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUserId } from "@/security/session";
import { createDebtService, payDebtService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const createDebtSchema = z.object({
  creditor: z.string().trim().min(1),
  debtType: z.enum(["loan", "financing", "card_revolving", "installment_renegotiation", "overdraft", "other"]),
  currentBalanceInput: z.string().min(1),
  originalAmountInput: z.string().optional(),
  monthlyInterestPercent: z.number().min(0).max(100).nullable().optional(),
  totalInstallments: z.number().int().min(1).max(480).nullable().optional(),
  remainingInstallments: z.number().int().min(0).max(480).nullable().optional(),
  installmentAmountInput: z.string().optional(),
  dueDay: z.number().int().min(1).max(31).nullable().optional(),
  informedPayoffInput: z.string().optional(),
  visibility: z.enum(["shared", "private"]).optional(),
});

const payDebtSchema = z.object({
  debtId: z.string().min(1),
  accountId: z.string().min(1),
  principalInput: z.string().min(1),
  interestAndFeesInput: z.string().optional(),
  paymentDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createDebtSchema.parse(await request.json());
    return NextResponse.json(createDebtService({ ...body, sessionUserId }), { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = payDebtSchema.parse(await request.json());
    return NextResponse.json(payDebtService({ ...body, sessionUserId }));
  } catch (err) {
    return apiErrorResponse(err);
  }
}
