import { FactoryWorkspace } from "../workspace";
import { Dashboard } from "@/src/features/dashboard/dashboard";

export const instant = false;

export default function Page({
  params,
}: {
  params: Promise<{ factoryId: string }>;
}) {
  return (
    <FactoryWorkspace
      params={params}
      moduleKey="dashboard"
      render={({ factoryId }) => (
        <Dashboard key={factoryId} factoryId={factoryId} />
      )}
    />
  );
}
