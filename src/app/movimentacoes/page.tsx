import { MovimentacoesClient } from "@/features/movimentacoes/MovimentacoesClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function MovimentacoesPage() {
  const initialData = getSerializedDashboard();
  return <MovimentacoesClient initialData={initialData} />;
}
