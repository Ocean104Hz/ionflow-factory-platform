import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { PREditor } from "@/src/features/purchase-requisitions/pr-editor";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";
async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("pr");
  return <PREditor />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
