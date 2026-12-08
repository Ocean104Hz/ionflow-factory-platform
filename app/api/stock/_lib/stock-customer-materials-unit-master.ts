import "server-only";

import type { MasterRow } from "@/src/features/master-data/master-domain";
import type { AuthenticatedFactoryUser } from "@/src/server/auth/auth-service.ts";

import {
  StockUnitMasterError,
  confirmStockUnitPlan,
  lockStockUnitMasters,
  readStockUnitPlan,
  type StockUnitPlan,
  type StockUnitPlanEntry,
  type StockUnitReference,
} from "./stock-unit-master";
import type { StockWriteQueries } from "./stock-write-database.ts";

const MODULE_KEY = "stock_customer_materials";

export class CustomerMaterialsUnitMasterError extends StockUnitMasterError {
  constructor(code: StockUnitMasterError["code"], message: string) {
    super(code, message);
    this.name = "CustomerMaterialsUnitMasterError";
  }
}

export type CustomerMaterialsUnitPlanEntry = StockUnitPlanEntry;
export type CustomerMaterialsUnitPlan = StockUnitPlan;
export type CustomerMaterialsUnitReference = StockUnitReference;

// Keep the existing API's error contract while sharing the unit master logic.
async function withCustomerMaterialsUnitErrors<T>(
  work: () => Promise<T>,
): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (error instanceof StockUnitMasterError) {
      throw new CustomerMaterialsUnitMasterError(error.code, error.message);
    }
    throw error;
  }
}

export async function readCustomerMaterialsUnitPlan(
  db: StockWriteQueries,
  sourceUnits: readonly (string | null | undefined)[],
): Promise<CustomerMaterialsUnitPlan> {
  return withCustomerMaterialsUnitErrors(() =>
    readStockUnitPlan(db, MODULE_KEY, sourceUnits),
  );
}

export async function lockCustomerMaterialsUnitMasters(
  db: StockWriteQueries,
): Promise<void> {
  return lockStockUnitMasters(db);
}

// Confirm only inside the existing stock write transaction, after preview
// verification. The shared service retains the factory_admin requirement.
export async function confirmCustomerMaterialsUnitPlan(
  db: StockWriteQueries,
  sourceUnits: readonly (string | null | undefined)[],
  expectedFingerprint: string,
  user: AuthenticatedFactoryUser,
): Promise<{
  references: ReadonlyMap<string, CustomerMaterialsUnitReference>;
  created: readonly MasterRow[];
}> {
  return withCustomerMaterialsUnitErrors(() =>
    confirmStockUnitPlan(db, MODULE_KEY, sourceUnits, expectedFingerprint, user),
  );
}
