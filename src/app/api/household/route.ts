import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUserId } from "@/security/session";
import { addHouseholdMemberService } from "@/services/financial-service";
import { apiErrorResponse } from "../_helpers";

const addMemberSchema = z.object({
  displayName: z.string().trim().min(1, "Informe o nome do integrante."),
  role: z.enum(["partner", "member", "viewer"]),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = addMemberSchema.parse(await request.json());
    const result = addHouseholdMemberService({ ...body, sessionUserId });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
