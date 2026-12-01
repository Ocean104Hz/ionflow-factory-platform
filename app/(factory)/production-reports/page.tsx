import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { ProductionReportsWorkspace } from "@/src/features/production-flow/production-reports-workspace";

import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("production_reports");
  return <ProductionReportsWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
