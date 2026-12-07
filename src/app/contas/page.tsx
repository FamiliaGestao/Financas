import { ContasClient } from "@/features/contas/ContasClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function ContasPage() {
  const userId = await requirePageSessionUserId();
  return <ContasClient initialData={getSerializedDashboard(undefined, userId)} />;
}
