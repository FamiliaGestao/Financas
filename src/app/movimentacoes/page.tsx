import { MovimentacoesClient } from "@/features/movimentacoes/MovimentacoesClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function MovimentacoesPage() {
  const userId = await requirePageSessionUserId();
  return <MovimentacoesClient initialData={getSerializedDashboard(undefined, userId)} />;
}
