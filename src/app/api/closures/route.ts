import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import { closeMonthlyCycleService, reopenMonthlyClosureService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const closeSchema = z.object({
  cycleYear: z.number().int().min(2000).max(2100),
  cycleMonth: z.number().int().min(1).max(12),
});

const reopenSchema = z.object({
  closureId: z.string().min(1),
  reason: z.string().trim().min(1),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = closeSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      closeMonthlyCycleService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = reopenSchema.parse(await request.json());
    const result = await runWithHouseholdDataset(sessionUserId, () =>
      reopenMonthlyClosureService({ ...body, sessionUserId }),
    );
    return NextResponse.json(result);
  } catch (err) {
    return apiErrorResponse(err);
  }
}
