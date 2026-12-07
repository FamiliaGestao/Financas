import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { createAccountService, reconcileAccountService } from "@/services/financial-service";

const createAccountSchema = z.object({
  name: z.string().trim().min(1, "Informe o nome da conta."),
  accountKind: z.enum(["checking", "digital", "wallet", "cash", "reserve", "other"]),
  initialBalanceInput: z.string().optional(),
  overdraftLimitInput: z.string().optional(),
  visibility: z.enum(["shared", "private"]).optional(),
});

const reconcileSchema = z.object({
  accountId: z.string().min(1),
  bankBalanceInput: z.string().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const body = createAccountSchema.parse(await request.json());
    const result = createAccountService(body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao criar conta." },
      { status: 400 },
    );
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const body = reconcileSchema.parse(await request.json());
    const result = reconcileAccountService(body);
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao conciliar conta." },
      { status: 400 },
    );
  }
}
