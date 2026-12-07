/**
 * Precisão monetária do VITA Finance.
 * Valores monetários são armazenados e operados exclusivamente em centavos inteiros (bigint).
 * Ponto flutuante nunca é usado como fonte definitiva da verdade financeira.
 */

export type Cents = bigint;

export type RoundingMode = "HALF_EVEN" | "HALF_UP" | "TRUNC";

const MAX_SAFE_CENTS = BigInt(Number.MAX_SAFE_INTEGER);
const MIN_SAFE_CENTS = BigInt(Number.MIN_SAFE_INTEGER);

/**
 * Converte entrada controlada (bigint, inteiro ou string decimal em reais) em centavos bigint.
 * Rejeita NaN, Infinity, floats não inteiros quando passado como number (use parseDecimalBrl para strings decimais).
 */
export function toCents(value: bigint | number | string): Cents {
  if (typeof value === "bigint") {
    return value;
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value) || !Number.isInteger(value)) {
      throw new RangeError(`Valor em centavos deve ser inteiro finito; recebido: ${value}`);
    }
    if (!Number.isSafeInteger(value)) {
      throw new RangeError(`Valor fora do intervalo seguro de inteiros JS: ${value}`);
    }
    return BigInt(value);
  }
  const trimmed = value.trim();
  if (!/^-?\d+$/.test(trimmed)) {
    throw new RangeError(`String de centavos inválida: "${value}"`);
  }
  return BigInt(trimmed);
}

/**
 * Faz o parse exato de uma string monetária em reais (ex: "100,00", "1.234,56", "-42.50") para centavos bigint,
 * sem passar por aritmética de ponto flutuante.
 */
export function parseBrlToCents(raw: string): Cents {
  const cleaned = raw
    .trim()
    .replace(/^R\$\s*/i, "")
    .replace(/\s+/g, "");

  if (!cleaned) {
    throw new RangeError("Valor monetário vazio.");
  }

  const sign = cleaned.startsWith("-") ? -1n : 1n;
  const unsigned = cleaned.replace(/^[+-]/, "");

  // Normaliza formato brasileiro (1.234,56) ou ponto decimal simples (1234.56)
  let integerPart = "";
  let fractionPart = "";

  if (unsigned.includes(",")) {
    const parts = unsigned.split(",");
    if (parts.length !== 2) {
      throw new RangeError(`Formato monetário inválido: "${raw}"`);
    }
    integerPart = (parts[0] ?? "").replace(/\./g, "");
    fractionPart = parts[1] ?? "";
  } else {
    const dotParts = unsigned.split(".");
    if (dotParts.length === 1) {
      integerPart = dotParts[0] ?? "";
    } else if (dotParts.length === 2 && (dotParts[1]?.length ?? 0) <= 2) {
      integerPart = dotParts[0] ?? "";
      fractionPart = dotParts[1] ?? "";
    } else {
      // Pontos como separadores de milhar (ex: 1.000)
      integerPart = unsigned.replace(/\./g, "");
    }
  }

  if (!/^\d+$/.test(integerPart) || (fractionPart !== "" && !/^\d{1,2}$/.test(fractionPart))) {
    throw new RangeError(`Formato monetário inválido: "${raw}"`);
  }

  const paddedFraction = fractionPart.padEnd(2, "0");
  return sign * (BigInt(integerPart) * 100n + BigInt(paddedFraction));
}

/**
 * Converte centavos bigint para string decimal exata ("123.45" ou "-0.50") para serialização JSON segura.
 */
export function centsToDecimalString(cents: Cents): string {
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  return `${sign}${whole.toString()}.${frac}`;
}

/**
 * Converte centavos bigint para string inteira para transporte seguro em JSON / Postgres BIGINT.
 */
export function centsToJsonString(cents: Cents): string {
  return cents.toString();
}

/**
 * Converte centavos bigint para number somente após validar limites seguros (para gráficos de UI).
 */
export function centsToSafeNumber(cents: Cents): number {
  if (cents > MAX_SAFE_CENTS || cents < MIN_SAFE_CENTS) {
    throw new RangeError(`Valor em centavos excede Number.MAX_SAFE_INTEGER: ${cents.toString()}`);
  }
  return Number(cents);
}

/**
 * Formata centavos em Real brasileiro (BRL) com separadores pt-BR.
 */
export function formatBrl(cents: Cents): string {
  const sign = cents < 0n ? "-" : "";
  const abs = cents < 0n ? -cents : cents;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");

  // Inserir pontos de milhar via regex para suportar valores maiores que MAX_SAFE_INTEGER
  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${wholeFormatted},${frac}`;
}

/**
 * Multiplica centavos por uma proporção expressa em basis points inteiros (ex: 1500 bps = 15,00%)
 * com regra explícita de arredondamento.
 */
export function multiplyByBps(cents: Cents, bps: bigint, mode: RoundingMode = "HALF_EVEN"): Cents {
  return divideAndRound(cents * bps, 10_000n, mode);
}

/**
 * Divisão inteira exata com regra explícita de arredondamento.
 */
export function divideAndRound(numerator: bigint, denominator: bigint, mode: RoundingMode = "HALF_EVEN"): Cents {
  if (denominator === 0n) {
    throw new RangeError("Divisão por zero.");
  }

  const sign = (numerator < 0n) !== (denominator < 0n) ? -1n : 1n;
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;

  const quotient = absNum / absDen;
  const remainder = absNum % absDen;

  if (remainder === 0n || mode === "TRUNC") {
    return sign * quotient;
  }

  const twiceRemainder = remainder * 2n;
  if (twiceRemainder > absDen) {
    return sign * (quotient + 1n);
  }
  if (twiceRemainder < absDen) {
    return sign * quotient;
  }

  // Empate exato (0.5)
  if (mode === "HALF_UP") {
    return sign * (quotient + 1n);
  }
  // HALF_EVEN (banker's rounding)
  return sign * (quotient % 2n === 0n ? quotient : quotient + 1n);
}

/**
 * Divide uma compra parcelada em N parcelas inteiras em centavos.
 * Regra Seção 18.3: distribui centavos residuais na primeira parcela por padrão.
 * Garante que soma(parcelas) === totalCents.
 */
export function splitInstallments(totalCents: Cents, count: number): Cents[] {
  if (!Number.isInteger(count) || count < 1 || count > 120) {
    throw new RangeError(`Quantidade de parcelas inválida: ${count}`);
  }
  if (totalCents <= 0n) {
    throw new RangeError("Valor total do parcelamento deve ser positivo.");
  }

  const n = BigInt(count);
  const base = totalCents / n;
  const remainder = totalCents % n;

  const installments: Cents[] = [];
  for (let i = 0; i < count; i += 1) {
    installments.push(i === 0 ? base + remainder : base);
  }
  return installments;
}

/**
 * Valida parcelas ajustadas manualmente para corresponder à fatura real,
 * garantindo que todas sejam positivas e a soma seja exatamente igual ao valor integral.
 */
export function validateCustomInstallments(totalCents: Cents, installments: readonly Cents[]): boolean {
  if (installments.length === 0) {
    return false;
  }
  let sum = 0n;
  for (const part of installments) {
    if (part <= 0n) {
      return false;
    }
    sum += part;
  }
  return sum === totalCents;
}

export function sumCents(values: readonly Cents[]): Cents {
  let total = 0n;
  for (const v of values) {
    total += v;
  }
  return total;
}

export function maxCents(a: Cents, b: Cents): Cents {
  return a >= b ? a : b;
}

export function minCents(a: Cents, b: Cents): Cents {
  return a <= b ? a : b;
}
