
import { Suspense } from "react";
import { SettingsPage } from "@/src/components/factory/settings-page";
import { LoadingState } from "@/src/components/factory/patterns";
import { requireAuthenticatedFactoryRole } from "@/src/server/auth/server-auth";

async function AuthenticatedSettingsPage() {
  await requireAuthenticatedFactoryRole("factory_admin");

  return <SettingsPage />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedSettingsPage />
    </Suspense>
  );
}
