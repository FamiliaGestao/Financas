import Image from "next/image";

export function FinanceBrandMark({ size = 36 }: { size?: number }) {
  return <Image src="/icons/icon-192.svg" alt="" width={size} height={size} unoptimized className="shrink-0 rounded-xl" />;
}
