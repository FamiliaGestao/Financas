import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { requireAuthenticatedUserId } from "@/security/session";
import { confirmCsvImportService, previewCsvImportService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const csvSchema = z.object({
  action: z.enum(["preview", "confirm"]),
  fileName: z.string().optional(),
  csvContent: z.string().min(1),
  accountId: z.string().min(1),
  mapping: z
    .object({
      dateIndex: z.number().int().min(0),
      descriptionIndex: z.number().int().min(0),
      amountIndex: z.number().int().min(0),
      typeIndex: z.number().int().min(0).optional(),
    })
    .optional(),
  approvedAmbiguousRowIndices: z.array(z.number().int().min(0)).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const sessionUserId = await requireAuthenticatedUserId();
    const body = csvSchema.parse(await request.json());

    if (body.action === "preview") {
      return NextResponse.json(
        previewCsvImportService({
          csvContent: body.csvContent,
          accountId: body.accountId,
          mapping: body.mapping,
          sessionUserId,
        }),
      );
    }

    return NextResponse.json(
      confirmCsvImportService({
        fileName: body.fileName ?? "extrato.csv",
        csvContent: body.csvContent,
        accountId: body.accountId,
        mapping: body.mapping,
        approvedAmbiguousRowIndices: body.approvedAmbiguousRowIndices,
        sessionUserId,
      }),
      { status: 201 },
    );
  } catch (err) {
    return apiErrorResponse(err);
  }
}
