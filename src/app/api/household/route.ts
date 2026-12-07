import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { addHouseholdMemberService } from "@/services/financial-service";

const addMemberSchema = z.object({
  displayName: z.string().trim().min(1, "Informe o nome do integrante."),
  role: z.enum(["partner", "member", "viewer"]),
});

export async function POST(request: NextRequest) {
  try {
    const body = addMemberSchema.parse(await request.json());
    const result = addHouseholdMemberService(body);
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Falha ao adicionar integrante." },
      { status: 400 },
    );
  }
}
