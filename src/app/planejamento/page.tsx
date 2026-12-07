import { PlanejamentoClient } from "@/features/planejamento/PlanejamentoClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getPlanningOverview } from "@/services/planning-service";

export const dynamic = "force-dynamic";

export default async function PlanejamentoPage() {
  const userId = await requirePageSessionUserId();
  return <PlanejamentoClient initialData={getPlanningOverview({ sessionUserId: userId })} />;
}
