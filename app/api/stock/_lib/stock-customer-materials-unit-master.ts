import "server-only";

import { createHash, randomUUID } from "node:crypto";

import {
  blankMaster,
  masterError,
  snapshot,
  type MasterRow,
  type MasterSnapshot,
} from "@/src/features/master-data/master-domain";
import {
  requireFactoryModule,
  requireFactoryRole,
  type AuthenticatedFactoryUser,
} from "@/src/server/auth/auth-service.ts";
import { parseSettingsMaster } from "@/src/server/settings-postgres.ts";

import type { StockWriteQueries } from "./stock-write-database.ts";

const UNIT_KIND = "units";
const MODULE_KEY = "stock_customer_materials";

export class CustomerMaterialsUnitMasterError extends Error {
  constructor(
    readonly code:
      | "UNIT_INVALID"
      | "UNIT_AMBIGUOUS"
      | "UNIT_INACTIVE"
      | "UNIT_CODE_CONFLICT"
      | "UNIT_PLAN_STALE"
      | "UNIT_MASTER_INVALID",
    message: string,
  ) {
    super(message);
    this.name = "CustomerMaterialsUnitMasterError";
  }
}

interface StoredUnit {
  row: MasterRow;
  version: string;
}

type UnitPlanBase = {
  key: string;
  source_units: string[];
  code: string;
  name: string;
};

export type CustomerMaterialsUnitPlanEntry = UnitPlanBase &
  (
    | { action: "reuse"; master_id: string; version: string }
    | { action: "create"; master_id: null; version: null }
  );

export interface CustomerMaterialsUnitPlan {
  entries: CustomerMaterialsUnitPlanEntry[];
  fingerprint: string;
}

export type CustomerMaterialsUnitReference = MasterSnapshot & {
  kind: "units";
};

// Match the normalization already used by masterError. Do not strip dots,
// guess abbreviations, translate unit names, or convert quantities.
function normalizeUnit(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}

function validUnitName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 100 &&
    !/[\u0000-\u001f\u007f\uD800-\uDFFF]/u.test(value)
  );
}

function invalidMaster(): never {
  throw new CustomerMaterialsUnitMasterError(
    "UNIT_MASTER_INVALID",
    "ข้อมูล Master หน่วยนับไม่ถูกต้อง กรุณาตรวจสอบข้อมูลตั้งค่า",
  );
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

// Master codes must be ASCII and at most 30 characters. The deterministic
// code keeps a repeated preview stable, including Thai-only unit names.
function unitCode(key: string): string {
  return `UNIT-${sha256(key).slice(0, 25).toUpperCase()}`;
}

async function readUnits(db: StockWriteQueries): Promise<StoredUnit[]> {
  const records = await db.query(
    `SELECT id, kind, code, payload, version::text AS version
     FROM foliar_fertilizer.settings_masters
     WHERE kind = $1
     ORDER BY id`,
    [UNIT_KIND],
  );
  const ids = new Set<string>();
  const codes = new Set<string>();
  return records.map((record) => {
    let row: MasterRow;
    try {
      row = parseSettingsMaster(record.payload);
    } catch {
      return invalidMaster();
    }
    if (
      row.kind !== UNIT_KIND ||
      record.kind !== UNIT_KIND ||
      row.id !== record.id ||
      row.code !== record.code ||
      !/^[A-Z0-9_-]{1,30}$/i.test(row.code) ||
      !validUnitName(row.name) ||
      row.aliases.some((alias) => !validUnitName(alias)) ||
      typeof record.version !== "string" ||
      !/^[1-9]\d*$/.test(record.version) ||
      ids.has(row.id) ||
      codes.has(normalizeUnit(row.code))
    ) {
      return invalidMaster();
    }
    ids.add(row.id);
    codes.add(normalizeUnit(row.code));
    return { row, version: record.version };
  });
}

function buildPlan(
  sourceUnits: readonly (string | null | undefined)[],
  stored: readonly StoredUnit[],
): CustomerMaterialsUnitPlan {
  const groups = new Map<string, Set<string>>();
  for (const source of sourceUnits) {
    if (!validUnitName(source)) {
      throw new CustomerMaterialsUnitMasterError(
        "UNIT_INVALID",
        "หน่วยนับต้องไม่ว่างและมีความยาวไม่เกิน 100 ตัวอักษร",
      );
    }
    const key = normalizeUnit(source);
    const literals = groups.get(key) ?? new Set<string>();
    literals.add(source);
    groups.set(key, literals);
  }

  // Deduplicate matches by row, not by alias. One row can contain several
  // spellings of the same name. Different rows must never be picked by order.
  const byName = new Map<string, StoredUnit[]>();
  const occupiedCodes = new Set(stored.map(({ row }) => normalizeUnit(row.code)));
  for (const unit of stored) {
    const keys = new Set([unit.row.name, ...unit.row.aliases].map(normalizeUnit));
    for (const key of keys) {
      const matches = byName.get(key) ?? [];
      matches.push(unit);
      byName.set(key, matches);
    }
  }

  const entries: CustomerMaterialsUnitPlanEntry[] = [];
  for (const key of [...groups.keys()].sort()) {
    const source_units = [...(groups.get(key) ?? [])].sort();
    const name = source_units[0]?.trim();
    if (!name) return invalidMaster();
    const matches = byName.get(key) ?? [];
    if (matches.length > 1) {
      throw new CustomerMaterialsUnitMasterError(
        "UNIT_AMBIGUOUS",
        `หน่วยนับ ${name} ตรงกับ Master หลายรายการ กรุณาตรวจสอบชื่อและ aliases`,
      );
    }
    const existing = matches[0];
    if (existing) {
      if (!existing.row.active) {
        throw new CustomerMaterialsUnitMasterError(
          "UNIT_INACTIVE",
          `หน่วยนับ ${name} ถูกปิดใช้งาน กรุณาตรวจสอบข้อมูลตั้งค่า`,
        );
      }
      entries.push({
        key,
        source_units,
        name: existing.row.name,
        code: existing.row.code,
        action: "reuse",
        master_id: existing.row.id,
        version: existing.version,
      });
      continue;
    }

    const code = unitCode(key);
    if (occupiedCodes.has(normalizeUnit(code))) {
      throw new CustomerMaterialsUnitMasterError(
        "UNIT_CODE_CONFLICT",
        `ไม่สามารถสร้างรหัสหน่วยนับสำหรับ ${name} ได้ เนื่องจากรหัสซ้ำ`,
      );
    }
    occupiedCodes.add(normalizeUnit(code));
    entries.push({ key, source_units, name, code, action: "create", master_id: null, version: null });
  }

  // The whole unit snapshot is part of the fingerprint. A concurrent master
  // rename, alias edit, deactivate or insert requires a new preview.
  const fingerprint = sha256(JSON.stringify([
    "customer-materials-unit-plan-v1",
    stored.map(({ row, version }) => [row.id, row.code, row.name, row.active, [...row.aliases].sort(), version]),
    entries,
  ]));
  return { entries, fingerprint };
}

/** Preview only. The caller can use a read-only repeatable-read transaction. */
export async function readCustomerMaterialsUnitPlan(
  db: StockWriteQueries,
  sourceUnits: readonly (string | null | undefined)[],
): Promise<CustomerMaterialsUnitPlan> {
  return buildPlan(sourceUnits, await readUnits(db));
}

/** Same lock used by saveFactoryMaster in src/server/factory-masters.ts. */
export async function lockCustomerMaterialsUnitMasters(
  db: StockWriteQueries,
): Promise<void> {
  await db.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
}

/**
 * Confirm only, after the workbook preview token has been checked.
 * The caller MUST provide the same read-write transaction as the stock
 * replacement and throw on any failure. Never call from Preview and never
 * start an independent transaction for the master inserts.
 */
export async function confirmCustomerMaterialsUnitPlan(
  db: StockWriteQueries,
  sourceUnits: readonly (string | null | undefined)[],
  expectedFingerprint: string,
  user: AuthenticatedFactoryUser,
): Promise<{
  references: ReadonlyMap<string, CustomerMaterialsUnitReference>;
  created: readonly MasterRow[];
}> {
  requireFactoryModule(user, MODULE_KEY);
  await lockCustomerMaterialsUnitMasters(db);
  const stored = await readUnits(db);
  const plan = buildPlan(sourceUnits, stored);
  if (expectedFingerprint !== plan.fingerprint) {
    throw new CustomerMaterialsUnitMasterError(
      "UNIT_PLAN_STALE",
      "ข้อมูล Master หน่วยนับมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่",
    );
  }
  if (plan.entries.some((entry) => entry.action === "create")) {
    requireFactoryRole(user, "factory_admin");
  }

  const masterRows = stored.map(({ row }) => row);
  const resolved = new Map<string, MasterRow>();
  const created: MasterRow[] = [];
  // Validate every planned insertion before the first write.
  for (const entry of plan.entries) {
    if (entry.action === "reuse") {
      const row = masterRows.find((candidate) => candidate.id === entry.master_id);
      if (!row || !row.active) return invalidMaster();
      resolved.set(entry.key, row);
      continue;
    }
    const row: MasterRow = {
      ...blankMaster(UNIT_KIND, randomUUID()),
      code: entry.code,
      name: entry.name,
    };
    const error = masterError({ rows: masterRows, personnel: [], used: [] }, row);
    if (error) {
      throw new CustomerMaterialsUnitMasterError("UNIT_MASTER_INVALID", error);
    }
    masterRows.push(row);
    resolved.set(entry.key, row);
    created.push(row);
  }

  for (const row of created) {
    const inserted = await db.query(
      `INSERT INTO foliar_fertilizer.settings_masters (id, kind, code, payload)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING id, code`,
      [row.id, row.kind, row.code, JSON.stringify(row)],
    );
    if (inserted.length !== 1 || inserted[0]?.id !== row.id || inserted[0]?.code !== row.code) {
      return invalidMaster();
    }
  }

  const references = new Map<string, CustomerMaterialsUnitReference>();
  for (const entry of plan.entries) {
    const row = resolved.get(entry.key);
    if (!row) return invalidMaster();
    for (const literal of entry.source_units) {
      references.set(literal, { ...snapshot(UNIT_KIND, row, literal), kind: UNIT_KIND });
    }
  }
  return { references, created };
}
