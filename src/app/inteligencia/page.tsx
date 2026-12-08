import { InteligenciaClient } from "@/features/inteligencia/InteligenciaClient";
import { runWithHouseholdDataset } from "@/repositories/request-dataset-context";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedIntelligenceOverview } from "@/services/intelligence-service";

export const dynamic = "force-dynamic";

export default async function InteligenciaPage({
  searchParams,
}: {
  searchParams?: Promise<{ tab?: string }>;
}) {
  const userId = await requirePageSessionUserId();
  const resolved = searchParams ? await searchParams : {};
  const tabParam = resolved.tab;
  const initialTab =
    tabParam === "copilot" || tabParam === "reports" ? tabParam : undefined;
  const overview = await runWithHouseholdDataset(userId, () =>
    getSerializedIntelligenceOverview({
      scope: "shared",
      sessionUserId: userId,
    }),
  );

  return <InteligenciaClient initialData={overview} initialTab={initialTab} />;
}
