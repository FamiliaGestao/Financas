import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { parseReceiptItemsText, compareProductPricesSafely } from "@/engines/importer/receipt-items";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requireAuthenticatedUserId } from "@/security/session";
import {
  previewAdvancedImportService,
  saveReceiptItemsService,
} from "@/services/copilot-service";
import { confirmCsvImportService, previewCsvImportService } from "@/services/planning-service";
import { apiErrorResponse } from "../_helpers";

const importSchema = z.object({
  action: z.enum(["preview", "confirm"]),
  format: z.enum(["csv", "ofx", "xlsx", "receipt_text"]).optional(),
  fileName: z.string().optional(),
  csvContent: z.string().optional(),
  base64Content: z.string().optional(),
  accountId: z.string().optional(),
  merchantName: z.string().optional(),
  purchaseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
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
    const body = importSchema.parse(await request.json());
    const format = body.format ?? "csv";

    if (format === "receipt_text") {
      const rawText = body.csvContent ?? "";
      if (!rawText.trim()) {
        return NextResponse.json({ error: "Texto do cupom/itens vazio." }, { status: 400 });
      }
      const merchantName = body.merchantName?.trim() || "Supermercado";
      const purchaseDate = body.purchaseDate ?? new Date().toISOString().slice(0, 10);

      if (body.action === "preview") {
        const items = parseReceiptItemsText({
          householdId: "preview",
          ownerUserId: sessionUserId,
          visibility: "shared",
          merchantName,
          purchaseDate,
          rawText,
        });
        const firstProduct = items[0]?.productName ?? "";
        const sampleComparison = firstProduct
          ? compareProductPricesSafely(items, firstProduct)
          : null;
        return NextResponse.json({
          format: "receipt_text",
          parsedCount: items.length,
          items: items.map((i) => ({
            ...i,
            unitPriceCents: i.unitPriceCents.toString(),
            totalPriceCents: i.totalPriceCents.toString(),
            discountCents: i.discountCents.toString(),
          })),
          sampleComparison: sampleComparison
            ? {
                ...sampleComparison,
                lowestNormalizedPriceCentsPerUnit:
                  sampleComparison.lowestNormalizedPriceCentsPerUnit?.toString() ?? null,
              }
            : null,
        });
      }

      const saved = await runWithHouseholdDataset(sessionUserId, () =>
        saveReceiptItemsService({
          sessionUserId,
          merchantName,
          purchaseDate,
          rawText,
        }),
      );
      return NextResponse.json(saved, { status: 201 });
    }

    const accountId = body.accountId?.trim();
    if (!accountId) {
      return NextResponse.json({ error: "Conta de destino obrigatória." }, { status: 400 });
    }

    if (format === "ofx" || format === "xlsx") {
      const rawBytes = body.base64Content
        ? Uint8Array.from(Buffer.from(body.base64Content, "base64"))
        : Uint8Array.from(Buffer.from(body.csvContent ?? "", "utf8"));

      if (rawBytes.length === 0) {
        return NextResponse.json({ error: "Conteúdo do arquivo vazio." }, { status: 400 });
      }

      const defaultFileName = format === "ofx" ? "extrato.ofx" : "planilha.xlsx";
      const adv = await runWithHouseholdDataset(sessionUserId, () =>
        previewAdvancedImportService({
          sessionUserId,
          format,
          fileName: body.fileName ?? defaultFileName,
          rawBytes,
          accountId,
        }),
      );

      if (!adv.safe || !adv.preview || !adv.normalizedCsv) {
        return NextResponse.json(
          { error: adv.rejectedReason ?? "Arquivo rejeitado pela validação de segurança." },
          { status: 400 },
        );
      }

      if (body.action === "preview") {
        return NextResponse.json({
          ...adv.preview,
          format,
          normalizedCsv: adv.normalizedCsv,
        });
      }

      const confirmed = await runWithHouseholdDataset(sessionUserId, () =>
        confirmCsvImportService({
          fileName: body.fileName ?? defaultFileName,
          csvContent: adv.normalizedCsv!,
          accountId,
          approvedAmbiguousRowIndices: body.approvedAmbiguousRowIndices,
          sessionUserId,
        }),
      );
      return NextResponse.json(confirmed, { status: 201 });
    }

    // Fluxo CSV padrão (preservado integralmente do Ciclo B + segurança contra macros/injeção)
    const csvContent = body.csvContent ?? "";
    if (!csvContent.trim()) {
      return NextResponse.json({ error: "Conteúdo CSV obrigatório." }, { status: 400 });
    }

    if (body.fileName && /\.(exe|bat|cmd|ps1|sh|xlsm)$/i.test(body.fileName)) {
      return NextResponse.json(
        { error: "IMPORT_SECURITY_REJECTED: extensão executável ou com macro bloqueada." },
        { status: 400 },
      );
    }

    if (body.action === "preview") {
      const preview = await runWithHouseholdDataset(sessionUserId, () =>
        previewCsvImportService({
          csvContent,
          accountId,
          mapping: body.mapping,
          sessionUserId,
        }),
      );
      return NextResponse.json(preview);
    }

    const confirmed = await runWithHouseholdDataset(sessionUserId, () =>
      confirmCsvImportService({
        fileName: body.fileName ?? "extrato.csv",
        csvContent,
        accountId,
        mapping: body.mapping,
        approvedAmbiguousRowIndices: body.approvedAmbiguousRowIndices,
        sessionUserId,
      }),
    );
    return NextResponse.json(confirmed, { status: 201 });
  } catch (err) {
    return apiErrorResponse(err);
  }
}
