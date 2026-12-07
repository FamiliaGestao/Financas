import { ConfiguracoesClient } from "@/features/configuracoes/ConfiguracoesClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function ConfiguracoesPage() {
  return <ConfiguracoesClient initialData={getSerializedDashboard()} />;
}
