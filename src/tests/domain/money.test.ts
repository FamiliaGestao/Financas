import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  centsToDecimalString,
  centsToJsonString,
  centsToSafeNumber,
  divideAndRound,
  formatBrl,
  maxCents,
  minCents,
  multiplyByBps,
  parseBrlToCents,
  splitInstallments,
  sumCents,
  toCents,
  validateCustomInstallments,
} from "@/domain/money";

describe("Domain Money Precision (bigint cents)", () => {
  it("parses BRL strings and integers without floating point drift", () => {
    expect(parseBrlToCents("R$ 1.234,56")).toBe(123456n);
    expect(parseBrlToCents("-42,50")).toBe(-4250n);
    expect(parseBrlToCents("100.00")).toBe(10000n);
    expect(parseBrlToCents("0")).toBe(0n);
    expect(parseBrlToCents("1.000")).toBe(100000n);
    expect(toCents(2500)).toBe(2500n);
    expect(toCents("2500")).toBe(2500n);
    expect(toCents(2500n)).toBe(2500n);
  });

  it("rejects unsafe floats and malformed monetary strings", () => {
    expect(() => toCents(12.34)).toThrow(RangeError);
    expect(() => toCents(Number.NaN)).toThrow(RangeError);
    expect(() => toCents(Number.MAX_SAFE_INTEGER + 1)).toThrow(RangeError);
    expect(() => toCents("12.34")).toThrow(RangeError);
    expect(() => parseBrlToCents("")).toThrow(RangeError);
    expect(() => parseBrlToCents("abc")).toThrow(RangeError);
    expect(() => parseBrlToCents("1,2,3")).toThrow(RangeError);
    expect(() => centsToSafeNumber(BigInt(Number.MAX_SAFE_INTEGER) + 10n)).toThrow(RangeError);
  });

  it("formats and serializes exact values", () => {
    expect(formatBrl(123456n)).toBe("R$ 1.234,56");
    expect(formatBrl(-50n)).toBe("-R$ 0,50");
    expect(centsToDecimalString(10005n)).toBe("100.05");
    expect(centsToDecimalString(-5n)).toBe("-0.05");
    expect(centsToJsonString(999999999999999999n)).toBe("999999999999999999");
    expect(centsToSafeNumber(10000n)).toBe(10000);
  });

  it("applies explicit rounding modes cleanly", () => {
    expect(divideAndRound(5n, 2n, "HALF_EVEN")).toBe(2n);
    expect(divideAndRound(7n, 2n, "HALF_EVEN")).toBe(4n);
    expect(divideAndRound(5n, 2n, "HALF_UP")).toBe(3n);
    expect(divideAndRound(5n, 2n, "TRUNC")).toBe(2n);
    expect(divideAndRound(-5n, 2n, "HALF_UP")).toBe(-3n);
    expect(multiplyByBps(10000n, 1500n)).toBe(1500n);
    expect(() => divideAndRound(10n, 0n)).toThrow(RangeError);
  });

  it("Caso B: splits R$ 100,00 into 3 installments putting residual cent in the first", () => {
    const parts = splitInstallments(10000n, 3);
    expect(parts).toEqual([3334n, 3333n, 3333n]);
    expect(sumCents(parts)).toBe(10000n);
    expect(validateCustomInstallments(10000n, [3334n, 3333n, 3333n])).toBe(true);
    expect(validateCustomInstallments(10000n, [3333n, 3333n, 3333n])).toBe(false);
    expect(validateCustomInstallments(10000n, [])).toBe(false);
    expect(validateCustomInstallments(10000n, [10000n, 0n])).toBe(false);
    expect(() => splitInstallments(10000n, 0)).toThrow(RangeError);
    expect(() => splitInstallments(0n, 3)).toThrow(RangeError);
    expect(maxCents(10n, 20n)).toBe(20n);
    expect(minCents(10n, 20n)).toBe(10n);
  });

  it("property: splitInstallments always sums back to exact totalCents with residual on first installment", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 1n, max: 100_000_000n }),
        fc.integer({ min: 1, max: 60 }),
        (total, count) => {
          const parts = splitInstallments(total, count);
          expect(parts).toHaveLength(count);
          expect(sumCents(parts)).toBe(total);
          if (count > 1) {
            expect(parts[0]!).toBeGreaterThanOrEqual(parts[1]!);
          }
        },
      ),
    );
  });
});
