import { FamiliaClient } from "@/features/familia/FamiliaClient";
import { getSerializedDashboard } from "@/services/financial-service";

export const dynamic = "force-dynamic";

export default function FamiliaPage() {
  return <FamiliaClient initialData={getSerializedDashboard()} />;
}
