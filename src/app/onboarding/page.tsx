import { OnboardingClient } from "@/features/onboarding/OnboardingClient";
import { requirePageSessionUserId } from "@/security/page-guard";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default async function OnboardingPage() {
  const userId = await requirePageSessionUserId();
  return <OnboardingClient initialData={getSerializedDashboard(undefined, userId)} />;
}
