import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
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
    return NextResponse.json(closeMonthlyCycleService({ ...body, sessionUserId }), { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}

export async function PATCH(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = reopenSchema.parse(await request.json());
    return NextResponse.json(reopenMonthlyClosureService({ ...body, sessionUserId }));
  } catch (err) {
    return apiErrorResponse(err);
  }
}
