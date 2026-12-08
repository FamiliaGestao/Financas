import Image from "next/image";

export function FinanceBrandMark({ size = 36 }: { size?: number }) {
  return (
    <Image src="/brand/stravix-finance-mark.svg" alt="" width={Math.round(size * 204 / 132)} height={size} unoptimized className="shrink-0 object-contain" />
  );
}
