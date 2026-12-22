import "server-only";

import {
  WIP_ADDITIONAL_ISSUE_FIELDS,
  WIP_QUANTITY_FIELDS,
} from "../../features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import type { ReadOnlyQueries, WriteQueries } from "../database/database.ts";

/**
 * Registry for the live WIP ledger, not the per-period Excel snapshots.
 * Existing openings retain their shared cutover and legacy form identities.
 * Each additional item gets its own confirmed opening date in a separate group.
 * Do not expose the writer through an API until the ledger, date projections,
 * and organic document validators also consume this registry.
 */
export const WIP_REGISTRY_ORIGINAL_GROUP = "stock_wip_ff_opening";
export const WIP_REGISTRY_ITEM_GROUP = "stock_wip_ff_item_opening";
/** Separate source from the organic-document ledger; never cancel it during organic sync. */
export const WIP_REGISTRY_INITIAL_MOVEMENT_GROUP = "stock_wip_ff_init_moves";
export const WIP_REGISTRY_DAILY_FIELDS = [
  "received",
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
  "transfer_bio",
] as const;
export type WipRegistryDailyField = (typeof WIP_REGISTRY_DAILY_FIELDS)[number];
const MAX_REGISTRY_DAILY_ROWS = 31;
const MAX_REGISTRY_REMARK_LENGTH = 2000;
const WIP_REGISTRY_MOVEMENT_TYPES = {
  received: "RECEIPT",
  used_for_production: "ISSUE",
  used_for_packaging: "ISSUE",
  other_issues: "ISSUE",
  transfer_kan_1: "TRANSFER",
  transfer_kan_3: "TRANSFER",
  transfer_ico: "TRANSFER",
  transfer_bio: "TRANSFER",
} as const satisfies Record<WipRegistryDailyField, string>;
export const WIP_REGISTRY_UNITS = ["ลิตร", "กก."] as const;
export type WipRegistryUnit = (typeof WIP_REGISTRY_UNITS)[number];

export type WipRegistryItem = Readonly<{
  stock_item_id: string;
  wip_item_id: string;
  code_new: string;
  code_old: string | null;
  name: string;
  unit: WipRegistryUnit;
  opening_date: string;
  opening_balance: string;
  ledger_line_no: number;
}>;

export type WipRegistryCreateInput = Readonly<{
  code_new: string;
  code_old: string;
  name: string;
  unit: WipRegistryUnit;
  opening_date: string;
  opening_balance: string;
}>;

export type WipRegistryDailyInput = Readonly<{
  date: string;
  values: Readonly<Record<WipRegistryDailyField, string>>;
  remark?: string;
}>;

export type WipRegistryCreateWithMovementsInput = WipRegistryCreateInput & Readonly<{
  daily: readonly WipRegistryDailyInput[];
}>;

/** Verified registry-origin amounts, separate from organic-document movements. */
export type WipRegistryInitialMovement = WipRegistryDailyInput & Readonly<{
  stock_item_id: string;
  wip_item_id: string;
}>;

// Compatibility only: these eight identities already appear in saved forms.
// New arbitrary codes get a stable ID derived from their database master ID.
const LEGACY_IDENTITIES = new Map([
  ["WIP-LQO-001", { id: "wip-12", lineNo: 1 }],
  ["WIP-LQO-003", { id: "wip-03", lineNo: 2 }],
  ["WIP-LQO-005", { id: "wip-04", lineNo: 3 }],
  ["WIP-LQO-004", { id: "wip-05", lineNo: 4 }],
  ["WIP-LQO-002", { id: "wip-06", lineNo: 5 }],
  ["WIP-LQO-006", { id: "wip-07", lineNo: 6 }],
  ["WIP-LQO-007", { id: "wip-13", lineNo: 7 }],
  ["WIP-PDAM-01", { id: "wip-14", lineNo: 8 }],
]);

export class WipRegistryError extends Error {
  constructor(readonly code: string, readonly status: 400 | 409 | 503) {
    super(code);
    this.name = "WipRegistryError";
  }
}

function invalid(): never {
  throw new WipRegistryError("WIP_REGISTRY_INVALID_INPUT", 400);
}

function conflict(code: string): never {
  throw new WipRegistryError(code, 409);
}

function corrupt(): never {
  throw new WipRegistryError("WIP_REGISTRY_INVALID_STORED_DATA", 503);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isDate(value: unknown): value is string {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
    value >= "0001-01-01" && Number.isFinite(Date.parse(value)) &&
    new Date(value).toISOString().slice(0, 10) === value;
}

function isUnit(value: unknown): value is WipRegistryUnit {
  return WIP_REGISTRY_UNITS.some((unit) => unit === value);
}

function validDbId(value: unknown): value is string {
  return typeof value === "string" && /^[1-9]\d{0,18}$/.test(value) &&
    (value.length < 19 || value <= "9223372036854775807");
}

function canonicalAmount(value: unknown): string | null {
  if (typeof value !== "string" || !/^\d+(?:\.\d+)?$/.test(value)) return null;
  const [whole, fraction = ""] = value.split(".");
  const integer = whole.replace(/^0+(?=\d)/, "");
  const decimals = fraction.replace(/0+$/, "");
  return decimals ? `${integer}.${decimals}` : integer;
}

function readText(value: unknown, max: number, allowEmpty = false): string {
  if (typeof value !== "string") return invalid();
  const result = value.trim();
  if ((!allowEmpty && !result) || result.length > max || result.includes("\0") || /[\r\n\t]/.test(result)) {
    return invalid();
  }
  return result;
}

/** Parse user input without inventing a date, amount, or unit. */
export function parseWipRegistryCreateInput(input: unknown): WipRegistryCreateInput {
  if (!isRecord(input) || Object.keys(input).some((key) => ![
    "code_new", "code_old", "name", "unit", "opening_date", "opening_balance",
  ].includes(key))) return invalid();
  const codeNew = readText(input.code_new, 100).toUpperCase();
  const codeOld = readText(input.code_old ?? "", 100, true);
  const name = readText(input.name, 300);
  if (!isUnit(input.unit) || !isDate(input.opening_date) ||
      typeof input.opening_balance !== "string" || input.opening_balance.length > 100) {
    return invalid();
  }
  const amount = canonicalAmount(input.opening_balance.trim());
  if (amount === null) return invalid();
  return {
    code_new: codeNew, code_old: codeOld, name, unit: input.unit,
    opening_date: input.opening_date, opening_balance: amount,
  };
}

/** Normalize daily quantities and optional notes, including legacy rows. */
function readRegistryDailyRows(
  raw: unknown,
  openingDate: string,
  openingBalance: string,
  latestDate: string,
): WipRegistryDailyInput[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_REGISTRY_DAILY_ROWS) {
    return invalid();
  }
  const dates = new Set<string>();
  const daily: WipRegistryDailyInput[] = [];
  for (const row of raw as unknown[]) {
    if (!isRecord(row) || Object.keys(row).some((key) =>
        !["date", "values", "remark"].includes(key)) ||
        !isDate(row.date) || row.date < openingDate || row.date > latestDate ||
        dates.has(row.date) || !isRecord(row.values) ||
        Object.keys(row.values).length !== WIP_REGISTRY_DAILY_FIELDS.length) {
      return invalid();
    }
    const values: Record<WipRegistryDailyField, string> = {
      received: "",
      used_for_production: "",
      used_for_packaging: "",
      other_issues: "",
      transfer_kan_1: "",
      transfer_kan_3: "",
      transfer_ico: "",
      transfer_bio: "",
    };
    for (const field of WIP_REGISTRY_DAILY_FIELDS) {
      if (!Object.hasOwn(row.values, field)) return invalid();
      const value = row.values[field];
      if (typeof value !== "string" || value.length > 100) return invalid();
      const trimmed = value.trim();
      const amount = trimmed === "" ? "" : canonicalAmount(trimmed);
      if (amount === null) return invalid();
      values[field] = amount;
    }
    let remark = "";
    if (Object.hasOwn(row, "remark")) {
      if (typeof row.remark !== "string" ||
          row.remark.length > MAX_REGISTRY_REMARK_LENGTH ||
          row.remark.includes("\0")) return invalid();
      remark = row.remark.trim();
    }
    if (!remark && WIP_REGISTRY_DAILY_FIELDS.every((field) => values[field] === "")) {
      return invalid();
    }
    dates.add(row.date);
    daily.push({ date: row.date, values, ...(remark ? { remark } : {}) });
  }
  daily.sort((left, right) => left.date.localeCompare(right.date));

  // Exact decimal arithmetic, not floating-point stock quantities.
  const scale = Math.max(
    (openingBalance.split(".")[1] ?? "").length,
    ...daily.flatMap(({ values }) => WIP_REGISTRY_DAILY_FIELDS.map(
      (field) => (values[field].split(".")[1] ?? "").length,
    )),
  );
  const scaled = (value: string): bigint => {
    const [whole = "", fraction = ""] = value.split(".");
    return BigInt(`${whole || "0"}${fraction.padEnd(scale, "0")}`);
  };
  let balance = scaled(openingBalance);
  for (const { values } of daily) {
    balance += scaled(values.received);
    for (const field of WIP_REGISTRY_DAILY_FIELDS) {
      if (field !== "received") balance -= scaled(values[field]);
    }
    if (balance < BigInt(0)) {
      throw new WipRegistryError("WIP_REGISTRY_NEGATIVE_BALANCE", 400);
    }
  }
  return daily;
}

/** Separate parser: the opening-only API must still reject extra daily data. */
export function parseWipRegistryCreateWithMovementsInput(
  raw: unknown,
  now = new Date(),
): WipRegistryCreateWithMovementsInput {
  if (!isRecord(raw) || !Object.hasOwn(raw, "daily")) return invalid();
  const { daily, ...item } = raw;
  const input = parseWipRegistryCreateInput(item);
  const today = todayInBangkok(now);
  if (!isDate(today) || input.opening_date > today) return invalid();
  return {
    ...input,
    daily: readRegistryDailyRows(daily, input.opening_date, input.opening_balance, today),
  };
}

function readOpeningAmount(row: Record<string, unknown>): string {
  if (row.quantity === null && canonicalAmount(row.counted_qty) === "0") return "0";
  const quantity = canonicalAmount(row.quantity);
  if (row.counted_qty === null && quantity !== null && quantity !== "0") return quantity;
  return corrupt();
}

/** Read only confirmed live openings; snapshot item IDs are not live identities. */
export async function readWipStockRegistry(db: ReadOnlyQueries): Promise<WipRegistryItem[]> {
  const rows = await db.query(
    `SELECT d.source_group_code, d.document_type, d.id::text AS document_id,
            to_char(d.document_date, 'YYYY-MM-DD') AS opening_date,
            to_char(l.occurred_on, 'YYYY-MM-DD') AS occurred_on,
            l.line_no, i.id::text AS stock_item_id, i.item_code AS code_new,
            i.legacy_code AS code_old, i.name, i.item_type, i.is_active,
            i.stock_unit, l.unit, l.owner_kind, l.quantity::text AS quantity,
            l.counted_qty::text AS counted_qty,
            l.source_data ->> 'wip_item_id' AS stored_wip_id,
            l.source_data ->> 'ledger_line_no' AS stored_ledger_line_no
     FROM foliar_fertilizer.m_stock_documents d
     LEFT JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     LEFT JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
     WHERE d.source_group_code IN ($1, $2) AND d.status = 'CONFIRMED'
     ORDER BY d.document_date, d.id, l.line_no`,
    [WIP_REGISTRY_ORIGINAL_GROUP, WIP_REGISTRY_ITEM_GROUP],
  );
  const items: WipRegistryItem[] = [];
  const codes = new Set<string>();
  const stockIds = new Set<string>();
  const wipIds = new Set<string>();
  const ledgerLines = new Set<number>();
  const addedHeaders = new Set<string>();
  let originalDate: string | null = null;

  for (const row of rows) {
    if (row.document_type !== "OPENING" || !validDbId(row.document_id) ||
        !validDbId(row.stock_item_id) || row.item_type !== "WIP" ||
        row.is_active !== true || row.owner_kind !== "COMPANY" ||
        !isDate(row.opening_date) ||
        (row.occurred_on !== null && row.occurred_on !== row.opening_date) ||
        typeof row.code_new !== "string" || !row.code_new || row.code_new !== row.code_new.trim() ||
        (row.code_old !== null && typeof row.code_old !== "string") ||
        typeof row.name !== "string" || !row.name.trim() || !isUnit(row.stock_unit) ||
        (row.unit !== null && row.unit !== "" && row.unit !== row.stock_unit)) return corrupt();
    const codeKey = row.code_new.toUpperCase();
    const legacy = LEGACY_IDENTITIES.get(codeKey);
    const original = row.source_group_code === WIP_REGISTRY_ORIGINAL_GROUP;
    let id: string;
    let lineNo: number;
    if (original) {
      if (!legacy || row.line_no !== legacy.lineNo ||
          (row.stored_wip_id !== null && row.stored_wip_id !== legacy.id) ||
          (originalDate !== null && originalDate !== row.opening_date)) return corrupt();
      originalDate = row.opening_date;
      id = legacy.id;
      lineNo = legacy.lineNo;
    } else {
      if (row.source_group_code !== WIP_REGISTRY_ITEM_GROUP ||
          addedHeaders.has(row.document_id) || row.line_no !== 1) return corrupt();
      addedHeaders.add(row.document_id);
      id = legacy?.id ?? `wip-db-${row.stock_item_id}`;
      if (row.stored_wip_id !== id || typeof row.stored_ledger_line_no !== "string" ||
          !/^[1-9]\d*$/.test(row.stored_ledger_line_no)) return corrupt();
      lineNo = Number(row.stored_ledger_line_no);
      if (!Number.isSafeInteger(lineNo) || lineNo > 2147483647 ||
          (legacy ? lineNo !== legacy.lineNo : lineNo <= LEGACY_IDENTITIES.size)) return corrupt();
    }
    if (codes.has(codeKey) || stockIds.has(row.stock_item_id) ||
        wipIds.has(id) || ledgerLines.has(lineNo)) return corrupt();
    codes.add(codeKey);
    stockIds.add(row.stock_item_id);
    wipIds.add(id);
    ledgerLines.add(lineNo);
    items.push({
      stock_item_id: row.stock_item_id, wip_item_id: id, code_new: row.code_new,
      code_old: row.code_old, name: row.name, unit: row.stock_unit,
      opening_date: row.opening_date, opening_balance: readOpeningAmount(row),
      ledger_line_no: lineNo,
    });
  }
  if (items.length && (originalDate === null || items.some((item) => item.opening_date < originalDate))) return corrupt();
  return items.sort((left, right) => left.ledger_line_no - right.ledger_line_no);
}

/** Bangkok calendar date, independent of the server's own time zone. */
function todayInBangkok(now: Date): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", calendar: "gregory", numberingSystem: "latn",
    year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const part = (type: "year" | "month" | "day") => parts.find((entry) => entry.type === type)?.value ?? "";
  return `${part("year")}-${part("month")}-${part("day")}`;
}

/**
 * Caller must authenticate/authorize a live registry write, validate CSRF,
 * and supply a single write transaction. Never call from GET or snapshot save.
 * Use the SAME advisory lock as WIP document posting. Errors must roll back.
 * The existing ledger readers need the registry integration before activation.
 */
export async function createWipStockRegistryItem(
  db: WriteQueries,
  rawInput: unknown,
  now = new Date(),
): Promise<WipRegistryItem> {
  return insertWipStockRegistryItem(db, parseWipRegistryCreateInput(rawInput), now);
}

/** Internal shared writer. Callers own the complete write transaction. */
async function insertWipStockRegistryItem(
  db: WriteQueries,
  input: WipRegistryCreateInput,
  now: Date,
  initialDaily?: readonly WipRegistryDailyInput[],
): Promise<WipRegistryItem> {
  if (input.opening_date > todayInBangkok(now)) return invalid();
  await db.query(
    "SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext($1))",
    ["wip_receiving_issuing"],
  );
  const existing = await readWipStockRegistry(db);
  const cutover = existing.reduce<string | null>((first, item) =>
    first === null || item.opening_date < first ? item.opening_date : first, null);
  if (cutover === null) return conflict("WIP_REGISTRY_ORIGINAL_OPENING_REQUIRED");
  if (input.opening_date < cutover) return conflict("WIP_REGISTRY_BEFORE_CUTOVER");
  if (existing.some((item) => item.code_new.toUpperCase() === input.code_new)) {
    return conflict("WIP_REGISTRY_DUPLICATE_CODE");
  }
  // Historical WIP SNAPSHOT-only masters may share the code. Never reuse or
  // overwrite those identities. Any other existing master is a conflict.
  const possibleLive = await db.query(
    `SELECT i.id::text AS id
     FROM foliar_fertilizer.m_stock_items i
     WHERE upper(btrim(i.item_code)) = $1 AND (
       i.item_type <> 'WIP' OR
       NOT EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
         JOIN foliar_fertilizer.m_stock_documents d ON d.id = l.document_id
         WHERE l.item_id = i.id AND d.document_type = 'SNAPSHOT'
       ) OR EXISTS (
         SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
         JOIN foliar_fertilizer.m_stock_documents d ON d.id = l.document_id
         WHERE l.item_id = i.id AND d.document_type <> 'SNAPSHOT'
       )
     ) LIMIT 1`, [input.code_new],
  );
  if (possibleLive.length) return conflict("WIP_REGISTRY_EXISTING_MASTER_CONFLICT");

  const legacy = LEGACY_IDENTITIES.get(input.code_new);
  if (legacy) {
    // An existing form row may have been saved before the item was activated.
    // Refuse nonzero or malformed prior movements; do not silently rebase them.
    const movements = await db.query(
      `SELECT r.row_data
       FROM foliar_fertilizer.organic_documents d
       CROSS JOIN LATERAL jsonb_array_elements(d.payload::jsonb -> 'rows') r(row_data)
       WHERE d.kind = 'wip_receiving_issuing' AND d.deleted_at IS NULL
         AND r.row_data ->> 'item_id' = $1`, [legacy.id],
    );
    // Keep the organic field contract separate from the eight registry fields.
    // Opening balances are not movements. Only new fields may be absent in
    // historical documents; an explicit invalid value must still be rejected.
    const movementFields = [
      ...WIP_QUANTITY_FIELDS.filter((field) => field !== "opening_balance"),
      ...WIP_ADDITIONAL_ISSUE_FIELDS,
    ];
    for (const movement of movements) {
      if (!isRecord(movement.row_data)) return corrupt();
      for (const field of movementFields) {
        if (
          WIP_ADDITIONAL_ISSUE_FIELDS.some((additional) => additional === field) &&
          !Object.hasOwn(movement.row_data, field)
        ) {
          continue;
        }
        const value = movement.row_data[field];
        if (
          typeof value !== "string" ||
          (value.trim() !== "" && canonicalAmount(value.trim()) !== "0")
        ) {
          return conflict("WIP_REGISTRY_EXISTING_MOVEMENTS_REQUIRE_REVIEW");
        }
      }
    }
  }
  const nextLineNo = Math.max(LEGACY_IDENTITIES.size, ...existing.map((item) => item.ledger_line_no)) + 1;
  const lineNo = legacy?.lineNo ?? nextLineNo;
  if (lineNo > 2147483647 || existing.some((item) => item.ledger_line_no === lineNo)) return corrupt();

  const master = await db.query(
    `INSERT INTO foliar_fertilizer.m_stock_items
       (item_type, item_code, legacy_code, name, stock_unit, is_active)
     VALUES ('WIP', $1, $2, $3, $4, true)
     RETURNING id::text AS id`,
    [input.code_new, input.code_old || null, input.name, input.unit],
  );
  const stockId = master[0]?.id;
  if (master.length !== 1 || !validDbId(stockId)) return corrupt();
  const wipId = legacy?.id ?? `wip-db-${stockId}`;
  const header = await db.query(
    `INSERT INTO foliar_fertilizer.m_stock_documents
       (document_type, document_date, source_group_code, status, note)
     VALUES ('OPENING', $1::date, $2, 'CONFIRMED', $3)
     RETURNING id::text AS id`,
    [input.opening_date, WIP_REGISTRY_ITEM_GROUP, `Confirmed WIP item opening: ${wipId}`],
  );
  const documentId = header[0]?.id;
  if (header.length !== 1 || !validDbId(documentId)) return corrupt();
  await db.query(
    `INSERT INTO foliar_fertilizer.r_stock_document_lines
       (document_id, line_no, item_id, owner_kind, occurred_on,
        quantity, counted_qty, unit, source_data)
     VALUES ($1::bigint, 1, $2::bigint, 'COMPANY', $3::date,
             $4::numeric, $5::numeric, $6, $7::json)`,
    [documentId, stockId, input.opening_date,
      input.opening_balance === "0" ? null : input.opening_balance,
      input.opening_balance === "0" ? "0" : null, input.unit,
      JSON.stringify({ source_kind: "wip_stock_registry", wip_item_id: wipId,
        ledger_line_no: lineNo, opening_balance: input.opening_balance,
        ...(initialDaily === undefined ? {} : { initial_daily: initialDaily }) })],
  );
  const verified = await readWipStockRegistry(db);
  const created = verified.find((item) => item.stock_item_id === stockId);
  if (!created || verified.length !== existing.length + 1 ||
      created.wip_item_id !== wipId || created.code_new !== input.code_new ||
      created.code_old !== (input.code_old || null) || created.name !== input.name ||
      created.unit !== input.unit || created.opening_date !== input.opening_date ||
      created.opening_balance !== input.opening_balance || created.ledger_line_no !== lineNo) return corrupt();
  return created;
}

/* ---------------- Registry-origin initial movements ---------------- */

type InitialMovementLine = Readonly<{
  stock_item_id: string;
  wip_item_id: string;
  date: string;
  field: WipRegistryDailyField;
  quantity: string;
  unit: WipRegistryUnit;
}>;

function initialMovementKey(line: InitialMovementLine): string {
  return `wip-init:${line.stock_item_id}:${line.date}:${line.field}`;
}

function initialMovementLines(
  item: WipRegistryItem,
  daily: readonly WipRegistryDailyInput[],
): InitialMovementLine[] {
  return daily.flatMap(({ date, values }) => WIP_REGISTRY_DAILY_FIELDS.flatMap((field) => {
    const quantity = values[field];
    // Confirmed zero/blank stays in the opening's source_data for audit.
    // Only positive quantities are actual stock movement lines.
    return quantity === "" || quantity === "0" ? [] : [{
      stock_item_id: item.stock_item_id,
      wip_item_id: item.wip_item_id,
      date,
      field,
      quantity,
      unit: item.unit,
    }];
  }));
}

/**
 * Read registry-origin daily amounts and verify them against posted lines.
 * The registry must be read in the SAME database transaction. The audit data
 * on the item opening preserves the original date, eight input fields and optional remark.
 * No Excel amounts or organic documents are included in this reader.
 * A missing/extra/changed posting is an integrity error, never a zero balance.
 */
export async function readWipRegistryInitialMovements(
  db: ReadOnlyQueries,
  registry: readonly WipRegistryItem[],
): Promise<WipRegistryInitialMovement[]> {
  const byStockId = new Map(registry.map((item) => [item.stock_item_id, item]));
  if (byStockId.size !== registry.length) return corrupt();
  const auditRows = await db.query(
    `SELECT l.item_id::text AS stock_item_id,
            l.source_data -> 'initial_daily' AS initial_daily
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.source_group_code = $1 AND d.document_type = 'OPENING'
       AND d.status = 'CONFIRMED'
       AND l.source_data -> 'initial_daily' IS NOT NULL
     ORDER BY l.item_id`,
    [WIP_REGISTRY_ITEM_GROUP],
  );
  const seenItems = new Set<string>();
  const expected = new Map<string, InitialMovementLine>();
  const result: WipRegistryInitialMovement[] = [];
  for (const row of auditRows) {
    const item = typeof row.stock_item_id === "string" ? byStockId.get(row.stock_item_id) : undefined;
    if (!item || seenItems.has(item.stock_item_id)) return corrupt();
    seenItems.add(item.stock_item_id);
    let daily: WipRegistryDailyInput[];
    try {
      daily = readRegistryDailyRows(row.initial_daily, item.opening_date, item.opening_balance, "9999-12-31");
    } catch {
      return corrupt();
    }
    for (const line of initialMovementLines(item, daily)) {
      const key = initialMovementKey(line);
      if (expected.has(key)) return corrupt();
      expected.set(key, line);
    }
    result.push(...daily.map((entry) => ({
      ...entry,
      stock_item_id: item.stock_item_id,
      wip_item_id: item.wip_item_id,
    })));
  }

  const actual = await db.query(
    `SELECT d.id::text AS document_id, d.document_no, d.document_type, d.status,
            to_char(d.document_date, 'YYYY-MM-DD') AS document_date,
            l.item_id::text AS stock_item_id, l.line_no, l.owner_kind, l.unit,
            l.reason_code, l.quantity::text AS quantity,
            l.counted_qty::text AS counted_qty,
            to_char(l.occurred_on, 'YYYY-MM-DD') AS occurred_on,
            l.from_location_id::text AS from_location_id,
            l.to_location_id::text AS to_location_id,
            l.count_location_id::text AS count_location_id,
            l.source_data ->> 'source_kind' AS source_kind,
            l.source_data ->> 'wip_item_id' AS stored_wip_id,
            l.source_data ->> 'movement_field' AS stored_movement_field
     FROM foliar_fertilizer.m_stock_documents d
     LEFT JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.source_group_code = $1 AND d.status <> 'CANCELLED'
     ORDER BY d.id, l.line_no`,
    [WIP_REGISTRY_INITIAL_MOVEMENT_GROUP],
  );
  const seenKeys = new Set<string>();
  const seenDocuments = new Set<string>();
  for (const row of actual) {
    const key = row.document_no;
    const line = typeof key === "string" ? expected.get(key) : undefined;
    if (typeof key !== "string" || !line || seenKeys.has(key) ||
        !validDbId(row.document_id) || seenDocuments.has(row.document_id) ||
        row.status !== "CONFIRMED" || row.document_type !== WIP_REGISTRY_MOVEMENT_TYPES[line.field] ||
        row.document_date !== line.date || row.occurred_on !== line.date ||
        row.stock_item_id !== line.stock_item_id || row.line_no !== 1 ||
        row.owner_kind !== "COMPANY" || row.unit !== line.unit ||
        row.reason_code !== line.field || canonicalAmount(row.quantity) !== line.quantity ||
        row.counted_qty !== null || row.from_location_id !== null ||
        row.to_location_id !== null || row.count_location_id !== null ||
        row.source_kind !== "wip_stock_registry_initial" ||
        row.stored_wip_id !== line.wip_item_id || row.stored_movement_field !== line.field) {
      return corrupt();
    }
    seenKeys.add(key);
    seenDocuments.add(row.document_id);
  }
  if (seenKeys.size !== expected.size) return corrupt();
  return result.sort((left, right) => left.date.localeCompare(right.date) ||
    left.stock_item_id.localeCompare(right.stock_item_id));
}

async function insertInitialMovementLine(db: WriteQueries, line: InitialMovementLine): Promise<void> {
  // Each positive field gets a separate header so there is no need to assume
  // that the schema permits the same item more than once per document.
  // Transfer labels are preserved as categories, not invented warehouse IDs.
  const header = await db.query(
    `INSERT INTO foliar_fertilizer.m_stock_documents
       (document_type, document_no, document_date, source_group_code, status)
     VALUES ($1, $2, $3::date, $4, 'CONFIRMED')
     RETURNING id::text AS id`,
    [WIP_REGISTRY_MOVEMENT_TYPES[line.field], initialMovementKey(line), line.date,
      WIP_REGISTRY_INITIAL_MOVEMENT_GROUP],
  );
  const documentId = header[0]?.id;
  if (header.length !== 1 || !validDbId(documentId)) return corrupt();
  await db.query(
    `INSERT INTO foliar_fertilizer.r_stock_document_lines
       (document_id, line_no, item_id, owner_kind, occurred_on,
        quantity, unit, reason_code, source_data)
     VALUES ($1::bigint, 1, $2::bigint, 'COMPANY', $3::date,
             $4::numeric, $5, $6, $7::json)`,
    [documentId, line.stock_item_id, line.date, line.quantity, line.unit,
      line.field, JSON.stringify({
        source_kind: "wip_stock_registry_initial",
        wip_item_id: line.wip_item_id,
        movement_field: line.field,
      })],
  );
}

/**
 * The integration verifier must recompute the actual stock projection using
 * BOTH registry-origin and organic-origin movements, once each, in this same
 * transaction. The API must remain write-disabled until that implementation
 * is ready. Do not pass a no-op verifier or call this from an old endpoint.
 */
export type VerifyWipRegistryIntegratedStock = (
  db: WriteQueries,
  item: WipRegistryItem,
  initialMovements: readonly WipRegistryInitialMovement[],
) => Promise<void>;

/**
 * Atomic registry + initial daily posting. The authorized API caller owns
 * BEGIN/COMMIT/ROLLBACK; any error MUST escape its transaction callback.
 */
export async function createWipStockRegistryItemWithMovements(
  db: WriteQueries,
  rawInput: unknown,
  verifyIntegratedStock: VerifyWipRegistryIntegratedStock,
  now = new Date(),
): Promise<WipRegistryItem> {
  if (typeof verifyIntegratedStock !== "function") {
    return conflict("WIP_REGISTRY_NOT_READY");
  }
  const input = parseWipRegistryCreateWithMovementsInput(rawInput, now);
  // Shared insertion obtains the organic WIP advisory transaction lock and
  // validates existing identities; the lock stays held until caller COMMIT.
  const created = await insertWipStockRegistryItem(db, input, now, input.daily);
  for (const line of initialMovementLines(created, input.daily)) {
    await insertInitialMovementLine(db, line);
  }
  const registry = await readWipStockRegistry(db);
  const movements = await readWipRegistryInitialMovements(db, registry);
  const posted = movements.filter((entry) => entry.stock_item_id === created.stock_item_id);
  if (posted.length !== input.daily.length || posted.some((entry, index) => {
    const expected = input.daily[index];
    return entry.wip_item_id !== created.wip_item_id || entry.date !== expected.date ||
      (entry.remark ?? "") !== (expected.remark ?? "") ||
      WIP_REGISTRY_DAILY_FIELDS.some((field) => entry.values[field] !== expected.values[field]);
  })) return corrupt();
  await verifyIntegratedStock(db, created, movements);
  return created;
}
