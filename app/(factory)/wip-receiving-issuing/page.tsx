import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { WipReceivingIssuingWorkspace } from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("wip_receiving_issuing");
  return <WipReceivingIssuingWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
