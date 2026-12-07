import { ConfiguracoesClient } from "@/features/configuracoes/ConfiguracoesClient";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function ConfiguracoesPage() {
  const userId = await requirePageSessionUserId();
  const initialData = await runWithHouseholdDataset(userId, () =>
    getSerializedDashboard(undefined, userId),
  );
  return <ConfiguracoesClient initialData={initialData} />;
}
