import "server-only";

import {
  WIP_MASTER_ITEMS,
  WIP_LEGACY_MASTER_ITEMS,
  WIP_PREVIOUS_MASTER_ITEMS,
  WIP_ADDITIONAL_ISSUE_FIELDS,
  WIP_TRANSFER_FIELDS,
  blankWipAdditionalIssues,
  calculateWipClosingBalance,
  isValidWipDate,
  isValidWipQuantity,
  readWipDocumentMasterItems,
  readWipRegistryMasterItems,
  type WipRegisteredMasterItem,
  type WipAdditionalIssueValues,
  type WipItemId,
  type WipReceivingIssuingRow,
} from "../../features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import type { ReadOnlyQueries, WriteQueries } from "../database/database.ts";
import {
  getWipStockMappingCandidates,
  readWipStockMappingCandidates,
  type WipStockMappingCandidate,
} from "./wip-stock-mapping.ts";
import {
  readWipStockRegistry,
  readWipRegistryInitialMovements,
  WIP_REGISTRY_DAILY_FIELDS,
  WIP_REGISTRY_ORIGINAL_GROUP,
  type WipRegistryDailyField,
  type WipRegistryInitialMovement,
  type WipRegistryItem,
  type VerifyWipRegistryIntegratedStock,
} from "./wip-stock-registry.ts";

export type WipStockSnapshot = Readonly<{
  item_id: string;
  document_id: string;
  line_id: string;
  code_new: string;
  name: string;
  stock_unit: string;
  period_kind: "YEAR" | "MONTH";
  period_date: string;
  opening_balance: string | null;
  closing_balance: string | null;
}>;

export type WipStockReferenceStatus =
  | "REFERENCE_ONLY"
  | "NOT_FOUND"
  | "CONFLICT"
  | "UNCONFIRMED_CODE"
  | "NO_MONTHLY_SNAPSHOT";

/** Display-only balances. A report period is not a verified opening date. */
export type WipStockReferenceBalance = Readonly<{
  wip_item_id: WipItemId;
  wip_name: string;
  code_new: string | null;
  source_name: string | null;
  status: WipStockReferenceStatus;
  period_date: string | null;
  opening_balance: string | null;
  closing_balance: string | null;
}>;

export type WipStockSetup = Readonly<{
  status: "SETUP_REQUIRED";
  mapping_candidates: readonly WipStockMappingCandidate[];
  snapshots: readonly WipStockSnapshot[];
  reference_balances: readonly WipStockReferenceBalance[];
}>;

// Four-field compatibility totals are separate from detailed daily movements.
type WipStockMovementTotals = Readonly<
  Pick<
    WipReceivingIssuingRow,
    | "received"
    | "issued_for_production"
    | "issued_as_product"
    | "transferred_out"
  >
>;

type WipStockMovement = WipStockMovementTotals &
  Readonly<Partial<WipAdditionalIssueValues>>;

function readId(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) {
    throw new Error("WIP_STOCK_INVALID_SNAPSHOT");
  }
  return value;
}

function readAmount(value: unknown): string | null {
  // An empty Excel cell is unknown, not a counted zero.
  if (value === null) return null;
  if (typeof value !== "string") {
    throw new Error("WIP_STOCK_INVALID_SNAPSHOT_AMOUNT");
  }
  const text = value.trim();
  if (!text) return null;
  if (!/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text)) {
    throw new Error("WIP_STOCK_INVALID_SNAPSHOT_AMOUNT");
  }
  return text;
}

function readSnapshot(row: Record<string, unknown>): WipStockSnapshot {
  const { code_new, name, stock_unit, source_group_code, period_date } = row;
  if (
    typeof code_new !== "string" ||
    !code_new.trim() ||
    typeof name !== "string" ||
    !name.trim() ||
    typeof stock_unit !== "string" ||
    (source_group_code !== "stock_wip_ff_year" &&
      source_group_code !== "stock_wip_ff_month") ||
    typeof period_date !== "string" ||
    !/^\d{4}-(?:0[1-9]|1[0-2])-01$/.test(period_date)
  ) {
    throw new Error("WIP_STOCK_INVALID_SNAPSHOT");
  }

  return {
    item_id: readId(row.item_id),
    document_id: readId(row.document_id),
    line_id: readId(row.line_id),
    code_new,
    name,
    stock_unit,
    period_kind: source_group_code === "stock_wip_ff_year" ? "YEAR" : "MONTH",
    period_date,
    opening_balance: readAmount(row.opening_balance),
    closing_balance: readAmount(row.closing_balance),
  };
}

/**
 * Read historical evidence only. Do not sum the independent Excel periods.
 * period_date is the report period's start, not the physical count date.
 */
export async function readWipStockSnapshots(
  db: ReadOnlyQueries,
): Promise<WipStockSnapshot[]> {
  const rows = await db.query(
    `SELECT
       i.id::text AS item_id,
       d.id::text AS document_id,
       l.id::text AS line_id,
       i.item_code AS code_new,
       l.source_data ->> 'item_name' AS name,
       i.stock_unit,
       d.source_group_code,
       to_char(d.document_date, 'YYYY-MM-DD') AS period_date,
       l.source_data -> 'summary' -> 'opening_balance' AS opening_balance,
       l.source_data -> 'summary' -> 'closing_balance' AS closing_balance
     FROM foliar_fertilizer.m_stock_items AS i
     JOIN foliar_fertilizer.r_stock_document_lines AS l
       ON l.item_id = i.id
     JOIN foliar_fertilizer.m_stock_documents AS d
       ON d.id = l.document_id
     WHERE i.item_type = 'WIP'
       AND i.is_active = true
       AND l.owner_kind = 'COMPANY'
       AND d.document_type = 'SNAPSHOT'
       AND d.status = 'CONFIRMED'
       AND d.source_group_code IN ('stock_wip_ff_year', 'stock_wip_ff_month')
     ORDER BY i.item_code, d.document_date DESC, d.id, l.id`,
  );

  return rows.map(readSnapshot);
}

/**
 * Expose the newest available monthly snapshot for the existing code hints.
 * Preserve all form rows, even when no matching stock record exists.
 * This is display-only: never use a snapshot ID as the live stock identity,
 * sum periods, substitute zero for missing data, or post stock movements.
 */
export function getWipStockReferenceBalances(
  mappingCandidates: readonly WipStockMappingCandidate[],
  snapshots: readonly WipStockSnapshot[],
): WipStockReferenceBalance[] {
  return mappingCandidates.map((mapping): WipStockReferenceBalance => {
    const empty = {
      wip_item_id: mapping.wip_item_id,
      wip_name: mapping.wip_name,
      code_new: mapping.suggested_code,
      source_name: null,
      period_date: null,
      opening_balance: null,
      closing_balance: null,
    };

    if (mapping.status === "NOT_FOUND" || mapping.status === "CONFLICT") {
      return { ...empty, status: mapping.status };
    }

    const reference = mapping.candidates[0];
    if (
      !mapping.suggested_code ||
      mapping.candidates.length !== 1 ||
      !reference ||
      reference.code_new.trim() !== mapping.suggested_code
    ) {
      return { ...empty, status: "UNCONFIRMED_CODE" };
    }

    const monthly = snapshots.filter(
      (snapshot) =>
        snapshot.period_kind === "MONTH" &&
        snapshot.code_new.trim() === mapping.suggested_code,
    );
    if (monthly.length === 0) {
      return { ...empty, status: "NO_MONTHLY_SNAPSHOT" };
    }

    // The ISO period strings were validated by readSnapshot. Do not select
    // a year/month in advance, and do not fall back to older nonblank values.
    const latestDate = monthly.reduce(
      (date, snapshot) =>
        snapshot.period_date > date ? snapshot.period_date : date,
      "",
    );
    const latestRows = monthly.filter(
      (snapshot) => snapshot.period_date === latestDate,
    );
    const latest = latestRows[0];
    if (
      latestRows.length !== 1 ||
      !latest ||
      latest.name !== reference.name ||
      latest.stock_unit !== reference.stock_unit ||
      !reference.snapshot_item_ids.includes(latest.item_id)
    ) {
      return { ...empty, status: "CONFLICT" };
    }

    return {
      ...empty,
      status: "REFERENCE_ONLY",
      source_name: latest.name,
      period_date: latest.period_date,
      opening_balance: latest.opening_balance,
      closing_balance: latest.closing_balance,
    };
  });
}

/**
 * The authorized caller must supply the same repeatable-read, read-only
 * transaction for both queries. No candidate is an approved live stock ID.
 */
export async function readWipStockSetup(
  db: ReadOnlyQueries,
): Promise<WipStockSetup> {
  const mappingCandidates = await readWipStockMappingCandidates(db);
  const snapshots = await readWipStockSnapshots(db);

  return {
    status: "SETUP_REQUIRED",
    mapping_candidates: mappingCandidates,
    snapshots,
    reference_balances: getWipStockReferenceBalances(
      mappingCandidates,
      snapshots,
    ),
  };
}

/**
 * Pure calculation using an explicitly verified opening quantity and daily
 * movements for ONE item in chronological order, after the opening cutoff.
 * No database writes or automatic opening/mapping selection happen here.
 */
export function calculateWipRunningBalance(
  itemId: WipItemId,
  openingBalance: string,
  movements: readonly WipStockMovement[],
): string {
  if (!openingBalance.trim()) {
    throw new Error("WIP_STOCK_OPENING_REQUIRED");
  }

  const initial = calculateWipClosingBalance({
    item_id: itemId,
    opening_balance: openingBalance,
    received: "",
    issued_for_production: "",
    issued_as_product: "",
    transferred_out: "",
    remark: "",
  });
  if (initial === null) {
    throw new Error("WIP_STOCK_INVALID_OPENING");
  }

  let balance = initial;
  for (const movement of movements) {
    const nextBalance = calculateWipClosingBalance({
      item_id: itemId,
      opening_balance: balance,
      ...readWipMovementAmounts(movement),
      remark: "",
    });
    if (nextBalance === null) {
      throw new Error("WIP_STOCK_INVALID_MOVEMENT");
    }
    if (nextBalance.startsWith("-")) {
      throw new Error("WIP_STOCK_NEGATIVE_BALANCE");
    }
    balance = nextBalance;
  }

  return balance;
}

/* ---------------- cumulative stock projection ---------------- */

// Legacy IDs stay valid; additional items use the stable ID from the registry.
type ActiveWipItemId = WipItemId;

const WIP_LEGACY_MOVEMENT_FIELDS = [
  "received",
  "issued_for_production",
  "issued_as_product",
  "transferred_out",
] as const;

const WIP_MOVEMENT_FIELDS = [
  ...WIP_LEGACY_MOVEMENT_FIELDS,
  ...WIP_ADDITIONAL_ISSUE_FIELDS,
] as const;

type WipLegacyMovementField = (typeof WIP_LEGACY_MOVEMENT_FIELDS)[number];

/** Missing new fields are valid only as historical empty amounts. */
function readWipMovementAmounts(
  movement: Readonly<Partial<Record<WipMovementField, unknown>>>,
): Record<WipMovementField, string> {
  const entries = WIP_MOVEMENT_FIELDS.map((field) => {
    const value = movement[field];
    if (
      value === undefined &&
      WIP_ADDITIONAL_ISSUE_FIELDS.some((additional) => additional === field)
    ) {
      return [field, ""] as const;
    }
    if (typeof value !== "string" || !isValidWipQuantity(value)) {
      throw new Error("WIP_STOCK_INVALID_MOVEMENT");
    }
    return [field, value] as const;
  });
  const amounts = Object.fromEntries(entries) as Record<
    WipMovementField,
    string
  >;
  if (
    /[1-9]/.test(amounts.transferred_out) &&
    WIP_TRANSFER_FIELDS.some((field) => /[1-9]/.test(amounts[field]))
  ) {
    throw new Error("WIP_STOCK_INVALID_MOVEMENT");
  }
  return amounts;
}

/**
 * A fixed opening at the START of opening_date, before that day's movements.
 * The caller must supply trusted, approved quantities, not a mutable latest
 * report or values from the browser. Missing items remain unknown.
 * No year or month is inferred from the Excel snapshot.
 */
export type WipStockProjectionInput = Readonly<{
  opening_date: string;
  through_date: string;
  openings: Readonly<Partial<Record<ActiveWipItemId, string>>>;
  /** All registered openings, including items activated after the report date. */
  registry?: readonly WipRegistryItem[];
  /** Verified initial daily postings; all dates, read in the same transaction. */
  registry_initial_movements?: readonly WipRegistryInitialMovement[];
}>;

/** An approved database opening, before movements on its document date. */
export type WipStockDatabaseOpening = Readonly<
  Pick<
    WipStockProjectionInput,
    "opening_date" | "openings" | "registry" | "registry_initial_movements"
  >
>;

/**
 * Read a single, explicitly selected opening group from the stock database.
 * The group must contain the approved aggregate opening of each WIP item,
 * all on the same date. Never choose a group or cutoff from the latest
 * mutable Excel report, or sum duplicate item codes across locations.
 *
 * Opening storage contract: quantity is positive; a confirmed zero is
 * represented by NULL quantity and counted_qty = 0. This respects the
 * stock schema's quantity > 0 constraint. Missing items remain unknown.
 * The caller must verify that its chosen opening group uses this contract.
 * No fallback, automatic creation, or database writes occur here.
 *
 * Call in the transaction that reads the daily movements. Write validation
 * must use the same WIP advisory lock as organic-document changes.
 */
async function readOriginalWipStockDatabaseOpening(
  db: ReadOnlyQueries,
  sourceGroupCode: string,
): Promise<WipStockDatabaseOpening | null> {
  if (!sourceGroupCode || sourceGroupCode !== sourceGroupCode.trim()) {
    throw new Error("WIP_STOCK_INVALID_OPENING_GROUP");
  }

  const rows = await db.query(
    `SELECT
       d.id::text AS document_id,
       l.id::text AS line_id,
       i.id::text AS item_id,
       to_char(d.document_date, 'YYYY-MM-DD') AS opening_date,
       to_char(l.occurred_on, 'YYYY-MM-DD') AS occurred_on,
       i.item_code AS code_new,
       i.item_type,
       i.is_active,
       i.stock_unit,
       l.owner_kind,
       l.unit,
       l.quantity::text AS quantity,
       l.counted_qty::text AS counted_qty
     FROM foliar_fertilizer.m_stock_documents AS d
     LEFT JOIN foliar_fertilizer.r_stock_document_lines AS l
       ON l.document_id = d.id
     LEFT JOIN foliar_fertilizer.m_stock_items AS i
       ON i.id = l.item_id
     WHERE d.document_type = 'OPENING'
       AND d.status = 'CONFIRMED'
       AND d.source_group_code = $1
     ORDER BY d.id, l.id`,
    [sourceGroupCode],
  );
  if (rows.length === 0) return null;

  const codes = new Map(
    getWipStockMappingCandidates([]).map(
      (mapping) =>
        [
          mapping.suggested_code,
          WIP_MASTER_ITEMS.find((item) => item.id === mapping.wip_item_id),
        ] as const,
    ),
  );
  const openings: Partial<Record<ActiveWipItemId, string>> = {};
  const seenLines = new Set<string>();
  let openingDate: string | null = null;

  for (const row of rows) {
    if (
      typeof row.document_id !== "string" ||
      !/^[1-9]\d{0,18}$/.test(row.document_id) ||
      typeof row.line_id !== "string" ||
      !/^[1-9]\d{0,18}$/.test(row.line_id) ||
      seenLines.has(row.line_id) ||
      typeof row.item_id !== "string" ||
      !/^[1-9]\d{0,18}$/.test(row.item_id) ||
      row.item_type !== "WIP" ||
      row.is_active !== true ||
      row.owner_kind !== "COMPANY" ||
      typeof row.opening_date !== "string" ||
      !isValidWipDate(row.opening_date) ||
      (row.occurred_on !== null && row.occurred_on !== row.opening_date) ||
      typeof row.code_new !== "string"
    ) {
      throw new Error("WIP_STOCK_INVALID_DATABASE_OPENING");
    }
    if (openingDate !== null && openingDate !== row.opening_date) {
      throw new Error("WIP_STOCK_CONFLICTING_OPENING_DATES");
    }
    openingDate = row.opening_date;
    seenLines.add(row.line_id);

    const item = codes.get(row.code_new);
    if (!item || Object.prototype.hasOwnProperty.call(openings, item.id)) {
      throw new Error("WIP_STOCK_CONFLICTING_OPENING_ITEM");
    }
    // At least one stored unit must match the confirmed form unit, and no
    // stored unit may conflict. Do not guess a conversion or infer from name.
    const units = [row.stock_unit, row.unit];
    if (
      units.some((unit) => unit !== null && typeof unit !== "string") ||
      !units.includes(item.unit) ||
      units.some((unit) => unit !== null && unit !== "" && unit !== item.unit)
    ) {
      throw new Error("WIP_STOCK_INVALID_OPENING_UNIT");
    }

    const quantity = row.quantity;
    const counted = row.counted_qty;
    let amount: string;
    if (
      quantity === null &&
      typeof counted === "string" &&
      /^0(?:\.0+)?$/.test(counted)
    ) {
      amount = "0";
    } else if (
      typeof quantity === "string" &&
      /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(quantity) &&
      /[1-9]/.test(quantity) &&
      counted === null
    ) {
      amount = calculateWipRunningBalance(item.id, quantity, []);
    } else {
      // A missing/ambiguous quantity is not an approved zero or opening.
      throw new Error("WIP_STOCK_INVALID_DATABASE_OPENING_AMOUNT");
    }
    openings[item.id] = amount;
  }

  if (openingDate === null) {
    throw new Error("WIP_STOCK_INVALID_DATABASE_OPENING");
  }
  const opening = { opening_date: openingDate, openings };
  validateProjectionInput({ ...opening, through_date: openingDate });
  return opening;
}

/**
 * Preserve the original approved cutover, then read the live registry in the
 * same transaction. Individual openings are not Excel snapshot balances.
 */
export async function readWipStockDatabaseOpening(
  db: ReadOnlyQueries,
  sourceGroupCode: string,
): Promise<WipStockDatabaseOpening | null> {
  const original = await readOriginalWipStockDatabaseOpening(
    db,
    sourceGroupCode,
  );
  if (sourceGroupCode !== WIP_REGISTRY_ORIGINAL_GROUP) return original;

  const registry = await readWipStockRegistry(db);
  // Check the opening audit against the independently posted stock lines.
  // Also fail closed on orphan initial movements when no opening exists.
  const registryInitialMovements = await readWipRegistryInitialMovements(
    db,
    registry,
  );
  if (!original) {
    if (registry.length !== 0) throw new Error("WIP_STOCK_OPENING_CONFLICT");
    return null;
  }
  const master = readProjectionRegistry(registry);
  const registryById = new Map(
    registry.map((item) => [item.wip_item_id, item]),
  );
  const masterById = new Map<string, WipRegisteredMasterItem>(
    master.map((item) => [item.id, item]),
  );
  const openings: Partial<Record<ActiveWipItemId, string>> = {};
  for (const item of master) {
    const amount = registryById.get(item.id)?.opening_balance;
    if (amount === undefined) throw new Error("WIP_STOCK_INVALID_REGISTRY");
    openings[item.id] = calculateWipRunningBalance(item.id, amount, []);
  }
  for (const [id, amount] of Object.entries(original.openings)) {
    const registered = masterById.get(id);
    if (
      !registered ||
      registered.opening_date !== original.opening_date ||
      openings[registered.id] !== amount
    ) {
      throw new Error("WIP_STOCK_REGISTRY_OPENING_MISMATCH");
    }
  }
  const opening: WipStockDatabaseOpening = {
    opening_date: original.opening_date,
    openings,
    registry,
    registry_initial_movements: registryInitialMovements,
  };
  validateProjectionInput({ ...opening, through_date: original.opening_date });
  return opening;
}

export type WipStockDailyMovement = Readonly<{
  document_id: string;
  document_date: string;
  /** Immutable server-assigned creation time; required for same-day ordering. */
  created_at?: string;
  /** Frozen identity metadata for registry-based documents. */
  master_items?: readonly WipRegisteredMasterItem[];
  rows: readonly (WipStockMovement & { readonly item_id: WipItemId })[];
}>;

export type WipStockProjectedBalance = Readonly<{
  wip_item_id: ActiveWipItemId;
  wip_name: string;
  unit: (typeof WIP_MASTER_ITEMS)[number]["unit"];
  /** Database identities for the report APIs; absent in legacy pure projections. */
  code_new?: string;
  stock_item_id?: string;
  opening_date?: string;
  status: "CALCULATED" | "OPENING_REQUIRED";
  opening_balance: string | null;
  closing_balance: string | null;
  /** Combined compatibility totals; never add detailed totals to these again. */
  movements: WipStockMovementTotals;
  /** Original eight categories from registry-origin postings only. */
  registry_movements?: Readonly<Record<WipRegistryDailyField, string>>;
  /** Organic-only compatibility totals for the existing report consumers. */
  organic_movements?: WipStockMovementTotals;
  /** Actual organic-only categories, with unknown historical transfers separate. */
  organic_detailed_movements?: Readonly<Record<WipMovementField, string>>;
}>;

export type WipStockProjection = Readonly<{
  opening_date: string;
  through_date: string;
  document_count: number;
  balances: readonly WipStockProjectedBalance[];
}>;

function readProjectionRegistry(
  registry: readonly WipRegistryItem[],
): WipRegisteredMasterItem[] {
  try {
    return readWipRegistryMasterItems(registry, "9999-12-31");
  } catch {
    throw new Error("WIP_STOCK_INVALID_REGISTRY");
  }
}

function validateProjectionInput(input: WipStockProjectionInput): void {
  if (
    !isValidWipDate(input.opening_date) ||
    !isValidWipDate(input.through_date) ||
    input.through_date < input.opening_date
  ) {
    throw new Error("WIP_STOCK_INVALID_PROJECTION_PERIOD");
  }
  const registered =
    input.registry === undefined
      ? undefined
      : readProjectionRegistry(input.registry);
  const activeIds = new Set<string>(
    (registered ?? WIP_MASTER_ITEMS).map((item) => item.id),
  );
  for (const [id, quantity] of Object.entries(input.openings)) {
    if (
      !activeIds.has(id) ||
      typeof quantity !== "string" ||
      !quantity.trim() ||
      !isValidWipQuantity(quantity)
    ) {
      throw new Error("WIP_STOCK_INVALID_OPENING");
    }
  }
  if (registered !== undefined) {
    const byId = new Map(
      input.registry?.map((item) => [item.wip_item_id, item]),
    );
    if (
      !registered.length ||
      registered.length !== Object.keys(input.openings).length ||
      !registered.some((item) => item.opening_date === input.opening_date) ||
      registered.some((item) => {
        const opening = byId.get(item.id)?.opening_balance;
        return (
          item.opening_date < input.opening_date ||
          typeof opening !== "string" ||
          !opening.trim() ||
          !isValidWipQuantity(opening) ||
          input.openings[item.id] !==
            calculateWipRunningBalance(item.id, opening, [])
        );
      })
    ) {
      throw new Error("WIP_STOCK_REGISTRY_OPENING_MISMATCH");
    }
  }
  validateRegistryInitialMovements(input);
}

/** The database reader verifies the source; pure calculations also check identity and shape. */
function validateRegistryInitialMovements(
  input: WipStockProjectionInput,
): void {
  if (input.registry_initial_movements === undefined) return;
  if (input.registry === undefined) {
    if (input.registry_initial_movements.length !== 0) {
      throw new Error("WIP_STOCK_INVALID_INITIAL_MOVEMENT");
    }
    return;
  }
  const byId = new Map(input.registry.map((item) => [item.wip_item_id, item]));
  const dates = new Set<string>();
  for (const entry of input.registry_initial_movements) {
    const item = byId.get(entry.wip_item_id);
    const key = `${entry.stock_item_id}:${entry.date}`;
    if (
      !item ||
      item.stock_item_id !== entry.stock_item_id ||
      !isValidWipDate(entry.date) ||
      entry.date < item.opening_date ||
      dates.has(key) ||
      !isRecord(entry.values) ||
      Object.keys(entry.values).length !== WIP_REGISTRY_DAILY_FIELDS.length ||
      WIP_REGISTRY_DAILY_FIELDS.some((field) => {
        const amount = entry.values[field];
        return (
          typeof amount !== "string" ||
          (amount !== "" && !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(amount))
        );
      }) ||
      WIP_REGISTRY_DAILY_FIELDS.every((field) => entry.values[field] === "")
    ) {
      throw new Error("WIP_STOCK_INVALID_INITIAL_MOVEMENT");
    }
    dates.add(key);
  }
}

/** Use the verified initial ledger, never trust a caller-supplied cached amount. */
async function withVerifiedRegistryMovements(
  db: ReadOnlyQueries,
  input: WipStockProjectionInput,
): Promise<WipStockProjectionInput> {
  if (input.registry === undefined) return input;
  return {
    ...input,
    registry_initial_movements: await readWipRegistryInitialMovements(
      db,
      input.registry,
    ),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function movementMasterItems(rowCount: number) {
  if (rowCount === WIP_LEGACY_MASTER_ITEMS.length)
    return WIP_LEGACY_MASTER_ITEMS;
  if (rowCount === WIP_PREVIOUS_MASTER_ITEMS.length)
    return WIP_PREVIOUS_MASTER_ITEMS;
  if (rowCount === WIP_MASTER_ITEMS.length) return WIP_MASTER_ITEMS;
  throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
}

function readStoredWipMasterItems(
  value: unknown,
  date: string,
): WipRegisteredMasterItem[] {
  try {
    const items = readWipDocumentMasterItems(value);
    if (!items.length || items.some((item) => item.opening_date > date)) {
      throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
    }
    return items;
  } catch {
    throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
  }
}

/** Validate the stored item order and movement fields, never trust opening_balance. */
function readWipDailyMovement(
  row: Record<string, unknown>,
): WipStockDailyMovement {
  const payload = row.payload;
  if (
    !isRecord(payload) ||
    typeof row.document_id !== "string" ||
    !row.document_id ||
    typeof row.document_date !== "string" ||
    !isValidWipDate(row.document_date) ||
    payload.id !== row.document_id ||
    payload.document_date !== row.document_date ||
    !Array.isArray(payload.rows)
  ) {
    throw new Error("WIP_STOCK_INVALID_DOCUMENT");
  }

  const payloadRows: unknown[] = payload.rows;
  const registered =
    payload.master_items === undefined
      ? undefined
      : readStoredWipMasterItems(payload.master_items, row.document_date);
  const master = registered ?? movementMasterItems(payloadRows.length);
  if (master.length !== payloadRows.length) {
    throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
  }

  const rows = master.map((item, index) => {
    const value = payloadRows[index];
    if (!isRecord(value) || value.item_id !== item.id) {
      throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
    }
    return {
      item_id: item.id,
      ...readWipMovementAmounts(value),
    };
  });
  return {
    document_id: row.document_id,
    document_date: row.document_date,
    ...(typeof payload.created_at === "string"
      ? { created_at: payload.created_at }
      : {}),
    ...(registered === undefined ? {} : { master_items: registered }),
    rows,
  };
}

/** Shared SQL for the standalone and request-scoped report readers. */
async function readWipStockDailyMovementRows(
  db: ReadOnlyQueries,
  input: WipStockProjectionInput,
) {
  return db.query(
    `SELECT id::text AS document_id,
            to_char(document_date, 'YYYY-MM-DD') AS document_date,
            payload
     FROM foliar_fertilizer.organic_documents
     WHERE kind = 'wip_receiving_issuing'
       AND deleted_at IS NULL
       AND document_date >= $1::date
       AND document_date <= $2::date
     ORDER BY document_date, id`,
    [input.opening_date, input.through_date],
  );
}

/**
 * Current, non-deleted versions only. One row per daily document, across years.
 * SQL dates and the JSON payload must agree. Call within the same transaction
 * that reads the approved opening; write-side callers must also hold the
 * organic-document lock when validating a proposed change.
 */
export async function readWipStockDailyMovements(
  db: ReadOnlyQueries,
  input: WipStockProjectionInput,
): Promise<WipStockDailyMovement[]> {
  validateProjectionInput(input);
  const rows = await readWipStockDailyMovementRows(db, input);
  return rows.map(readWipDailyMovement);
}

function addWipAmount(
  itemId: ActiveWipItemId,
  total: string,
  amount: string,
): string {
  // Reuse the domain's exact decimal arithmetic, including grouped input.
  return calculateWipRunningBalance(itemId, total, [
    {
      received: amount,
      issued_for_production: "",
      issued_as_product: "",
      transferred_out: "",
    },
  ]);
}

type DatedWipMovement = Readonly<{
  date: string;
  source: "REGISTRY" | "ORGANIC";
  movement: WipStockMovement;
}>;

function emptyRegistryTotals(): Record<WipRegistryDailyField, string> {
  return {
    received: "0",
    used_for_production: "0",
    used_for_packaging: "0",
    other_issues: "0",
    transfer_kan_1: "0",
    transfer_kan_3: "0",
    transfer_ico: "0",
    transfer_bio: "0",
  };
}

function emptyMovementTotals(): Record<WipLegacyMovementField, string> {
  return {
    received: "0",
    issued_for_production: "0",
    issued_as_product: "0",
    transferred_out: "0",
  };
}

function emptyDetailedMovementTotals(): Record<WipMovementField, string> {
  return {
    ...emptyMovementTotals(),
    transfer_kan_1: "0",
    transfer_kan_3: "0",
    transfer_ico: "0",
    transfer_bio: "0",
    other_issues: "0",
  };
}

/** Compatibility aggregate only. Preserve detailed categories separately. */
function aggregateOrganicMovement(
  itemId: WipItemId,
  values: Readonly<Record<WipMovementField, string>>,
): WipStockMovementTotals {
  const sum = (fields: readonly WipMovementField[]) =>
    fields.reduce(
      (total, field) => addWipAmount(itemId, total, values[field]),
      "0",
    );
  return {
    received: values.received,
    issued_for_production: values.issued_for_production,
    issued_as_product: sum(["issued_as_product", "other_issues"]),
    transferred_out: sum(["transferred_out", ...WIP_TRANSFER_FIELDS]),
  };
}

/** Aggregate for the existing four-field contract, without losing the original eight fields. */
function aggregateRegistryMovement(
  itemId: WipItemId,
  values: Readonly<Record<WipRegistryDailyField, string>>,
): WipStockMovementTotals {
  const sum = (fields: readonly WipRegistryDailyField[]) =>
    fields.reduce(
      (total, field) => addWipAmount(itemId, total, values[field]),
      "0",
    );
  return {
    received: values.received,
    issued_for_production: values.used_for_production,
    // Compatibility aggregate only: packaging and other issues remain separately
    // available in registry_movements; this is not a change of business meaning.
    issued_as_product: sum(["used_for_packaging", "other_issues"]),
    transferred_out: sum([
      "transfer_kan_1",
      "transfer_kan_3",
      "transfer_ico",
      "transfer_bio",
    ]),
  };
}

function wipDocumentCreationTime(value: string | undefined): number {
  if (value === undefined) return Number.NaN;
  const time = Date.parse(value);
  return Number.isFinite(time) && new Date(time).toISOString() === value
    ? time
    : Number.NaN;
}

/**
 * The immutable saved creation time determines the order within a date.
 * UUIDs and updated_at are not posting sequences. Old one-document days do
 * not require new metadata. Ambiguous same-day times fail closed instead of
 * guessing an order. Writers must allocate distinct, increasing times under
 * the WIP lock before multiple-document saving is enabled.
 */
function orderWipDailyMovements<T extends WipStockDailyMovement>(
  documents: readonly T[],
): T[] {
  const ordered = [...documents].sort(
    (left, right) =>
      left.document_date.localeCompare(right.document_date) ||
      wipDocumentCreationTime(left.created_at) -
        wipDocumentCreationTime(right.created_at),
  );
  for (let index = 1; index < ordered.length; index += 1) {
    const previous = ordered[index - 1];
    const current = ordered[index];
    if (
      !previous ||
      !current ||
      previous.document_date !== current.document_date
    )
      continue;
    const previousTime = wipDocumentCreationTime(previous.created_at);
    const currentTime = wipDocumentCreationTime(current.created_at);
    if (
      !Number.isFinite(previousTime) ||
      !Number.isFinite(currentTime) ||
      previousTime >= currentTime
    ) {
      throw new Error("WIP_STOCK_INVALID_DOCUMENT_SEQUENCE");
    }
  }
  return ordered;
}

/** Pure projection; do not add the opening balance stored in each document. */
export function calculateWipStockProjection(
  input: WipStockProjectionInput,
  documents: readonly WipStockDailyMovement[],
): WipStockProjection {
  validateProjectionInput(input);
  const registered =
    input.registry === undefined
      ? undefined
      : readProjectionRegistry(input.registry);
  const registeredById = new Map<string, WipRegisteredMasterItem>(
    registered?.map((item) => [item.id, item]),
  );
  const legacyIds = new Set<WipItemId>(WIP_MASTER_ITEMS.map((item) => item.id));
  const documentIds = new Set<string>();
  const ordered = orderWipDailyMovements(documents);
  const movements = new Map<WipItemId, DatedWipMovement[]>();
  const registryTotals = new Map<
    WipItemId,
    Record<WipRegistryDailyField, string>
  >();
  // Registry-origin postings are already confirmed, not synthetic organic
  // documents. Keep them outside document IDs, dates and cancellation logic.
  for (const entry of input.registry_initial_movements ?? []) {
    if (entry.date > input.through_date) continue;
    const item = registeredById.get(entry.wip_item_id);
    if (!item) throw new Error("WIP_STOCK_INVALID_INITIAL_MOVEMENT");
    const totals = registryTotals.get(item.id) ?? emptyRegistryTotals();
    for (const field of WIP_REGISTRY_DAILY_FIELDS) {
      totals[field] = addWipAmount(item.id, totals[field], entry.values[field]);
    }
    registryTotals.set(item.id, totals);
    const history = movements.get(item.id) ?? [];
    history.push({
      date: entry.date,
      source: "REGISTRY",
      movement: aggregateRegistryMovement(item.id, entry.values),
    });
    movements.set(item.id, history);
  }

  for (const document of ordered) {
    if (
      !isValidWipDate(document.document_date) ||
      document.document_date < input.opening_date ||
      document.document_date > input.through_date ||
      !document.document_id ||
      documentIds.has(document.document_id)
    ) {
      throw new Error("WIP_STOCK_INVALID_DOCUMENT_SEQUENCE");
    }
    documentIds.add(document.document_id);
    const frozen =
      document.master_items === undefined
        ? undefined
        : readStoredWipMasterItems(
            document.master_items,
            document.document_date,
          );
    const master = frozen ?? movementMasterItems(document.rows.length);
    if (master.length !== document.rows.length) {
      throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
    }
    if (frozen) {
      // Historical names may be frozen in the document. Never allow an ID,
      // code, unit, activation date or ledger slot to be reassigned.
      for (const item of frozen) {
        const trusted = registeredById.get(item.id);
        if (
          !trusted ||
          trusted.stock_item_id !== item.stock_item_id ||
          trusted.code_new !== item.code_new ||
          trusted.unit !== item.unit ||
          trusted.opening_date !== item.opening_date ||
          trusted.ledger_line_no !== item.ledger_line_no
        ) {
          throw new Error("WIP_STOCK_DOCUMENT_REGISTRY_MISMATCH");
        }
      }
    }
    for (const [index, row] of document.rows.entries()) {
      if (row.item_id !== master[index]?.id) {
        throw new Error("WIP_STOCK_INVALID_DOCUMENT_LAYOUT");
      }
      const amounts = readWipMovementAmounts(row);
      const nonzero = WIP_MOVEMENT_FIELDS.some((field) =>
        /[1-9]/.test(amounts[field]),
      );
      const live = registeredById.get(row.item_id);
      if (live && live.opening_date > document.document_date) {
        if (nonzero) throw new Error("WIP_STOCK_MOVEMENT_BEFORE_ITEM_OPENING");
        continue;
      }
      if (!live && !legacyIds.has(row.item_id)) {
        // A historical identity must never be reassigned to a new product.
        if (nonzero) throw new Error("WIP_STOCK_UNMAPPED_MOVEMENT");
        continue;
      }
      const history = movements.get(row.item_id) ?? [];
      history.push({
        date: document.document_date,
        source: "ORGANIC",
        movement: amounts,
      });
      movements.set(row.item_id, history);
    }
  }

  // Preserve the old unconfirmed placeholders until their registration.
  // Registered items appear only from their own opening date, never earlier.
  const items =
    registered === undefined
      ? WIP_MASTER_ITEMS.map((item, index) => ({
          id: item.id,
          name: item.name,
          unit: item.unit,
          lineNo: index + 1,
          registered: undefined,
        }))
      : [
          ...WIP_MASTER_ITEMS.flatMap((item, index) =>
            registeredById.has(item.id)
              ? []
              : [
                  {
                    id: item.id,
                    name: item.name,
                    unit: item.unit,
                    lineNo: index + 1,
                    registered: undefined,
                  },
                ],
          ),
          ...registered
            .filter((item) => item.opening_date <= input.through_date)
            .map((item) => ({
              id: item.id,
              name: item.name,
              unit: item.unit,
              lineNo: item.ledger_line_no,
              registered: item,
            })),
        ].sort((left, right) => left.lineNo - right.lineNo);
  const balances = items.map((item): WipStockProjectedBalance => {
    // Registry postings precede organic documents on a date. Stable sorting
    // preserves the validated creation order within the organic source.
    const history = (movements.get(item.id) ?? []).sort(
      (left, right) =>
        left.date.localeCompare(right.date) ||
        (left.source === right.source
          ? 0
          : left.source === "REGISTRY"
            ? -1
            : 1),
    );
    const totals = emptyMovementTotals();
    const organicTotals = emptyMovementTotals();
    const organicDetailedTotals = emptyDetailedMovementTotals();
    for (const { source, movement } of history) {
      const amounts = readWipMovementAmounts(movement);
      const aggregate =
        source === "ORGANIC"
          ? aggregateOrganicMovement(item.id, amounts)
          : amounts;
      for (const field of WIP_LEGACY_MOVEMENT_FIELDS) {
        totals[field] = addWipAmount(item.id, totals[field], aggregate[field]);
        if (source === "ORGANIC") {
          organicTotals[field] = addWipAmount(
            item.id,
            organicTotals[field],
            aggregate[field],
          );
        }
      }
      if (source === "ORGANIC") {
        for (const field of WIP_MOVEMENT_FIELDS) {
          organicDetailedTotals[field] = addWipAmount(
            item.id,
            organicDetailedTotals[field],
            amounts[field],
          );
        }
      }
    }
    const opening = input.openings[item.id];
    return {
      wip_item_id: item.id,
      wip_name: item.name,
      unit: item.unit,
      ...(registered === undefined
        ? {}
        : {
            code_new: item.registered?.code_new ?? wipStockCode(item.id),
            ...(item.registered === undefined
              ? {}
              : {
                  stock_item_id: item.registered.stock_item_id,
                  opening_date: item.registered.opening_date,
                }),
          }),
      status: opening === undefined ? "OPENING_REQUIRED" : "CALCULATED",
      opening_balance:
        opening === undefined
          ? null
          : calculateWipRunningBalance(item.id, opening, []),
      closing_balance:
        opening === undefined
          ? null
          : calculateWipRunningBalance(
              item.id,
              opening,
              history.map((entry) => entry.movement),
            ),
      movements: totals,
      ...(registered === undefined
        ? {}
        : {
            registry_movements:
              registryTotals.get(item.id) ?? emptyRegistryTotals(),
            organic_movements: organicTotals,
            organic_detailed_movements: organicDetailedTotals,
          }),
    };
  });
  return {
    opening_date: input.opening_date,
    through_date: input.through_date,
    document_count: ordered.length,
    balances,
  };
}

/** Read-only central projection. Existing reference endpoints stay unchanged. */
export async function readWipStockProjection(
  db: ReadOnlyQueries,
  input: WipStockProjectionInput,
): Promise<WipStockProjection> {
  const verifiedInput = await withVerifiedRegistryMovements(db, input);
  const documents = await readWipStockDailyMovements(db, verifiedInput);
  return calculateWipStockProjection(verifiedInput, documents);
}

export type WipDocumentOpeningMap = ReadonlyMap<
  string,
  ReadonlyMap<ActiveWipItemId, string>
>;

/**
 * คำนวณยอดยกมาที่ถูกต้องของทุกเอกสารในสายเวลาในรอบเดียว (Single-pass)
 * ใช้สำหรับอัปเดต opening_balance ของเอกสารที่ได้รับผลกระทบเมื่อมีการสร้าง/แก้ไข/ลบย้อนหลัง
 * ลำดับเหตุการณ์ตรงกับ calculateWipStockProjection: REGISTRY ในวันนั้น -> ORGANIC ตาม created_at
 */
export function calculateWipDocumentOpeningBalances(
  input: WipStockProjectionInput,
  documents: readonly WipStockDailyMovement[],
): WipDocumentOpeningMap {
  // ตรวจสอบความถูกต้องของสายเวลาและยอดติดลบทั้งสายก่อนเสมอ
  calculateWipStockProjection(input, documents);

  const registered =
    input.registry === undefined
      ? undefined
      : readProjectionRegistry(input.registry);
  const registeredById = new Map<string, WipRegisteredMasterItem>(
    registered?.map((item) => [item.id, item]),
  );

  // ยอดคงเหลือปัจจุบันของแต่ละสินค้า เริ่มจาก opening ที่ยืนยันแล้ว
  const running = new Map<ActiveWipItemId, string>();
  for (const [id, amount] of Object.entries(input.openings)) {
    if (amount !== undefined) {
      running.set(
        id as ActiveWipItemId,
        calculateWipRunningBalance(id as ActiveWipItemId, amount, []),
      );
    }
  }

  // จัดกลุ่ม Registry initial movements ตามวันที่
  const registryByDate = new Map<string, WipRegistryInitialMovement[]>();
  for (const entry of input.registry_initial_movements ?? []) {
    if (entry.date > input.through_date) continue;
    const list = registryByDate.get(entry.date) ?? [];
    list.push(entry);
    registryByDate.set(entry.date, list);
  }
  const registryDates = [...registryByDate.keys()].sort();
  let registryDateIndex = 0;

  const applyRegistryThrough = (date: string) => {
    while (
      registryDateIndex < registryDates.length &&
      registryDates[registryDateIndex]! <= date
    ) {
      const currentDate = registryDates[registryDateIndex]!;
      for (const entry of registryByDate.get(currentDate) ?? []) {
        const item = registeredById.get(entry.wip_item_id);
        if (!item) continue;
        const currentBalance = running.get(item.id);
        if (currentBalance === undefined) continue;
        const movement = aggregateRegistryMovement(item.id, entry.values);
        running.set(
          item.id,
          calculateWipRunningBalance(item.id, currentBalance, [movement]),
        );
      }
      registryDateIndex += 1;
    }
  };

  const ordered = orderWipDailyMovements(documents);
  const openingsByDocumentId = new Map<
    string,
    ReadonlyMap<ActiveWipItemId, string>
  >();

  for (const document of ordered) {
    // รวมยอด REGISTRY ของวันก่อนหน้าและวันเดียวกันก่อนบันทึกยอดยกมาของเอกสารนี้
    applyRegistryThrough(document.document_date);

    const docOpenings = new Map<ActiveWipItemId, string>();
    for (const row of document.rows) {
      const live = registeredById.get(row.item_id);
      if (live && live.opening_date > document.document_date) continue;

      const currentBalance = running.get(row.item_id);
      if (currentBalance === undefined) continue;

      // บันทึกยอดยกมา ณ ก่อนเอกสารนี้
      docOpenings.set(row.item_id, currentBalance);

      // อัปเดตยอดคงเหลือหลังหัก/บวกรายการของเอกสารนี้
      const amounts = readWipMovementAmounts(row);
      running.set(
        row.item_id,
        calculateWipRunningBalance(row.item_id, currentBalance, [amounts]),
      );
    }

    openingsByDocumentId.set(document.document_id, docOpenings);
  }

  return openingsByDocumentId;
}

/**
 * อ่านเอกสารทั้งหมดภายใต้ Transaction เดียวกัน แล้วคืนค่ายอดยกมาที่ถูกต้องของทุกเอกสาร
 * เรียกใช้ใน organic-documents.ts ภายใต้ WIP advisory lock ก่อน COMMIT
 */
export async function readWipDocumentOpeningBalances(
  db: ReadOnlyQueries,
  opening: WipStockDatabaseOpening,
): Promise<WipDocumentOpeningMap> {
  const input = await withVerifiedRegistryMovements(db, {
    ...opening,
    through_date: "9999-12-31",
  });
  const documents = await readWipStockDailyMovements(db, input);
  return calculateWipDocumentOpeningBalances(input, documents);
}
/* ---------------- automatic WIP stock posting ---------------- */

export const WIP_STOCK_LEDGER_GROUP_CODE = "stock_wip_ff_receiving_issuing";
const WIP_STOCK_OPENING_GROUP_CODE = WIP_REGISTRY_ORIGINAL_GROUP;
// Approved one-time cutover: start of 2026-12-12, before daily movements.
const WIP_STOCK_APPROVED_OPENING_DATE = "2026-12-12";
// These are verification guards, not the values inserted into the database.
const WIP_STOCK_REVIEWED_OPENINGS = new Map<string, string>([
  ["wip-12", "20340"],
  ["wip-03", "0"],
  ["wip-04", "868"],
  ["wip-05", "0"],
  ["wip-06", "2658"],
  ["wip-07", "1169"],
  ["wip-13", "1235"],
]);

type WipMovementField = (typeof WIP_MOVEMENT_FIELDS)[number];
const WIP_LEDGER_DOCUMENT_TYPES = {
  received: "RECEIPT",
  issued_for_production: "ISSUE",
  issued_as_product: "ISSUE",
  transferred_out: "TRANSFER",
  transfer_kan_1: "TRANSFER",
  transfer_kan_3: "TRANSFER",
  transfer_ico: "TRANSFER",
  transfer_bio: "TRANSFER",
  other_issues: "ISSUE",
} as const satisfies Record<WipMovementField, string>;

// Stable identities come from the approved OPENING lines, never a SNAPSHOT.
type WipLiveItem = Readonly<{
  wipId: ActiveWipItemId;
  stockId: string;
  unit: string;
  lineNo: number;
  openingDate: string;
}>;

type WipLedgerDocument = Readonly<{
  key: string;
  sourceId: string;
  date: string;
  field: WipMovementField;
  amounts: ReadonlyMap<ActiveWipItemId, string>;
}>;

type StoredWipLedgerDocument = WipLedgerDocument & {
  readonly stockDocumentId: string;
};

function readWipStockDbId(value: unknown): string {
  if (typeof value !== "string" || !/^[1-9]\d{0,18}$/.test(value)) {
    throw new Error("WIP_STOCK_INVALID_DATABASE_ID");
  }
  return value;
}

function wipStockCode(itemId: ActiveWipItemId): string {
  const code = getWipStockMappingCandidates([]).find(
    (mapping) => mapping.wip_item_id === itemId,
  )?.suggested_code;
  if (!code || code !== code.trim()) {
    throw new Error("WIP_STOCK_UNCONFIRMED_CODE");
  }
  return code;
}

async function lockWipStockWrite(db: WriteQueries): Promise<void> {
  // Same transaction lock as organic-documents.ts. The caller owns BEGIN/COMMIT.
  await db.query(
    "SELECT pg_catalog.pg_advisory_xact_lock(20261126, pg_catalog.hashtext($1))",
    ["wip_receiving_issuing"],
  );
}

function requireKnownWipMovements(projection: WipStockProjection): void {
  for (const balance of projection.balances) {
    if (
      balance.status === "OPENING_REQUIRED" &&
      Object.values(balance.movements).some((amount) => amount !== "0")
    ) {
      throw new Error("WIP_STOCK_OPENING_REQUIRED");
    }
  }
}

/** Read and validate the approved source without changing the database. */
async function readApprovedWipOpeningSeed(
  db: ReadOnlyQueries,
  lockSource: boolean,
) {
  // A previous incomplete/cancelled setup or orphan ledger needs investigation,
  // not another automatic opening.
  const conflicts = await db.query(
    `SELECT id::text AS id
     FROM foliar_fertilizer.m_stock_documents
     WHERE (document_type = 'OPENING' AND source_group_code = $1)
        OR source_group_code = $2
     LIMIT 1`,
    [WIP_STOCK_OPENING_GROUP_CODE, WIP_STOCK_LEDGER_GROUP_CODE],
  );
  if (conflicts.length) throw new Error("WIP_STOCK_OPENING_CONFLICT");

  const source = await db.query(
    `SELECT id::text AS document_id,
            to_char(document_date, 'YYYY-MM-DD') AS document_date,
            payload
     FROM foliar_fertilizer.organic_documents
     WHERE kind = 'wip_receiving_issuing'
       AND deleted_at IS NULL AND document_date = $1::date
     ${lockSource ? "FOR UPDATE" : ""}`,
    [WIP_STOCK_APPROVED_OPENING_DATE],
  );
  if (source.length !== 1 || !source[0]) {
    throw new Error("WIP_STOCK_APPROVED_SOURCE_REQUIRED");
  }
  const sourceDocument = readWipDailyMovement(source[0]);
  const payload = source[0].payload;
  if (
    !isRecord(payload) ||
    !Array.isArray(payload.rows) ||
    payload.rows.length !== WIP_MASTER_ITEMS.length ||
    WIP_MASTER_ITEMS.length !== 8
  ) {
    throw new Error("WIP_STOCK_INVALID_APPROVED_LAYOUT");
  }
  const payloadRows: unknown[] = payload.rows;
  const openings: Partial<Record<ActiveWipItemId, string>> = {};
  const seeds = WIP_MASTER_ITEMS.flatMap((item, index) => {
    const row = payloadRows[index];
    if (
      !isRecord(row) ||
      row.item_id !== item.id ||
      typeof row.opening_balance !== "string" ||
      !isValidWipQuantity(row.opening_balance)
    ) {
      throw new Error("WIP_STOCK_INVALID_APPROVED_OPENING");
    }
    const amount = row.opening_balance.trim()
      ? calculateWipRunningBalance(item.id, row.opening_balance, [])
      : null;
    const reviewed = WIP_STOCK_REVIEWED_OPENINGS.get(item.id);
    if (reviewed !== undefined && amount !== reviewed) {
      throw new Error("WIP_STOCK_APPROVED_OPENING_CHANGED");
    }
    if (reviewed === undefined && item.id !== "wip-14") {
      throw new Error("WIP_STOCK_UNEXPECTED_APPROVED_ITEM");
    }
    // A blank opening is unknown, not zero. The projection below rejects
    // any nonzero movement for an item without a known opening.
    if (amount === null) return [];
    if (
      typeof item.name !== "string" ||
      !item.name.trim() ||
      !item.unit.trim()
    ) {
      throw new Error("WIP_STOCK_INVALID_MASTER_ITEM");
    }
    openings[item.id] = amount;
    return [{ item, code: wipStockCode(item.id), amount, lineNo: index + 1 }];
  });
  if (
    seeds.length < WIP_STOCK_REVIEWED_OPENINGS.size ||
    new Set(seeds.map((seed) => seed.code)).size !== seeds.length
  ) {
    throw new Error("WIP_STOCK_INVALID_APPROVED_OPENING");
  }
  const opening: WipStockDatabaseOpening = {
    opening_date: WIP_STOCK_APPROVED_OPENING_DATE,
    openings,
  };
  const input = { ...opening, through_date: "9999-12-31" };
  requireKnownWipMovements(await readWipStockProjection(db, input));

  return { opening, seeds, sourceDocument };
}

/**
 * Read-only preview for the form before the first successful WIP write.
 * This is not a posted ledger or a persisted OPENING. The write transaction
 * must revalidate the approved source. No database writes occur here.
 */
export async function readWipStockOpeningPreview(
  db: ReadOnlyQueries,
): Promise<WipStockDatabaseOpening> {
  const existing = await readWipStockDatabaseOpening(
    db,
    WIP_STOCK_OPENING_GROUP_CODE,
  );
  if (existing) {
    if (existing.opening_date !== WIP_STOCK_APPROVED_OPENING_DATE) {
      throw new Error("WIP_STOCK_UNEXPECTED_OPENING_DATE");
    }
    return existing;
  }
  return (await readApprovedWipOpeningSeed(db, false)).opening;
}

/**
 * Called BEFORE saving, changing or deleting the source organic document.
 * Only the approved, already persisted cutover document may initialize stock.
 * Never initialize on a GET, from the incoming draft, or from a changing Excel
 * report. Run in the caller's write transaction; no COMMIT happens here.
 */
export async function ensureWipStockOpening(
  db: WriteQueries,
): Promise<WipStockDatabaseOpening> {
  await lockWipStockWrite(db);
  const existing = await readWipStockDatabaseOpening(
    db,
    WIP_STOCK_OPENING_GROUP_CODE,
  );
  if (existing) {
    if (existing.opening_date !== WIP_STOCK_APPROVED_OPENING_DATE) {
      throw new Error("WIP_STOCK_UNEXPECTED_OPENING_DATE");
    }
    return existing;
  }

  const { opening, seeds, sourceDocument } = await readApprovedWipOpeningSeed(
    db,
    true,
  );

  // Historical per-period masters are not live identities. Refuse an ambiguous
  // existing non-snapshot master rather than silently creating a second one.
  for (const seed of seeds) {
    const possibleLive = await db.query(
      `SELECT i.id::text AS id
       FROM foliar_fertilizer.m_stock_items AS i
       WHERE i.item_type = 'WIP' AND i.is_active = true
         AND btrim(i.item_code) = $1
         AND (
           NOT EXISTS (
             SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
             JOIN foliar_fertilizer.m_stock_documents d ON d.id = l.document_id
             WHERE l.item_id = i.id AND d.document_type = 'SNAPSHOT'
           ) OR EXISTS (
             SELECT 1 FROM foliar_fertilizer.r_stock_document_lines l
             JOIN foliar_fertilizer.m_stock_documents d ON d.id = l.document_id
             WHERE l.item_id = i.id AND d.document_type <> 'SNAPSHOT'
           )
         ) LIMIT 1`,
      [seed.code],
    );
    if (possibleLive.length) throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
  }

  const header = await db.query(
    `INSERT INTO foliar_fertilizer.m_stock_documents
       (document_type, document_date, source_group_code, status, note)
     VALUES ('OPENING', $1::date, $2, 'CONFIRMED', $3)
     RETURNING id::text AS id`,
    [
      opening.opening_date,
      WIP_STOCK_OPENING_GROUP_CODE,
      `Approved opening from organic document ${sourceDocument.document_id}`,
    ],
  );
  const openingId = readWipStockDbId(header[0]?.id);
  for (const seed of seeds) {
    const inserted = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_items
         (item_type, item_code, name, stock_unit, note)
       VALUES ('WIP', $1, $2, $3, $4)
       RETURNING id::text AS id`,
      [seed.code, seed.item.name, seed.item.unit, `Live WIP: ${seed.item.id}`],
    );
    const stockId = readWipStockDbId(inserted[0]?.id);
    await db.query(
      `INSERT INTO foliar_fertilizer.r_stock_document_lines
         (document_id, line_no, item_id, owner_kind, occurred_on,
          quantity, counted_qty, unit, source_data)
       VALUES ($1::bigint, $2, $3::bigint, 'COMPANY', $4::date,
               $5::numeric, $6::numeric, $7, $8::json)`,
      [
        openingId,
        seed.lineNo,
        stockId,
        opening.opening_date,
        seed.amount === "0" ? null : seed.amount,
        seed.amount === "0" ? "0" : null,
        seed.item.unit,
        JSON.stringify({
          source_kind: "wip_receiving_issuing",
          source_document_id: sourceDocument.document_id,
          wip_item_id: seed.item.id,
          opening_balance: seed.amount,
        }),
      ],
    );
  }
  const verified = await readWipStockDatabaseOpening(
    db,
    WIP_STOCK_OPENING_GROUP_CODE,
  );
  if (
    !verified ||
    verified.opening_date !== opening.opening_date ||
    Object.keys(verified.openings).length !== seeds.length ||
    seeds.some((seed) => verified.openings[seed.item.id] !== seed.amount)
  ) {
    throw new Error("WIP_STOCK_OPENING_VERIFICATION_FAILED");
  }
  return verified;
}

async function readWipLiveItems(
  db: ReadOnlyQueries,
  opening: WipStockDatabaseOpening,
): Promise<Map<ActiveWipItemId, WipLiveItem>> {
  if (opening.registry !== undefined) {
    // The approved registry was read in the same transaction as the opening.
    // Keep the stable ledger line number, even when an item was opened later.
    const registered = readProjectionRegistry(opening.registry);
    const items = new Map<ActiveWipItemId, WipLiveItem>();
    for (const item of registered) {
      if (opening.openings[item.id] === undefined) {
        throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
      }
      items.set(item.id, {
        wipId: item.id,
        stockId: item.stock_item_id,
        unit: item.unit,
        lineNo: item.ledger_line_no,
        openingDate: item.opening_date,
      });
    }
    if (items.size !== Object.keys(opening.openings).length) {
      throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
    }
    return items;
  }
  // Compatibility only for callers with the original non-registry opening.
  const rows = await db.query(
    `SELECT i.id::text AS stock_id, i.item_code AS code_new
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
     WHERE d.document_type = 'OPENING' AND d.status = 'CONFIRMED'
       AND d.source_group_code = $1 AND d.document_date = $2::date`,
    [WIP_STOCK_OPENING_GROUP_CODE, opening.opening_date],
  );
  const items = new Map<ActiveWipItemId, WipLiveItem>();
  const stockIds = new Set<string>();
  for (const row of rows) {
    const index = WIP_MASTER_ITEMS.findIndex(
      (item) => wipStockCode(item.id) === row.code_new,
    );
    const master = WIP_MASTER_ITEMS[index];
    const stockId = readWipStockDbId(row.stock_id);
    if (
      !master ||
      items.has(master.id) ||
      stockIds.has(stockId) ||
      opening.openings[master.id] === undefined
    ) {
      throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
    }
    stockIds.add(stockId);
    items.set(master.id, {
      wipId: master.id,
      stockId,
      unit: master.unit,
      lineNo: index + 1,
      openingDate: opening.opening_date,
    });
  }
  if (items.size !== Object.keys(opening.openings).length) {
    throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
  }
  return items;
}

function wipLedgerKey(sourceId: string, field: WipMovementField): string {
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(sourceId)) {
    throw new Error("WIP_STOCK_INVALID_SOURCE_ID");
  }
  return `wip:${sourceId}:${field}`;
}

/** Organic-origin ledger only. Registry postings are verified independently. */
async function readConfirmedWipLedger(
  db: ReadOnlyQueries,
  opening: WipStockDatabaseOpening,
  items: ReadonlyMap<ActiveWipItemId, WipLiveItem>,
): Promise<Map<string, StoredWipLedgerDocument>> {
  const rows = await db.query(
    `SELECT d.id::text AS stock_document_id, d.document_no, d.document_type,
            d.status, to_char(d.document_date, 'YYYY-MM-DD') AS document_date,
            l.item_id::text AS stock_id, l.line_no, l.owner_kind, l.unit,
            l.reason_code, l.quantity::text AS quantity,
            l.counted_qty::text AS counted_qty,
            l.from_location_id::text AS from_location_id,
            l.to_location_id::text AS to_location_id,
            l.count_location_id::text AS count_location_id,
            to_char(l.occurred_on, 'YYYY-MM-DD') AS occurred_on
     FROM foliar_fertilizer.m_stock_documents d
     LEFT JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
     WHERE d.source_group_code = $1 AND d.status <> 'CANCELLED'
     ORDER BY d.id, l.line_no`,
    [WIP_STOCK_LEDGER_GROUP_CODE],
  );
  const byStockId = new Map(
    Array.from(items.values(), (item) => [item.stockId, item]),
  );
  const documents = new Map<
    string,
    StoredWipLedgerDocument & { amounts: Map<ActiveWipItemId, string> }
  >();
  for (const row of rows) {
    const match =
      typeof row.document_no === "string"
        ? /^wip:([0-9a-f-]+):([a-z_][a-z0-9_]*)$/i.exec(row.document_no)
        : null;
    const sourceId = match?.[1];
    const field = WIP_MOVEMENT_FIELDS.find((value) => value === match?.[2]);
    const date = row.document_date;
    const stockDocumentId = readWipStockDbId(row.stock_document_id);
    const item =
      typeof row.stock_id === "string"
        ? byStockId.get(row.stock_id)
        : undefined;
    if (
      !sourceId ||
      !field ||
      typeof date !== "string" ||
      !isValidWipDate(date) ||
      date < opening.opening_date ||
      row.status !== "CONFIRMED" ||
      row.document_type !== WIP_LEDGER_DOCUMENT_TYPES[field] ||
      !item ||
      date < item.openingDate ||
      row.line_no !== item.lineNo ||
      row.owner_kind !== "COMPANY" ||
      row.unit !== item.unit ||
      row.reason_code !== field ||
      row.occurred_on !== date ||
      row.counted_qty !== null ||
      row.from_location_id !== null ||
      row.to_location_id !== null ||
      row.count_location_id !== null ||
      typeof row.quantity !== "string" ||
      !/^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(row.quantity) ||
      !/[1-9]/.test(row.quantity)
    ) {
      throw new Error("WIP_STOCK_INVALID_LEDGER");
    }
    const key = wipLedgerKey(sourceId, field);
    let document = documents.get(key);
    if (!document) {
      document = {
        key,
        sourceId,
        date,
        field,
        stockDocumentId,
        amounts: new Map(),
      };
      documents.set(key, document);
    }
    if (
      document.stockDocumentId !== stockDocumentId ||
      document.date !== date ||
      document.amounts.has(item.wipId)
    ) {
      throw new Error("WIP_STOCK_DUPLICATE_LEDGER_DOCUMENT");
    }
    document.amounts.set(
      item.wipId,
      calculateWipRunningBalance(item.wipId, row.quantity, []),
    );
  }
  return documents;
}

function sameWipLedgerDocument(
  a: WipLedgerDocument,
  b: WipLedgerDocument,
): boolean {
  return (
    a.date === b.date &&
    a.field === b.field &&
    a.amounts.size === b.amounts.size &&
    [...a.amounts].every(([id, amount]) => b.amounts.get(id) === amount)
  );
}

function buildDesiredWipDocumentLedger(
  source: WipStockDailyMovement,
  items: ReadonlyMap<ActiveWipItemId, WipLiveItem>,
): WipLedgerDocument[] {
  // Source layouts have already been validated by the stock projection.
  // Preserve the first-match semantics of the previous per-field lookup.
  const rowsByItemId = new Map<
    ActiveWipItemId,
    WipStockDailyMovement["rows"][number]
  >();
  for (const row of source.rows) {
    if (!rowsByItemId.has(row.item_id)) rowsByItemId.set(row.item_id, row);
  }
  const postings: WipLedgerDocument[] = [];
  for (const field of WIP_MOVEMENT_FIELDS) {
    const amounts = new Map<ActiveWipItemId, string>();
    for (const item of items.values()) {
      const value = rowsByItemId.get(item.wipId)?.[field] ?? "";
      // Empty and literal zero never produce a posting. Other representations
      // still pass through the existing exact decimal normalizer.
      if (value === "" || value === "0") continue;
      const amount = addWipAmount(item.wipId, "0", value);
      if (amount !== "0") {
        if (source.document_date < item.openingDate) {
          throw new Error("WIP_STOCK_MOVEMENT_BEFORE_ITEM_OPENING");
        }
        amounts.set(item.wipId, amount);
      }
    }
    if (!amounts.size) continue;
    const key = wipLedgerKey(source.document_id, field);
    postings.push({
      key,
      sourceId: source.document_id,
      date: source.document_date,
      field,
      amounts,
    });
  }
  return postings;
}

// Only the request-scoped read-only reader supplies this cache. Each source
// object and its approved item mapping belong to the same database snapshot.
type WipDesiredLedgerCache = Map<
  WipStockDailyMovement,
  readonly WipLedgerDocument[]
>;

function buildDesiredWipLedger(
  sourceDocuments: readonly WipStockDailyMovement[],
  items: ReadonlyMap<ActiveWipItemId, WipLiveItem>,
  cache?: WipDesiredLedgerCache,
): Map<string, WipLedgerDocument> {
  const desired = new Map<string, WipLedgerDocument>();
  for (const source of sourceDocuments) {
    let postings = cache?.get(source);
    if (postings === undefined) {
      postings = buildDesiredWipDocumentLedger(source, items);
      cache?.set(source, postings);
    }
    for (const posting of postings) desired.set(posting.key, posting);
  }
  return desired;
}

function matchesWipLedger(
  actual: ReadonlyMap<string, WipLedgerDocument>,
  expected: ReadonlyMap<string, WipLedgerDocument>,
): boolean {
  return (
    actual.size === expected.size &&
    [...expected].every(([key, document]) => {
      const stored = actual.get(key);
      return stored !== undefined && sameWipLedgerDocument(stored, document);
    })
  );
}

/**
 * Synchronize the active organic documents into the stock ledger AFTER the
 * tentative save/delete, BEFORE COMMIT. Validate the whole timeline; write
 * only changed documents. The first call also backfills existing source docs.
 * Old revisions become CANCELLED, not new stock movements or deleted records.
 */
export async function syncWipStockMovements(
  db: WriteQueries,
  opening: WipStockDatabaseOpening,
): Promise<void> {
  await lockWipStockWrite(db);
  const input = await withVerifiedRegistryMovements(db, {
    ...opening,
    through_date: "9999-12-31",
  });
  const sourceDocuments = await readWipStockDailyMovements(db, input);
  requireKnownWipMovements(calculateWipStockProjection(input, sourceDocuments));
  const items = await readWipLiveItems(db, opening);
  const stored = await readConfirmedWipLedger(db, opening, items);
  const desired = buildDesiredWipLedger(sourceDocuments, items);
  // Cancellation and new revision happen in the same organic transaction.
  for (const [key, old] of stored) {
    const next = desired.get(key);
    if (next && sameWipLedgerDocument(old, next)) continue;

    // 1. ลบแถวลูกใน r_stock_document_lines ก่อน (กันติด FK ถ้าไม่ได้ตั้ง ON DELETE CASCADE)
    //    ผูกเงื่อนไขให้ลบได้เฉพาะกลุ่ม stock_wip_ff_receiving_issuing และสถานะ CONFIRMED เท่านั้น
    await db.query(
      `DELETE FROM foliar_fertilizer.r_stock_document_lines AS l
       USING foliar_fertilizer.m_stock_documents AS d
       WHERE l.document_id = d.id
         AND d.id = $1::bigint
         AND d.source_group_code = $2
         AND d.status = 'CONFIRMED'`,
      [old.stockDocumentId, WIP_STOCK_LEDGER_GROUP_CODE],
    );

    // 2. ลบหัวเอกสารใน m_stock_documents
    const deleted = await db.query(
      `DELETE FROM foliar_fertilizer.m_stock_documents
       WHERE id = $1::bigint
         AND source_group_code = $2
         AND status = 'CONFIRMED'
       RETURNING id::text AS id`,
      [old.stockDocumentId, WIP_STOCK_LEDGER_GROUP_CODE],
    );
    if (deleted.length !== 1) throw new Error("WIP_STOCK_LEDGER_DELETE_FAILED");
  }
  for (const [key, document] of desired) {
    const old = stored.get(key);
    if (old && sameWipLedgerDocument(old, document)) continue;
    const inserted = await db.query(
      `INSERT INTO foliar_fertilizer.m_stock_documents
         (document_type, document_no, document_date, source_group_code, status)
       VALUES ($1, $2, $3::date, $4, 'CONFIRMED') RETURNING id::text AS id`,
      [
        WIP_LEDGER_DOCUMENT_TYPES[document.field],
        key,
        document.date,
        WIP_STOCK_LEDGER_GROUP_CODE,
      ],
    );
    const stockDocumentId = readWipStockDbId(inserted[0]?.id);
    for (const [wipId, quantity] of document.amounts) {
      const item = items.get(wipId);
      if (!item) throw new Error("WIP_STOCK_LIVE_MASTER_CONFLICT");
      // Source WIP issues are split by reason_code, not physical locations.
      // Do not invent warehouse IDs or credit destination stock without an
      // approved location mapping. Legacy transferred_out remains unchanged.
      await db.query(
        `INSERT INTO foliar_fertilizer.r_stock_document_lines
           (document_id, line_no, item_id, owner_kind, occurred_on,
            quantity, unit, reason_code, source_data)
         VALUES ($1::bigint, $2, $3::bigint, 'COMPANY', $4::date,
                 $5::numeric, $6, $7, $8::json)`,
        [
          stockDocumentId,
          item.lineNo,
          item.stockId,
          document.date,
          quantity,
          item.unit,
          document.field,
          JSON.stringify({
            source_kind: "wip_receiving_issuing",
            source_document_id: document.sourceId,
            wip_item_id: wipId,
            movement_field: document.field,
          }),
        ],
      );
    }
  }
  const verified = await readConfirmedWipLedger(db, opening, items);
  if (!matchesWipLedger(verified, desired)) {
    throw new Error("WIP_STOCK_LEDGER_VERIFICATION_FAILED");
  }
}

/**
 * New read model for the stock APIs once organic writes call sync above.
 * Ledger movements are counted once, not added to the organic projection.
 * Compare source identities and quantities to detect an unposted or stale
 * ledger. Only posted amounts enter the returned balance; no double counting.
 * Include source documents with zero movements in document_count.
 */
export async function readWipStockLedgerProjection(
  db: ReadOnlyQueries,
  requestedInput: WipStockProjectionInput,
): Promise<WipStockProjection> {
  const input = await withVerifiedRegistryMovements(db, requestedInput);
  validateProjectionInput(input);
  return readVerifiedWipLedgerProjection(db, input, "FULL");
}

/**
 * Selected-date balance immediately before the specified organic document.
 * Includes registry-origin postings through that day and earlier organic
 * documents only. The legacy no-ID call is safe only on a day with at most
 * one organic document; it cannot silently choose a document on a busy day.
 * For a NEW document appended to the date, use readWipStockLedgerProjection.
 * Verify the full selected-day ledger before choosing the document prefix.
 */
export async function readWipStockDocumentOpeningProjection(
  db: ReadOnlyQueries,
  requestedInput: WipStockProjectionInput,
  documentId?: string,
): Promise<WipStockProjection> {
  const input = await withVerifiedRegistryMovements(db, requestedInput);
  validateProjectionInput(input);
  return readVerifiedWipLedgerProjection(
    db,
    input,
    documentId === undefined ? "BEFORE_DATE" : { documentId },
  );
}

type WipLedgerProjectionSelection =
  | "FULL"
  | "BEFORE_DATE"
  | Readonly<{ documentId: string }>;

async function readVerifiedWipLedgerProjection(
  db: ReadOnlyQueries,
  input: WipStockProjectionInput,
  selection: WipLedgerProjectionSelection,
): Promise<WipStockProjection> {
  const items = await readWipLiveItems(db, input);
  const allLedger = await readConfirmedWipLedger(db, input, items);
  const sourceDocuments = await readWipStockDailyMovements(db, input);
  return projectVerifiedWipLedger(
    input,
    items,
    allLedger,
    sourceDocuments,
    selection,
  );
}

/**
 * Create one report reader for a single REPEATABLE READ, READ ONLY transaction.
 * The caller must read the approved opening in that transaction and must not
 * reuse this reader after COMMIT/ROLLBACK, across requests, or for write checks.
 * No data is read until the first requested date. The maximum date bounds the
 * organic source query; all non-cancelled ledger rows are still verified.
 * Existing standalone projection APIs deliberately keep their fresh DB reads.
 */
export function createWipStockLedgerProjectionReader(
  db: ReadOnlyQueries,
  opening: WipStockDatabaseOpening,
  maxThroughDate: string,
): (date: string) => Promise<WipStockProjection> {
  if (
    !isValidWipDate(opening.opening_date) ||
    !isValidWipDate(maxThroughDate) ||
    maxThroughDate < opening.opening_date
  ) {
    throw new Error("WIP_STOCK_INVALID_PROJECTION_PERIOD");
  }

  async function readData() {
    // Re-verify registry postings from the DB once, not from a caller's cache.
    const input = await withVerifiedRegistryMovements(db, {
      ...opening,
      through_date: maxThroughDate,
    });
    validateProjectionInput(input);
    const items = await readWipLiveItems(db, input);
    const allLedger = await readConfirmedWipLedger(db, input, items);
    const rows = await readWipStockDailyMovementRows(db, input);
    return { input, items, allLedger, rows };
  }

  let dataPromise: ReturnType<typeof readData> | undefined;
  const parsedRows = new Map<number, WipStockDailyMovement>();
  const desiredLedgerCache: WipDesiredLedgerCache = new Map();
  const projections = new Map<string, Promise<WipStockProjection>>();

  async function projectDate(date: string): Promise<WipStockProjection> {
    const { input, items, allLedger, rows } = await (dataPromise ??=
      readData());
    const sourceDocuments: WipStockDailyMovement[] = [];
    for (const [index, row] of rows.entries()) {
      const documentDate = row.document_date;
      // Delay payload validation until the requested date includes this row.
      // An invalid date is never silently skipped.
      if (
        typeof documentDate === "string" &&
        isValidWipDate(documentDate) &&
        documentDate > date
      ) {
        continue;
      }
      let document = parsedRows.get(index);
      if (!document) {
        document = readWipDailyMovement(row);
        parsedRows.set(index, document);
      }
      sourceDocuments.push(document);
    }
    return projectVerifiedWipLedger(
      { ...input, through_date: date },
      items,
      allLedger,
      sourceDocuments,
      "FULL",
      desiredLedgerCache,
    );
  }

  return async (date) => {
    if (
      !isValidWipDate(date) ||
      date < opening.opening_date ||
      date > maxThroughDate
    ) {
      throw new Error("WIP_STOCK_INVALID_PROJECTION_PERIOD");
    }
    const existing = projections.get(date);
    if (existing) return existing;
    const pending = projectDate(date);
    projections.set(date, pending);
    return pending;
  };
}

/** Verify the source and posted ledger independently for the selected date. */
function projectVerifiedWipLedger(
  input: WipStockProjectionInput,
  items: ReadonlyMap<ActiveWipItemId, WipLiveItem>,
  allLedger: ReadonlyMap<string, StoredWipLedgerDocument>,
  sourceDocuments: readonly WipStockDailyMovement[],
  selection: WipLedgerProjectionSelection,
  desiredLedgerCache?: WipDesiredLedgerCache,
): WipStockProjection {
  const ledger = new Map(
    [...allLedger].filter(([, entry]) => entry.date <= input.through_date),
  );
  requireKnownWipMovements(calculateWipStockProjection(input, sourceDocuments));
  if (
    !matchesWipLedger(
      ledger,
      buildDesiredWipLedger(sourceDocuments, items, desiredLedgerCache),
    )
  ) {
    throw new Error("WIP_STOCK_LEDGER_NOT_SYNCED");
  }
  type LedgerRow = Record<WipMovementField, string> & {
    item_id: ActiveWipItemId;
  };
  const documents = new Map<
    string,
    {
      document_id: string;
      document_date: string;
      created_at?: string;
      master_items?: readonly WipRegisteredMasterItem[];
      rows: LedgerRow[];
      rowsByItemId: ReadonlyMap<ActiveWipItemId, LedgerRow>;
    }
  >();
  for (const source of sourceDocuments) {
    // Keep each source document's actual historical or dynamic layout.
    const rows: LedgerRow[] = source.rows.map((item) => ({
      item_id: item.item_id,
      received: "",
      issued_for_production: "",
      issued_as_product: "",
      transferred_out: "",
      ...blankWipAdditionalIssues(),
    }));
    const rowsByItemId = new Map<ActiveWipItemId, LedgerRow>();
    for (const row of rows) {
      if (!rowsByItemId.has(row.item_id)) rowsByItemId.set(row.item_id, row);
    }
    documents.set(source.document_id, {
      document_id: source.document_id,
      document_date: source.document_date,
      ...(source.created_at === undefined
        ? {}
        : { created_at: source.created_at }),
      ...(source.master_items === undefined
        ? {}
        : { master_items: source.master_items }),
      rows,
      rowsByItemId,
    });
  }
  for (const entry of ledger.values()) {
    const document = documents.get(entry.sourceId);
    if (!document || document.document_date !== entry.date) {
      throw new Error("WIP_STOCK_INVALID_LEDGER_DATE");
    }
    for (const [id, amount] of entry.amounts) {
      const row = document.rowsByItemId.get(id);
      if (!row) throw new Error("WIP_STOCK_UNMAPPED_MOVEMENT");
      row[entry.field] = amount;
    }
  }
  const projection = calculateWipStockProjection(input, [
    ...documents.values(),
  ]);
  requireKnownWipMovements(projection);
  if (selection === "FULL") return projection;

  const ordered = orderWipDailyMovements([...documents.values()]);
  let prefix: typeof ordered;
  if (selection === "BEFORE_DATE") {
    const selected = ordered.filter(
      (document) => document.document_date === input.through_date,
    );
    if (selected.length > 1) {
      // Prevent older write and API callers from treating a multi-document
      // date as a single document. The entire write must roll back.
      throw new Error("WIP_STOCK_DOCUMENT_ID_REQUIRED");
    }
    if (selected.length === 0) return projection;
    prefix = ordered.filter(
      (document) => document.document_date < input.through_date,
    );
  } else {
    const index = ordered.findIndex(
      (document) =>
        document.document_id === selection.documentId &&
        document.document_date === input.through_date,
    );
    if (index < 0) throw new Error("WIP_STOCK_DOCUMENT_NOT_FOUND");
    prefix = ordered.slice(0, index);
  }
  const before = calculateWipStockProjection(input, prefix);
  requireKnownWipMovements(before);
  return before;
}

/**
 * Integration verifier for createWipStockRegistryItemWithMovements(). Run
 * within its write transaction under the same WIP advisory lock, before COMMIT.
 * Never pass a no-op verifier or enable the API before callers are integrated.
 */
export const verifyWipRegistryIntegratedStock: VerifyWipRegistryIntegratedStock =
  async (db, item, initialMovements) => {
    const opening = await readWipStockDatabaseOpening(
      db,
      WIP_STOCK_OPENING_GROUP_CODE,
    );
    const registered = opening?.registry?.find(
      (entry) => entry.stock_item_id === item.stock_item_id,
    );
    if (
      !opening ||
      !registered ||
      registered.wip_item_id !== item.wip_item_id ||
      registered.code_new !== item.code_new ||
      registered.name !== item.name ||
      registered.code_old !== item.code_old ||
      registered.unit !== item.unit ||
      registered.opening_date !== item.opening_date ||
      registered.opening_balance !== item.opening_balance ||
      registered.ledger_line_no !== item.ledger_line_no
    ) {
      throw new Error("WIP_STOCK_REGISTRY_OPENING_MISMATCH");
    }
    const verified = opening.registry_initial_movements ?? [];
    const byKey = new Map(
      verified.map((entry) => [`${entry.stock_item_id}:${entry.date}`, entry]),
    );
    const seen = new Set<string>();
    if (
      verified.length !== initialMovements.length ||
      initialMovements.some((entry) => {
        const key = `${entry.stock_item_id}:${entry.date}`;
        const match = byKey.get(key);
        if (
          seen.has(key) ||
          !match ||
          match.wip_item_id !== entry.wip_item_id ||
          WIP_REGISTRY_DAILY_FIELDS.some(
            (field) => match.values[field] !== entry.values[field],
          )
        ) {
          return true;
        }
        seen.add(key);
        return false;
      })
    ) {
      throw new Error("WIP_STOCK_INITIAL_MOVEMENT_MISMATCH");
    }
    // Verify both persisted ledgers and the complete timeline, not only the
    // newly inserted item. Do not rewrite existing organic documents here.
    const projection = await readWipStockLedgerProjection(db, {
      ...opening,
      through_date: "9999-12-31",
    });
    const balance = projection.balances.find(
      (entry) => entry.stock_item_id === item.stock_item_id,
    );
    if (
      !balance ||
      balance.status !== "CALCULATED" ||
      balance.closing_balance === null
    ) {
      throw new Error("WIP_STOCK_REGISTRY_VERIFICATION_FAILED");
    }
  };
