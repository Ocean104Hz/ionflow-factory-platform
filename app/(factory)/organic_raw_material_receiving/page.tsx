import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { OrganicRawMaterialReceivingWorkspace } from "@/src/features/organic_raw_material_receiving/organic_raw_material_receiving_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("organic_raw_material_receiving");
  return <OrganicRawMaterialReceivingWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
