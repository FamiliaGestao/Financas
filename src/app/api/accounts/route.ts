import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { createAccountService, reconcileAccountService, updateAccountService } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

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

const updateAccountSchema = z.object({
  accountId: z.string().min(1),
  name: z.string().trim().min(1, "Informe o nome da conta.").max(120).optional(),
  isArchived: z.boolean().optional(),
}).refine((value) => value.name !== undefined || value.isArchived !== undefined, {
  message: "Informe a alteração da conta.",
});

export async function PUT(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = updateAccountSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      updateAccountService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = createAccountSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      createAccountService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = reconcileSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      reconcileAccountService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 200 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
