import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { PackagingWorkspace } from "@/src/features/packaging-reports/packaging-workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("packaging_report");
  return <PackagingWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
