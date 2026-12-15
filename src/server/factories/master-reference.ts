import "server-only";
import type { Client } from "pg";
import type { FactoryContext } from "./membership.ts";
import { ManagementError } from "./management.ts";

export type LocationRef = {
  id: string;
  code: string;
  name: string;
  revision: string;
};
export type WarehouseSnapshot = Readonly<
  LocationRef & {
    factoryId: string;
    kind: "warehouses";
    value: string;
    site: Readonly<LocationRef & { active: boolean }> | null;
  }
>;
type Consumer = "pr" | "purchase_orders";
type Rule = "selection" | "sandbox-pr" | "sandbox-po";
const conflict = (): never => {
  throw new ManagementError(409, "ข้อมูลอ้างอิงเปลี่ยนแล้ว กรุณาเลือกใหม่");
};

// Internal to the authorized, transaction-bound reader. The operation is selected by server code.
export async function resolveWarehouse(
  db: Client,
  scope: FactoryContext,
  id: string,
  rule: Rule,
): Promise<WarehouseSnapshot> {
  const consumer: Consumer = rule === "sandbox-po" ? "purchase_orders" : "pr";
  if (!scope.modules.includes(consumer))
    throw new ManagementError(403, "ไม่มีสิทธิ์");
  const {
    rows: [row],
  } = await db.query<LocationRef & { parent_id: string | null }>(
    "SELECT id,code,name,revision::text,parent_id FROM foliar_fertilizer.factory_scoped_masters WHERE factory_id=$1 AND kind='warehouses' AND active AND id=$2",
    [scope.factoryId, id],
  );
  if (!row)
    throw new ManagementError(404, "คลังนี้ไม่พร้อมใช้งาน กรุณาเลือกใหม่");
  const { parent_id, ...warehouse } = row;
  if (parent_id)
    await db.query("SELECT set_config('ionflow.parent_site',$1,true)", [
      parent_id,
    ]);
  const site = parent_id
    ? (
        await db.query<LocationRef & { active: boolean }>(
          "SELECT id,code,name,active,revision::text FROM foliar_fertilizer.factory_scoped_masters WHERE factory_id=$1 AND kind='sites' AND id=$2",
          [scope.factoryId, parent_id],
        )
      ).rows[0]
    : null;
  if ((parent_id && !site) || (rule !== "selection" && !site?.active))
    return conflict();
  return Object.freeze({
    ...warehouse,
    kind: "warehouses",
    factoryId: scope.factoryId,
    value: row.code,
    site: site ? Object.freeze(site) : null,
  });
}

// Only for already-authorized persisted documents. Never resolve missing ownership by code.
export function historicalWarehouse(
  owner: string,
  stored: Partial<WarehouseSnapshot> | null,
) {
  if (
    !stored?.id ||
    !stored.factoryId ||
    stored.factoryId !== owner ||
    stored.kind !== "warehouses" ||
    !stored.name ||
    !stored.code
  )
    return { state: "unresolved" } as const;
  return { state: "historical", snapshot: structuredClone(stored) } as const;
}
export function validateCopy(
  current: WarehouseSnapshot,
  previous: WarehouseSnapshot,
) {
  if (
    previous.factoryId !== current.factoryId ||
    previous.kind !== current.kind ||
    previous.id !== current.id ||
    previous.revision !== current.revision ||
    previous.site?.id !== current.site?.id ||
    previous.site?.revision !== current.site?.revision
  )
    return conflict();
  return current;
}
