import { Suspense } from "react";
import { LoadingState } from "@/src/components/factory/patterns";
import { OrganicExtractionTemperatureWorkspace } from "@/src/features/organic_extraction_temperature/organic_extraction_temperature_workspace";
import { requireAuthenticatedFactoryModule } from "@/src/server/auth/server-auth";

async function AuthenticatedRouteContent() {
  await requireAuthenticatedFactoryModule("organic_extraction_temperature");
  return <OrganicExtractionTemperatureWorkspace />;
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingState />}>
      <AuthenticatedRouteContent />
    </Suspense>
  );
}
