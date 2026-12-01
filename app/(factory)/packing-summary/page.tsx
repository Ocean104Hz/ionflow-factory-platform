import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { PackingSummaryWorkspace } from
  "@/src/features/packing-summary/packing-summary-workspace";

import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("packing_summary");
  return <PackingSummaryWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
