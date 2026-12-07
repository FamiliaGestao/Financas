import { ConfiguracoesClient } from "@/features/configuracoes/ConfiguracoesClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage() {
  const userId = await requirePageSessionUserId();
  return <ConfiguracoesClient initialData={getSerializedDashboard(undefined, userId)} />;
}
