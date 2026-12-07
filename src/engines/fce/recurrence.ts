import type { Cents } from "@/domain/money";
import type { RecurringTransaction } from "@/domain/types";

export interface RecurrenceOccurrence {
  recurringId: string;
  kind: "income" | "expense";
  description: string;
  amountCents: Cents;
  dueDate: string;
  categoryId?: string | null;
  accountId?: string | null;
  creditCardId?: string | null;
}

function daysInMonth(year: number, month1To12: number): number {
  return new Date(Date.UTC(year, month1To12, 0)).getUTCDate();
}

function advanceDate(dateStr: string, frequency: RecurringTransaction["frequency"], anchorDay?: number | null): string {
  const [yStr, mStr, dStr] = dateStr.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);

  if (frequency === "weekly" || frequency === "biweekly") {
    const dt = new Date(Date.UTC(y, m - 1, d));
    dt.setUTCDate(dt.getUTCDate() + (frequency === "weekly" ? 7 : 14));
    return dt.toISOString().slice(0, 10);
  }

  if (frequency === "monthly") {
    const total = y * 12 + (m - 1) + 1;
    const ny = Math.floor(total / 12);
    const nm = (total % 12) + 1;
    const targetDay = anchorDay ?? d;
    const clamped = Math.min(targetDay, daysInMonth(ny, nm));
    return `${String(ny).padStart(4, "0")}-${String(nm).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
  }

  // yearly
  const ny = y + 1;
  const targetDay = anchorDay ?? d;
  const clamped = Math.min(targetDay, daysInMonth(ny, m));
  return `${String(ny).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(clamped).padStart(2, "0")}`;
}

/**
 * Expande transações recorrentes ativas dentro da janela [windowStart, windowEnd].
 */
export function expandRecurrencesInWindow(
  recurrences: readonly RecurringTransaction[],
  windowStart: string,
  windowEnd: string,
): RecurrenceOccurrence[] {
  const occurrences: RecurrenceOccurrence[] = [];

  for (const rec of recurrences) {
    if (!rec.isActive) continue;
    let cursor = rec.nextDueDate;
    let safety = 0;

    while (cursor <= windowEnd && safety < 240) {
      if (cursor >= windowStart) {
        occurrences.push({
          recurringId: rec.id,
          kind: rec.kind,
          description: rec.description,
          amountCents: rec.amountCents,
          dueDate: cursor,
          categoryId: rec.categoryId ?? null,
          accountId: rec.accountId ?? null,
          creditCardId: rec.creditCardId ?? null,
        });
      }
      cursor = advanceDate(cursor, rec.frequency, rec.dayOfMonth);
      safety += 1;
    }
  }

  occurrences.sort((a, b) => a.dueDate.localeCompare(b.dueDate));
  return occurrences;
}
