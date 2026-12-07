import { divideAndRound, parseBrlToCents, type Cents } from "@/domain/money";
import type { ReceiptItemRecord, Visibility } from "@/domain/types";
import { normalizeMerchantName } from "@/engines/fie/intelligence";

export const RECEIPT_ITEMS_VERSION = "rcpt-v1.0.0";

export function normalizeReceiptUnit(
  quantity: number,
  rawUnit: string,
): { normalizedUnit: "g" | "ml" | "un"; normalizedQuantity: number } {
  const u = rawUnit.trim().toLowerCase();
  if (u === "kg" || u === "quilo" || u === "quilos") {
    return { normalizedUnit: "g", normalizedQuantity: Number((quantity * 1000).toFixed(4)) };
  }
  if (u === "g" || u === "gr") {
    return { normalizedUnit: "g", normalizedQuantity: Number(quantity.toFixed(4)) };
  }
  if (u === "l" || u === "lt" || u === "litro" || u === "litros") {
    return { normalizedUnit: "ml", normalizedQuantity: Number((quantity * 1000).toFixed(4)) };
  }
  if (u === "ml") {
    return { normalizedUnit: "ml", normalizedQuantity: Number(quantity.toFixed(4)) };
  }
  return { normalizedUnit: "un", normalizedQuantity: Number(quantity.toFixed(4)) };
}

/**
 * Extrai itens opcionais de texto estruturado de nota/cupom fiscal (`Produto;Qtd;Unidade;ValorTotal`).
 * Recurso estritamente opcional para o Ciclo E (Seção 19).
 */
export function parseReceiptItemsText(params: {
  householdId: string;
  ownerUserId: string;
  visibility: Visibility;
  merchantName: string;
  purchaseDate: string;
  rawText: string;
  categoryId?: string | null;
}): ReceiptItemRecord[] {
  const merchantNormalized = normalizeMerchantName(params.merchantName);
  const lines = params.rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  const items: ReceiptItemRecord[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const parts = lines[i]!.split(";").map((p) => p.trim());
    if (parts.length < 4) continue;
    const [productName, qtyRaw, rawUnit, totalRaw, discountRaw] = parts;
    if (!productName || productName.toLowerCase().includes("produto")) continue;

    const quantity = Number(qtyRaw!.replace(",", "."));
    if (!Number.isFinite(quantity) || quantity <= 0) continue;

    let totalPriceCents: Cents;
    let discountCents = 0n;
    try {
      totalPriceCents = parseBrlToCents(totalRaw!);
      if (discountRaw) discountCents = parseBrlToCents(discountRaw);
    } catch {
      continue;
    }

    const { normalizedUnit, normalizedQuantity } = normalizeReceiptUnit(quantity, rawUnit!);
    const unitPriceCents = divideAndRound(
      totalPriceCents * 1000n,
      BigInt(Math.max(1, Math.round(quantity * 1000))),
      "HALF_EVEN",
    );

    items.push({
      id: `rcpt-${i}-${productName.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 20)}`,
      householdId: params.householdId,
      merchantNormalized,
      productName,
      quantity,
      rawUnit: rawUnit!,
      normalizedUnit,
      normalizedQuantity,
      unitPriceCents,
      totalPriceCents,
      discountCents,
      purchaseDate: params.purchaseDate,
      categoryId: params.categoryId ?? null,
      visibility: params.visibility,
      ownerUserId: params.ownerUserId,
    });
  }

  return items;
}

export interface ProductPriceComparison {
  productName: string;
  normalizedUnit: "g" | "ml" | "un";
  comparable: boolean;
  observationsCount: number;
  lowestNormalizedPriceCentsPerUnit: Cents | null;
  cheapestMerchant: string | null;
  note: string;
}

/**
 * Compara preços apenas entre produtos equivalentes e mesma unidade normalizada (Seção 19).
 */
export function compareProductPricesSafely(
  items: readonly ReceiptItemRecord[],
  productQuery: string,
): ProductPriceComparison {
  const qNorm = productQuery.trim().toLowerCase();
  const matching = items.filter((i) => i.productName.toLowerCase().includes(qNorm));
  if (matching.length < 2) {
    return {
      productName: productQuery,
      normalizedUnit: matching[0]?.normalizedUnit ?? "un",
      comparable: false,
      observationsCount: matching.length,
      lowestNormalizedPriceCentsPerUnit: null,
      cheapestMerchant: null,
      note: "Observações insuficientes para comparar preço entre estabelecimentos.",
    };
  }

  const units = new Set(matching.map((m) => m.normalizedUnit));
  if (units.size > 1) {
    return {
      productName: productQuery,
      normalizedUnit: matching[0]!.normalizedUnit,
      comparable: false,
      observationsCount: matching.length,
      lowestNormalizedPriceCentsPerUnit: null,
      cheapestMerchant: null,
      note: "Unidades incompatíveis entre registros; comparação bloqueada para evitar distorção.",
    };
  }

  const unit = matching[0]!.normalizedUnit;
  const scaleFactor = unit === "un" ? 1 : 1000; // compara por kg (1000g), litro (1000ml) ou un
  let bestPrice: Cents | null = null;
  let bestMerchant: string | null = null;

  for (const item of matching) {
    const qtyScaled = BigInt(Math.max(1, Math.round(item.normalizedQuantity * 1000)));
    const pricePerBase = divideAndRound(
      item.totalPriceCents * BigInt(scaleFactor) * 1000n,
      qtyScaled,
      "HALF_EVEN",
    );
    if (bestPrice === null || pricePerBase < bestPrice) {
      bestPrice = pricePerBase;
      bestMerchant = item.merchantNormalized;
    }
  }

  return {
    productName: productQuery,
    normalizedUnit: unit,
    comparable: true,
    observationsCount: matching.length,
    lowestNormalizedPriceCentsPerUnit: bestPrice,
    cheapestMerchant: bestMerchant,
    note: `Menor valor comparável encontrado em ${bestMerchant} (${matching.length} registros na unidade ${unit}).`,
  };
}
