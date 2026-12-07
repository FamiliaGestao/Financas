import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createCreditCardService, payCardStatementService } from "@/services/financial-service";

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
    const body = createCardSchema.parse(await request.json());
    const result = createCreditCardService(body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao cadastrar cartão." },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = payStatementSchema.parse(await request.json());
    const result = payCardStatementService(body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao registrar pagamento de fatura." },
      { status: 400 },
    );
  }
}
