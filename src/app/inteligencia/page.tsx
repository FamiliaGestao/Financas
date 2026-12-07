import { InteligenciaClient } from "@/features/inteligencia/InteligenciaClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedIntelligenceOverview } from "@/services/intelligence-service";

export const dynamic = "force-dynamic";

export default async function InteligenciaPage() {
  const userId = await requirePageSessionUserId();
  const overview = getSerializedIntelligenceOverview({
    scope: "shared",
    sessionUserId: userId,
  });

  return <InteligenciaClient initialData={overview} />;
}
