import { FactoryWorkspace } from "../workspace";
import { FactoryHubOrders } from "@/src/features/production-orders/factory-hub-orders";

export const instant = false;

export default function Page({
  params,
}: {
  params: Promise<{ factoryId: string }>;
}) {
  return (
    <FactoryWorkspace
      params={params}
      moduleKey="production_orders"
      render={({ factoryId, canChangeOrders }) => (
        <FactoryHubOrders
          key={factoryId}
          factoryId={factoryId}
          canChange={canChangeOrders}
        />
      )}
    />
  );
}
