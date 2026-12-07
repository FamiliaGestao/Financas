/**
 * Formata uma string inteira de centavos (ex: "123456" ou "-500") em BRL ("R$ 1.234,56")
 * diretamente via BigInt, sem perda de precisão.
 */
export function formatCentsStrBrl(centsStr: string | null | undefined): string {
  if (centsStr === null || centsStr === undefined || centsStr === "") {
    return "—";
  }
  const value = BigInt(centsStr);
  const sign = value < 0n ? "-" : "";
  const abs = value < 0n ? -value : value;
  const whole = abs / 100n;
  const frac = (abs % 100n).toString().padStart(2, "0");
  const wholeFormatted = whole.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${sign}R$ ${wholeFormatted},${frac}`;
}

export function formatIsoDatePtBr(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parts = iso.split("-");
  if (parts.length !== 3) return iso;
  return `${parts[2]}/${parts[1]}/${parts[0]}`;
}
