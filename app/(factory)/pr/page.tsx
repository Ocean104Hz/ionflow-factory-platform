import { Suspense } from "react";
import { PRList } from "@/src/features/purchase-requisitions/pr-list";
import { LoadingState } from "@/src/components/factory/patterns";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedPRPage() {
  await requireAuthenticatedFactoryModule("pr");

  return <PRList />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedPRPage />
    </Suspense>
  );
}