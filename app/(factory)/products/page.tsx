import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { FoliarPriceRegister } from "@/src/features/documents/foliar-document-list";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";
async function AuthenticatedRouteContent() {
  const user = await requireAuthenticatedFactoryModule("products");
  return <FoliarPriceRegister canEdit={user.roles.includes("factory_admin")} />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
