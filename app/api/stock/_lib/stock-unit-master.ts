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

export type StockUnitModule =
  | "stock_customer_materials"
  | "stock_products"
  | "stock_remaining_materials_ff";

const UNIT_POLICIES = {
  stock_customer_materials: {
    allowBlank: false,
    requireAdminToCreate: true,
    fingerprintVersion: "customer-materials-unit-plan-v1",
  },
  stock_products: {
    allowBlank: true,
    requireAdminToCreate: false,
    fingerprintVersion: "stock-products-unit-plan-v1",
  },
  stock_remaining_materials_ff: {
    allowBlank: false,
    requireAdminToCreate: true,
    fingerprintVersion: "remaining-materials-ff-unit-plan-v1",
  },
} as const;

export class StockUnitMasterError extends Error {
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
    this.name = "StockUnitMasterError";
  }
}

type StoredUnit = {
  row: MasterRow;
  version: string;
};

type UnitPlanBase = {
  key: string;
  source_units: string[];
  code: string;
  name: string;
};

export type StockUnitPlanEntry = UnitPlanBase &
  (
    | { action: "reuse"; master_id: string; version: string }
    | { action: "create"; master_id: null; version: null }
  );

export type StockUnitPlan = {
  entries: StockUnitPlanEntry[];
  fingerprint: string;
};

export type StockUnitReference = MasterSnapshot & { kind: "units" };

type SourceUnit = string | null | undefined;

function normalizeUnit(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}

// Match the previous unit validation, without a control-character regex.
// Iteration by code point also preserves valid supplementary characters.
function hasInvalidCharacters(value: string): boolean {
  for (const character of value) {
    const code = character.codePointAt(0);
    if (
      code !== undefined &&
      (code <= 0x1f || code === 0x7f || (code >= 0xd800 && code <= 0xdfff))
    ) {
      return true;
    }
  }
  return false;
}

/** A blank has no master reference. Never generate a master for it. */
export function isBlankStockUnit(value: unknown): boolean {
  return (
    value === null ||
    value === undefined ||
    (typeof value === "string" &&
      value.trim() === "" &&
      !hasInvalidCharacters(value))
  );
}

function validUnitName(value: unknown): value is string {
  return (
    typeof value === "string" &&
    value.trim().length > 0 &&
    value.trim().length <= 100 &&
    !hasInvalidCharacters(value)
  );
}

function invalidMaster(): never {
  throw new StockUnitMasterError(
    "UNIT_MASTER_INVALID",
    "ข้อมูล Master หน่วยนับไม่ถูกต้อง กรุณาตรวจสอบข้อมูลตั้งค่า",
  );
}

function sha256(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

// Same deterministic code as the existing Customer Materials helper.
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
  moduleKey: StockUnitModule,
  sourceUnits: readonly SourceUnit[],
  stored: readonly StoredUnit[],
): StockUnitPlan {
  const policy = UNIT_POLICIES[moduleKey];
  const groups = new Map<string, Set<string>>();

  for (const source of sourceUnits) {
    if (policy.allowBlank && isBlankStockUnit(source)) continue;
    if (!validUnitName(source)) {
      throw new StockUnitMasterError(
        "UNIT_INVALID",
        "หน่วยนับต้องไม่ว่างและมีความยาวไม่เกิน 100 ตัวอักษร",
      );
    }
    const key = normalizeUnit(source);
    const literals = groups.get(key) ?? new Set<string>();
    literals.add(source);
    groups.set(key, literals);
  }

  // Match names and configured aliases, never infer unit equivalence.
  const byName = new Map<string, StoredUnit[]>();
  const occupiedCodes = new Set(
    stored.map(({ row }) => normalizeUnit(row.code)),
  );

  for (const unit of stored) {
    const keys = new Set(
      [unit.row.name, ...unit.row.aliases].map(normalizeUnit),
    );
    for (const key of keys) {
      const matches = byName.get(key) ?? [];
      matches.push(unit);
      byName.set(key, matches);
    }
  }

  const entries: StockUnitPlanEntry[] = [];

  for (const key of [...groups.keys()].sort()) {
    const source_units = [...(groups.get(key) ?? [])].sort();
    const name = source_units[0]?.trim();
    if (!name) return invalidMaster();

    const matches = byName.get(key) ?? [];
    if (matches.length > 1) {
      throw new StockUnitMasterError(
        "UNIT_AMBIGUOUS",
        `หน่วยนับ ${name} ตรงกับ Master หลายรายการ กรุณาตรวจสอบชื่อและ aliases`,
      );
    }

    const existing = matches[0];
    if (existing) {
      if (!existing.row.active) {
        throw new StockUnitMasterError(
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
      throw new StockUnitMasterError(
        "UNIT_CODE_CONFLICT",
        `ไม่สามารถสร้างรหัสหน่วยนับสำหรับ ${name} ได้ เนื่องจากรหัสซ้ำ`,
      );
    }
    occupiedCodes.add(normalizeUnit(code));
    entries.push({
      key,
      source_units,
      name,
      code,
      action: "create",
      master_id: null,
      version: null,
    });
  }

  // Preserve the legacy Customer Materials fingerprint exactly. Bind the
  // complete master state so that any master change invalidates a preview.
  const fingerprint = sha256(
    JSON.stringify([
      policy.fingerprintVersion,
      stored.map(({ row, version }) => [
        row.id,
        row.code,
        row.name,
        row.active,
        [...row.aliases].sort(),
        version,
      ]),
      entries,
    ]),
  );
  return { entries, fingerprint };
}

/** Read-only plan. The API must authorize access before calling this helper. */
export async function readStockUnitPlan(
  db: StockWriteQueries,
  moduleKey: StockUnitModule,
  sourceUnits: readonly SourceUnit[],
): Promise<StockUnitPlan> {
  return buildPlan(moduleKey, sourceUnits, await readUnits(db));
}

/** Same transaction lock as the settings master writer and legacy helper. */
export async function lockStockUnitMasters(
  db: StockWriteQueries,
): Promise<void> {
  await db.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
}

function createReferences(
  plan: StockUnitPlan,
  resolved: ReadonlyMap<string, MasterRow>,
): ReadonlyMap<string, StockUnitReference> {
  const references = new Map<string, StockUnitReference>();
  for (const entry of plan.entries) {
    const row = resolved.get(entry.key);
    if (!row) return invalidMaster();
    for (const literal of entry.source_units) {
      references.set(literal, {
        ...snapshot(UNIT_KIND, row, literal),
        kind: UNIT_KIND,
      });
    }
  }
  return references;
}

function findExistingUnit(
  masterRows: readonly MasterRow[],
  masterId: string,
): MasterRow {
  const row = masterRows.find((candidate) => candidate.id === masterId);
  if (!row || !row.active) return invalidMaster();
  return row;
}

/**
 * Manual writes may reuse active masters only, never create new ones.
 * The caller must use the stock write transaction and lock the unit master
 * before taking any stock/period/SO locks. Blank inputs get no reference.
 */
export async function resolveExistingStockUnitReferences(
  db: StockWriteQueries,
  moduleKey: StockUnitModule,
  sourceUnits: readonly SourceUnit[],
  user: AuthenticatedFactoryUser,
): Promise<ReadonlyMap<string, StockUnitReference>> {
  requireFactoryModule(user, moduleKey);
  await lockStockUnitMasters(db);
  const stored = await readUnits(db);
  const plan = buildPlan(moduleKey, sourceUnits, stored);
  const masterRows = stored.map(({ row }) => row);
  const resolved = new Map<string, MasterRow>();

  for (const entry of plan.entries) {
    if (entry.action !== "reuse") {
      throw new StockUnitMasterError(
        "UNIT_INVALID",
        `ไม่พบหน่วยนับ ${entry.name} ใน Master กรุณาเลือกหน่วยนับจากข้อมูลตั้งค่า`,
      );
    }
    resolved.set(entry.key, findExistingUnit(masterRows, entry.master_id));
  }
  return createReferences(plan, resolved);
}

/**
 * Excel confirm only. The API must check its workbook preview token first.
 * Use the same read-write transaction as the complete Stock/SO replacement.
 * Lock the unit master before any stock/period/SO locks and throw on failure.
 * The module key must be a server-side constant, never request input.
 */
export async function confirmStockUnitPlan(
  db: StockWriteQueries,
  moduleKey: StockUnitModule,
  sourceUnits: readonly SourceUnit[],
  expectedFingerprint: string,
  user: AuthenticatedFactoryUser,
): Promise<{
  references: ReadonlyMap<string, StockUnitReference>;
  created: readonly MasterRow[];
}> {
  requireFactoryModule(user, moduleKey);
  await lockStockUnitMasters(db);
  const stored = await readUnits(db);
  const plan = buildPlan(moduleKey, sourceUnits, stored);

  if (expectedFingerprint !== plan.fingerprint) {
    throw new StockUnitMasterError(
      "UNIT_PLAN_STALE",
      "ข้อมูล Master หน่วยนับมีการเปลี่ยนแปลง กรุณาตรวจสอบ Excel ใหม่",
    );
  }

  if (
    UNIT_POLICIES[moduleKey].requireAdminToCreate &&
    plan.entries.some((entry) => entry.action === "create")
  ) {
    requireFactoryRole(user, "factory_admin");
  }

  const masterRows = stored.map(({ row }) => row);
  const resolved = new Map<string, MasterRow>();
  const created: MasterRow[] = [];

  // Validate every insertion before issuing the first INSERT.
  for (const entry of plan.entries) {
    if (entry.action === "reuse") {
      resolved.set(entry.key, findExistingUnit(masterRows, entry.master_id));
      continue;
    }

    const row: MasterRow = {
      ...blankMaster(UNIT_KIND, randomUUID()),
      code: entry.code,
      name: entry.name,
    };
    const error = masterError({ rows: masterRows, personnel: [], used: [] }, row);
    if (error) {
      throw new StockUnitMasterError("UNIT_MASTER_INVALID", error);
    }
    masterRows.push(row);
    resolved.set(entry.key, row);
    created.push(row);
  }

  const references = createReferences(plan, resolved);

  for (const row of created) {
    const inserted = await db.query(
      `INSERT INTO foliar_fertilizer.settings_masters (id, kind, code, payload)
       VALUES ($1, $2, $3, $4::jsonb)
       RETURNING id, code`,
      [row.id, row.kind, row.code, JSON.stringify(row)],
    );
    if (
      inserted.length !== 1 ||
      inserted[0]?.id !== row.id ||
      inserted[0]?.code !== row.code
    ) {
      return invalidMaster();
    }
  }
  return { references, created };
}
