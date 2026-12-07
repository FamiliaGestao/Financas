import { OnboardingClient } from "@/features/onboarding/OnboardingClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function OnboardingPage() {
  return <OnboardingClient initialData={getSerializedDashboard()} />;
}
