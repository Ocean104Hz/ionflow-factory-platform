"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileSpreadsheet,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Trash2,
} from "lucide-react";

import { PageHeader } from "@/src/components/factory/patterns";
import { Alert, AlertDescription, AlertTitle } from "@/src/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/src/components/ui/alert-dialog";
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";
import {
  isValidWipDate,
  readWipRegistryMasterItems,
  wipSavedDateKey,
} from "@/src/features/wip_receiving_issuing/wip_receiving_issuing_domain";

import {
  addStockWipRow,
  DEFAULT_STOCK_WIP_FILTERS,
  STOCK_WIP_MONTHS,
  STOCK_WIP_MOVEMENT_FIELDS,
  STOCK_WIP_SUMMARY_FIELDS,
  blankStockWipSheet,
  blankStockWipSummary,
  stockWipSourceSheetName,
  stockWipSupportsBioTransfer,
  stockWipPeriodKey,
  updateStockWipDaily,
  updateStockWipSummary,
  validateStockWipSheet,
  type StockWipCreateInput,
  type StockWipFilters as StockWipFilterValues,
  type StockWipMovementField,
  type StockWipPeriod,
  type StockWipRow,
  type StockWipSheet,
  type StockWipSummaryField,
  type StockWipValidationErrors,
} from "./stock_wip_ff_domain";
import {
  StockWipFfImportDialog,
  type StockWipFfImportResult,
} from "./import/stock_wip_ff_import_dialog";
import {
  StockWipFfCreateForm,
  StockWipRegistryCreateForm,
} from "./stock_wip_ff_create_form";
import type {
  WipRegistryCreateInput,
  WipRegistryCreateWithMovementsInput,
  WipRegistryItem,
  WipRegistryUnit,
} from "@/src/server/stock/wip-stock-registry.ts";
import { StockWipDailyDetail } from "./stock_wip_ff_daily_detail";
import { StockWipMonthlyDetail } from "./stock_wip_ff_monthly_detail";
import { StockWipFilters } from "./stock_wip_ff_filters";
import { StockWipSummary } from "./stock_wip_ff_summary";
import { StockWipTable } from "./stock_wip_ff_table";

/**
 * The Workspace owns the editable draft. Save and confirmed imports write to the database.
 * Daily, monthly and annual values are independent snapshots.
 * Display one report at a time. The selected-month ledger is read-only;
 * never copy its quantities into an editable Excel draft or a save request.
 */

const STOCK_API = "/api/stock/wip-ff";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_CHANGED_ROWS = 2000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
const LOAD_FAILED = "ไม่สามารถโหลดข้อมูล Stock WIP จากฐานข้อมูลได้";
const INVALID_RESPONSE = "รูปแบบข้อมูลจาก API ไม่ถูกต้อง";
const UNCERTAIN_SAVE =
  "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ";

type Notice = {
  tone: "success" | "error" | "info";
  text: string;
  title?: string;
};

type SavedSnapshot = {
  sheet: StockWipSheet;
  revision: string;
};

type PendingWipDeleteSave = {
  snapshot: SavedSnapshot;
  draft: StockWipSheet;
  rows: readonly StockWipRow[];
};

class StockWipApiError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "StockWipApiError";
  }
}

function copyFilters(filters: StockWipFilterValues): StockWipFilterValues {
  return {
    ...filters,
    period: { ...filters.period },
  };
}

/** The API currently supports monthly reports for B.E. 2569 only. */
function defaultCurrentWipFilters(): StockWipFilterValues {
  const [year, month] = wipSavedDateKey(new Date().toISOString())
    .split("-")
    .map(Number);
  const supportedMonth = STOCK_WIP_MONTHS.find((value) => value === month);
  if (year + 543 === 2569 && supportedMonth !== undefined) {
    return {
      ...DEFAULT_STOCK_WIP_FILTERS,
      period: { view: "MONTH", year_be: 2569, month: supportedMonth },
    };
  }
  // Do not request a year unsupported by the existing API/domain.
  return copyFilters(DEFAULT_STOCK_WIP_FILTERS);
}

function selectedMonthStart(period: StockWipPeriod): string | null {
  return period.view === "MONTH"
    ? `${period.year_be - 543}-${String(period.month).padStart(2, "0")}-01`
    : null;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type LiveStockMovements = {
  received: string;
  issued_for_production: string;
  issued_as_product: string;
  transferred_out: string;
};

type LiveStockBalance = {
  wip_item_id: string;
  stock_item_id?: string;
  opening_date?: string;
  code_new: string;
  wip_name: string;
  unit: WipRegistryUnit;
  status: "CALCULATED" | "OPENING_REQUIRED";
  opening_balance: string | null;
  closing_balance: string | null;
  movements: LiveStockMovements;
  registry_movements: Record<StockWipMovementField, string>;
  organic_movements: LiveStockMovements;
};

type LiveStockState =
  | {
      status: "READY";
      asOfDate: string;
      openingDate: string;
      documentCount: number;
      balances: readonly LiveStockBalance[];
    }
  | {
      status:
        | "SETUP_REQUIRED"
        | "UNAVAILABLE"
        | "NOT_SUPPORTED"
        | "SNAPSHOT"
        | "FUTURE"
        | "WAITING_FOR_OPENING";
    }
  | { status: "NOT_STARTED"; openingDate: string };

function isLiveStockAmount(value: unknown): value is string {
  // The projection service returns exact, non-negative decimal strings.
  return typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
}

const LIVE_STOCK_MOVEMENT_FIELDS = [
  "received",
  "issued_for_production",
  "issued_as_product",
  "transferred_out",
] as const satisfies readonly (keyof LiveStockMovements)[];

function readLiveAmountFields<Field extends string>(
  value: unknown,
  fields: readonly Field[],
): Record<Field, string> | null {
  if (!isRecord(value) || Object.keys(value).length !== fields.length) {
    return null;
  }
  const entries: [Field, string][] = [];
  for (const field of fields) {
    const amount = value[field];
    if (!isLiveStockAmount(amount)) return null;
    entries.push([field, amount]);
  }
  return Object.fromEntries(entries) as Record<Field, string>;
}

/** Verify decimal totals exactly, without a floating-point stock conversion. */
function equalLiveAmountSums(
  left: readonly string[],
  right: readonly string[],
): boolean {
  const scale = Math.max(
    0,
    ...[...left, ...right].map((amount) => (amount.split(".")[1] ?? "").length),
  );
  const sum = (amounts: readonly string[]) =>
    amounts.reduce((total, amount) => {
      const [whole, fraction = ""] = amount.split(".");
      return total + BigInt(`${whole}${fraction.padEnd(scale, "0")}`);
    }, BigInt(0));
  return sum(left) === sum(right);
}

function readLiveStockBalance(value: unknown): LiveStockBalance | null {
  if (!isRecord(value)) return null;
  const { wip_item_id, wip_name, unit, stock_item_id, opening_date } = value;
  if (
    typeof wip_item_id !== "string" ||
    !/^wip-(?:\d{2}|db-[1-9]\d{0,18})$/.test(wip_item_id) ||
    typeof wip_name !== "string" ||
    !wip_name.trim() ||
    (unit !== "ลิตร" && unit !== "กก.") ||
    typeof stock_item_id !== "string" ||
    !/^[1-9]\d{0,18}$/.test(stock_item_id) ||
    (stock_item_id.length === 19 && stock_item_id > "9223372036854775807") ||
    typeof opening_date !== "string" ||
    !isValidWipDate(opening_date) ||
    (wip_item_id.startsWith("wip-db-") &&
      wip_item_id !== `wip-db-${stock_item_id}`) ||
    typeof value.code_new !== "string" ||
    !value.code_new.trim() ||
    value.code_new !== value.code_new.trim() ||
    value.status !== "CALCULATED" ||
    !isLiveStockAmount(value.opening_balance) ||
    !isLiveStockAmount(value.closing_balance)
  ) {
    return null;
  }

  // The current report API includes both source breakdowns for every real
  // registered item. Missing breakdowns are not verified zero quantities.
  const movements = readLiveAmountFields(
    value.movements,
    LIVE_STOCK_MOVEMENT_FIELDS,
  );
  const registryMovements = readLiveAmountFields(
    value.registry_movements,
    STOCK_WIP_MOVEMENT_FIELDS,
  );
  const organicMovements = readLiveAmountFields(
    value.organic_movements,
    LIVE_STOCK_MOVEMENT_FIELDS,
  );
  if (!movements || !registryMovements || !organicMovements) return null;

  if (
    !equalLiveAmountSums(
      [movements.received],
      [registryMovements.received, organicMovements.received],
    ) ||
    !equalLiveAmountSums(
      [movements.issued_for_production],
      [
        registryMovements.used_for_production,
        organicMovements.issued_for_production,
      ],
    ) ||
    !equalLiveAmountSums(
      [movements.issued_as_product],
      [
        registryMovements.used_for_packaging,
        registryMovements.other_issues,
        organicMovements.issued_as_product,
      ],
    ) ||
    !equalLiveAmountSums(
      [movements.transferred_out],
      [
        registryMovements.transfer_kan_1,
        registryMovements.transfer_kan_3,
        registryMovements.transfer_ico,
        registryMovements.transfer_bio,
        organicMovements.transferred_out,
      ],
    ) ||
    !equalLiveAmountSums(
      [value.opening_balance, movements.received],
      [
        value.closing_balance,
        movements.issued_for_production,
        movements.issued_as_product,
        movements.transferred_out,
      ],
    )
  ) {
    return null;
  }

  return {
    wip_item_id,
    stock_item_id,
    opening_date,
    code_new: value.code_new,
    wip_name,
    unit,
    status: "CALCULATED",
    opening_balance: value.opening_balance,
    closing_balance: value.closing_balance,
    movements,
    registry_movements: registryMovements,
    organic_movements: organicMovements,
  };
}

/** An invalid live response must never replace a valid historical snapshot. */
function readLiveStock(value: unknown): LiveStockState {
  const unavailable: LiveStockState = { status: "UNAVAILABLE" };
  if (value === undefined) return { status: "NOT_SUPPORTED" };
  if (
    !isRecord(value) ||
    typeof value.as_of_date !== "string" ||
    !isValidWipDate(value.as_of_date)
  ) {
    return unavailable;
  }
  if (value.status === "SETUP_REQUIRED" || value.status === "UNAVAILABLE") {
    return value.projection === null ? { status: value.status } : unavailable;
  }
  if (value.status === "NOT_STARTED") {
    if (
      value.projection !== null ||
      typeof value.opening_date !== "string" ||
      !isValidWipDate(value.opening_date) ||
      value.opening_date <= value.as_of_date
    ) {
      return unavailable;
    }
    return { status: "NOT_STARTED", openingDate: value.opening_date };
  }
  if (value.status !== "READY" || !isRecord(value.projection))
    return unavailable;
  const projection = value.projection;
  if (
    typeof projection.opening_date !== "string" ||
    !isValidWipDate(projection.opening_date) ||
    projection.through_date !== value.as_of_date ||
    projection.opening_date > value.as_of_date ||
    typeof projection.document_count !== "number" ||
    !Number.isSafeInteger(projection.document_count) ||
    projection.document_count < 0 ||
    !Array.isArray(projection.balances) ||
    projection.balances.length === 0
  ) {
    return unavailable;
  }
  const byId = new Map<string, LiveStockBalance>();
  const codes = new Set<string>();
  const stockIds = new Set<string>();
  for (const raw of projection.balances as unknown[]) {
    const balance = readLiveStockBalance(raw);
    if (
      !balance ||
      byId.has(balance.wip_item_id) ||
      codes.has(balance.code_new.toUpperCase()) ||
      (balance.stock_item_id !== undefined &&
        stockIds.has(balance.stock_item_id)) ||
      (balance.opening_date !== undefined &&
        balance.opening_date > value.as_of_date)
    ) {
      return unavailable;
    }
    byId.set(balance.wip_item_id, balance);
    codes.add(balance.code_new.toUpperCase());
    if (balance.stock_item_id !== undefined)
      stockIds.add(balance.stock_item_id);
  }
  const balances = [...byId.values()];
  return {
    status: "READY",
    asOfDate: value.as_of_date,
    openingDate: projection.opening_date,
    documentCount: projection.document_count,
    balances,
  };
}

/** Never mistake the cumulative live_stock payload for a monthly report. */
function readPeriodStock(
  value: unknown,
  expectedKey: string,
  monthStart: string | null,
): LiveStockState {
  if (value === undefined) return { status: "NOT_SUPPORTED" };
  if (!isRecord(value) || value.period_key !== expectedKey) {
    return { status: "UNAVAILABLE" };
  }
  if (
    value.status === "SNAPSHOT" ||
    value.status === "FUTURE" ||
    value.status === "SETUP_REQUIRED" ||
    value.status === "UNAVAILABLE"
  ) {
    return { status: value.status };
  }
  if (value.status === "NOT_STARTED") return { status: "WAITING_FOR_OPENING" };
  if (
    monthStart === null ||
    value.status !== "READY" ||
    value.period_start !== monthStart
  ) {
    return { status: "UNAVAILABLE" };
  }
  const stock = readLiveStock(value);
  if (
    stock.status !== "READY" ||
    stock.openingDate < monthStart ||
    stock.asOfDate.slice(0, 7) !== monthStart.slice(0, 7)
  ) {
    return { status: "UNAVAILABLE" };
  }
  return stock;
}

/** Format without converting exact decimal amounts to JavaScript Number. */
function formatLiveStockAmount(value: string | null): string {
  if (value === null) return "–";
  const [whole, fraction] = value.split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/** Reuse the original table's row shape, without changing Excel drafts. */
function buildPeriodTableRows(
  balances: readonly LiveStockBalance[],
  registry: readonly WipRegistryItem[],
  supportsBio: boolean,
): StockWipRow[] {
  const byStockId = new Map(registry.map((item) => [item.stock_item_id, item]));
  return balances
    .filter(
      (balance) =>
        balance.stock_item_id !== undefined && balance.status === "CALCULATED",
    )
    .map((balance, index) => {
      const item =
        balance.stock_item_id === undefined
          ? undefined
          : byStockId.get(balance.stock_item_id);
      const codeOld =
        item?.code_new === balance.code_new &&
        item.wip_item_id === balance.wip_item_id
          ? item.code_old
          : null;
      return {
        item: {
          no: index + 1,
          code_new: balance.code_new,
          code_old: codeOld,
          name: balance.wip_name,
        },
        summary: {
          ...blankStockWipSummary(supportsBio),
          opening_balance: balance.opening_balance ?? "",
          received: balance.movements.received,
          used_for_production: balance.movements.issued_for_production,
          used_for_packaging: balance.registry_movements.used_for_packaging,
          other_issues: balance.registry_movements.other_issues,
          transfer_kan_1: balance.registry_movements.transfer_kan_1,
          transfer_kan_3: balance.registry_movements.transfer_kan_3,
          transfer_ico: balance.registry_movements.transfer_ico,
          transfer_bio: supportsBio
            ? balance.registry_movements.transfer_bio
            : null,
          // Organic product issues and aggregate transfers already reduce the
          // closing balance; keep them separate rather than guessing a column.
          closing_balance: balance.closing_balance ?? "",
        },
        daily: [],
      };
    });
}

type RegistryState = {
  items: readonly WipRegistryItem[];
  canCreate: boolean;
};

function readRegistryItems(value: unknown): WipRegistryItem[] {
  if (!Array.isArray(value)) throw new StockWipApiError(INVALID_RESPONSE);
  const rawById = new Map<string, Record<string, unknown>>();
  for (const raw of value as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw.stock_item_id !== "string" ||
      rawById.has(raw.stock_item_id)
    ) {
      throw new StockWipApiError(INVALID_RESPONSE);
    }
    rawById.set(raw.stock_item_id, raw);
  }
  return readWipRegistryMasterItems(value, "9999-12-31").map((item) => {
    const amount = rawById.get(item.stock_item_id)?.opening_balance;
    if (!isLiveStockAmount(amount))
      throw new StockWipApiError(INVALID_RESPONSE);
    const { id, ...metadata } = item;
    return { ...metadata, wip_item_id: id, opening_balance: amount };
  });
}

async function loadRegistry(signal: AbortSignal): Promise<RegistryState> {
  const payload = await requestStockJson(
    `${STOCK_API}?view=REGISTRY`,
    { signal },
    false,
  );
  if (typeof payload.can_create !== "boolean")
    throw new StockWipApiError(INVALID_RESPONSE);
  return {
    items: readRegistryItems(payload.registry),
    canCreate: payload.can_create,
  };
}

type RegistryCreateCommandInput =
  | WipRegistryCreateInput
  | WipRegistryCreateWithMovementsInput;

async function createRegistryItem(
  input: RegistryCreateCommandInput,
): Promise<WipRegistryItem> {
  const action =
    "daily" in input
      ? "create_registry_item_with_movements"
      : "create_registry_item";
  // Never silently fall back to the opening-only command when daily was sent.
  const body = JSON.stringify({ action, item: input });
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    throw new StockWipApiError("ข้อมูลเกินขนาดที่รองรับ (4 MiB)");
  }
  const payload = await requestStockJson(
    STOCK_API,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": getCsrfToken(),
      },
      body,
    },
    true,
  );
  try {
    const [item] = readRegistryItems([payload.item]);
    if (
      !item ||
      item.code_new !== input.code_new ||
      item.code_old !== (input.code_old || null) ||
      item.name !== input.name ||
      item.unit !== input.unit ||
      item.opening_date !== input.opening_date ||
      item.opening_balance !== input.opening_balance
    ) {
      throw new Error(INVALID_RESPONSE);
    }
    return item;
  } catch {
    // A successful HTTP status with an invalid response is an uncertain write.
    throw new StockWipApiError(UNCERTAIN_SAVE, true);
  }
}

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));
    const token = cookie
      ? decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1))
      : "";
    if (token) return token;
  } catch {
    // Never send a write request without the CSRF cookie.
  }
  throw new StockWipApiError("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}

async function requestStockJson(
  url: string,
  init: RequestInit,
  writing: boolean,
): Promise<Record<string, unknown>> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new StockWipApiError(writing ? UNCERTAIN_SAVE : LOAD_FAILED, writing);
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const invalidInput =
      response.status === 400 && isRecord(payload) && payload.ok === false;
    const reloadRequired = writing && !invalidInput;
    const message =
      response.status === 401 || response.status === 403
        ? "กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์การใช้งาน"
        : isRecord(payload) && typeof payload.message === "string"
          ? payload.message
          : writing
            ? UNCERTAIN_SAVE
            : LOAD_FAILED;
    throw new StockWipApiError(message, reloadRequired);
  }
  return payload;
}

function hasQuantityFields(
  value: unknown,
  fields: readonly StockWipSummaryField[],
  supportsBio: boolean,
): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) =>
      field === "transfer_bio" && !supportsBio
        ? value[field] === null
        : typeof value[field] === "string",
    )
  );
}

function isStockWipRow(
  value: unknown,
  supportsBio: boolean,
): value is StockWipRow {
  if (!isRecord(value) || !isRecord(value.item)) return false;
  const item = value.item;
  return (
    typeof item.no === "number" &&
    Number.isSafeInteger(item.no) &&
    item.no > 0 &&
    typeof item.code_new === "string" &&
    Boolean(item.code_new.trim()) &&
    (item.code_old === null ||
      (typeof item.code_old === "string" && Boolean(item.code_old.trim()))) &&
    typeof item.name === "string" &&
    Boolean(item.name.trim()) &&
    hasQuantityFields(value.summary, STOCK_WIP_SUMMARY_FIELDS, supportsBio) &&
    Array.isArray(value.daily) &&
    value.daily.length <= 31 &&
    value.daily.every(
      (entry: unknown) =>
        isRecord(entry) &&
        typeof entry.date === "string" &&
        hasQuantityFields(entry.values, STOCK_WIP_MOVEMENT_FIELDS, supportsBio),
    ) &&
    (value.year_months === undefined ||
      (Array.isArray(value.year_months) &&
        value.year_months.length <= 12 &&
        value.year_months.every(
          (entry: unknown) =>
            isRecord(entry) &&
            typeof entry.month === "number" &&
            hasQuantityFields(entry.values, STOCK_WIP_MOVEMENT_FIELDS, true),
        )))
  );
}

function readSnapshot(
  payload: Record<string, unknown>,
  period: StockWipPeriod,
  writing: boolean,
): SavedSnapshot {
  const source = payload.sheet;
  const revision = payload.revision;
  const supportsBio = stockWipSupportsBioTransfer(period);
  const invalid = () =>
    new StockWipApiError(writing ? UNCERTAIN_SAVE : INVALID_RESPONSE, writing);

  if (
    !isRecord(source) ||
    !isRecord(source.period) ||
    source.period.view !== period.view ||
    source.period.year_be !== period.year_be ||
    (period.view === "MONTH" && source.period.month !== period.month) ||
    (period.view === "YEAR" && Object.hasOwn(source.period, "month")) ||
    source.id !== stockWipPeriodKey(period) ||
    source.source_sheet_name !== stockWipSourceSheetName(period) ||
    source.supports_bio_transfer !== supportsBio ||
    typeof source.created_at !== "string" ||
    typeof source.updated_at !== "string" ||
    typeof revision !== "string" ||
    !/^[a-f0-9]{64}$/.test(revision) ||
    !Array.isArray(source.rows) ||
    !source.rows.every((row: unknown) => isStockWipRow(row, supportsBio))
  ) {
    throw invalid();
  }

  const rows: StockWipRow[] = source.rows;
  const sheet: StockWipSheet = {
    ...blankStockWipSheet(period),
    rows,
    created_at: source.created_at,
    updated_at: source.updated_at,
  };
  const codes = new Set(rows.map((row) => row.item.code_new.trim()));
  if (
    codes.size !== rows.length ||
    Object.keys(validateStockWipSheet(sheet)).length > 0
  ) {
    throw invalid();
  }
  return { sheet, revision };
}

function stockWipRequestUrl(period: StockWipPeriod): string {
  const params = new URLSearchParams({
    view: period.view,
    year_be: String(period.year_be),
  });
  if (period.view === "MONTH") params.set("month", String(period.month));
  return `${STOCK_API}?${params}`;
}

async function loadStockWip(
  period: StockWipPeriod,
  signal: AbortSignal,
): Promise<{
  snapshot: SavedSnapshot;
  liveStock: LiveStockState;
  registry: RegistryState | null;
}> {
  const [payload, registry] = await Promise.all([
    requestStockJson(stockWipRequestUrl(period), { signal }, false),
    // Registry failure must not discard a readable historical report.
    loadRegistry(signal).catch(() => null),
  ]);
  return {
    registry,
    snapshot: readSnapshot(payload, period, false),
    liveStock: readPeriodStock(
      payload.period_stock,
      stockWipPeriodKey(period),
      selectedMonthStart(period),
    ),
  };
}

function rowSignature(row: StockWipRow): string {
  return JSON.stringify([
    row.item.no,
    row.item.code_new,
    row.item.code_old,
    row.item.name,
    STOCK_WIP_SUMMARY_FIELDS.map((field) => row.summary[field]),
    [...row.daily]
      .sort((left, right) => left.date.localeCompare(right.date))
      .map((entry) => [
        entry.date,
        STOCK_WIP_MOVEMENT_FIELDS.map((field) => entry.values[field]),
      ]),
    [...(row.year_months ?? [])]
      .sort((left, right) => left.month - right.month)
      .map((entry) => [
        entry.month,
        STOCK_WIP_MOVEMENT_FIELDS.map((field) => entry.values[field]),
      ]),
  ]);
}

function rowsByCode(rows: readonly StockWipRow[]) {
  return new Map(rows.map((row) => [row.item.code_new, rowSignature(row)]));
}

function hasUniqueCodes(rows: readonly StockWipRow[]): boolean {
  return (
    new Set(rows.map((row) => row.item.code_new.trim())).size === rows.length
  );
}

function draftChanges(saved: StockWipSheet, draft: StockWipSheet) {
  if (
    saved.id !== draft.id ||
    stockWipPeriodKey(saved.period) !== stockWipPeriodKey(draft.period) ||
    !hasUniqueCodes(saved.rows) ||
    !hasUniqueCodes(draft.rows)
  ) {
    throw new StockWipApiError(INVALID_RESPONSE);
  }
  const previous = rowsByCode(saved.rows);
  const current = rowsByCode(draft.rows);
  return {
    changes: draft.rows.filter(
      (row) =>
        previous.get(row.item.code_new) !== current.get(row.item.code_new),
    ),
    // Compare complete snapshots, never a filtered table.
    deleted_refs: [...previous.keys()].filter((code) => !current.has(code)),
  };
}

async function saveStockWip(
  saved: SavedSnapshot,
  draft: StockWipSheet,
  confirmedDeletedRefs: readonly string[],
): Promise<SavedSnapshot> {
  const { changes, deleted_refs: deletedRefs } = draftChanges(
    saved.sheet,
    draft,
  );
  const confirmed = new Set(confirmedDeletedRefs);
  // A disappearance in the draft is not sufficient consent for a database delete.
  if (
    confirmed.size !== confirmedDeletedRefs.length ||
    confirmed.size !== deletedRefs.length ||
    deletedRefs.some((code) => !confirmed.has(code))
  ) {
    throw new StockWipApiError("กรุณายืนยันการลบสินค้า WIP ถาวรก่อนบันทึก");
  }
  if (changes.length === 0 && deletedRefs.length === 0) return saved;
  const body = JSON.stringify({
    action: "save_sheet",
    period: draft.period,
    expected_revision: saved.revision,
    changes,
    deleted_refs: deletedRefs,
    ...(deletedRefs.length > 0 ? { confirm_hard_delete: true } : {}),
  });
  if (
    changes.length + deletedRefs.length > MAX_CHANGED_ROWS ||
    new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES
  ) {
    throw new StockWipApiError(
      "ข้อมูลที่แก้ไขเกินขนาดที่รองรับ (2,000 รายการ หรือ 4 MiB) กรุณาลดจำนวนรายการก่อนบันทึก",
    );
  }
  const payload = await requestStockJson(
    STOCK_API,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-csrf-token": getCsrfToken(),
      },
      body,
    },
    true,
  );
  const snapshot = readSnapshot(payload, draft.period, true);
  if (deletedRefs.length > 0 && payload.deleted !== deletedRefs.length) {
    throw new StockWipApiError(UNCERTAIN_SAVE, true);
  }
  const expected = rowsByCode(draft.rows);
  const actual = rowsByCode(snapshot.sheet.rows);
  if (
    expected.size !== actual.size ||
    [...expected].some(([code, signature]) => actual.get(code) !== signature)
  ) {
    throw new StockWipApiError(UNCERTAIN_SAVE, true);
  }
  return snapshot;
}

function periodLabel(period: StockWipPeriod): string {
  if (period.view === "YEAR") {
    return `สรุปรายปี พ.ศ. ${period.year_be}`;
  }

  const calendarMonth = new Intl.DateTimeFormat("th-TH", {
    month: "long",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(period.year_be - 543, period.month - 1, 1)));

  return `${calendarMonth} พ.ศ. ${period.year_be}`;
}

function normalizeSearch(text: string): string {
  return text.trim().toLocaleLowerCase("th-TH");
}

function filterStockWipRows(
  rows: readonly StockWipRow[],
  filters: StockWipFilterValues,
): StockWipRow[] {
  const search = normalizeSearch(filters.search);

  return rows.filter((row) => {
    if (!search) {
      return true;
    }

    return [row.item.code_new, row.item.code_old ?? "", row.item.name].some(
      (value) => normalizeSearch(value).includes(search),
    );
  });
}

export function StockWipWorkspace() {
  const [initialFilters] = useState(defaultCurrentWipFilters);
  const [snapshot, setSnapshot] = useState<SavedSnapshot | null>(null);
  const [showSnapshot, setShowSnapshot] = useState(false);
  const [liveStock, setLiveStock] = useState<LiveStockState | null>(null);
  const [isRefreshingLiveStock, setIsRefreshingLiveStock] = useState(false);
  const [draft, setDraft] = useState<StockWipSheet>(() =>
    blankStockWipSheet(initialFilters.period),
  );
  const [filters, setFilters] = useState<StockWipFilterValues>(() =>
    copyFilters(initialFilters),
  );
  const [loadTarget, setLoadTarget] = useState<StockWipFilterValues | null>(
    () => copyFilters(initialFilters),
  );
  const [isSaving, setIsSaving] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [registryOpen, setRegistryOpen] = useState(false);
  const [registry, setRegistry] = useState<RegistryState | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [selectedDailyCode, setSelectedDailyCode] = useState<string | null>(
    null,
  );
  const [selectedMonthlyCode, setSelectedMonthlyCode] = useState<string | null>(
    null,
  );
  const [deleteCode, setDeleteCode] = useState<string | null>(null);
  const [pendingDeleteSave, setPendingDeleteSave] =
    useState<PendingWipDeleteSave | null>(null);
  const [pendingFilters, setPendingFilters] =
    useState<StockWipFilterValues | null>(null);
  const [errors, setErrors] = useState<StockWipValidationErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);

  const errorSummaryRef = useRef<HTMLDivElement>(null);
  const saveLock = useRef(false);
  const liveRefreshController = useRef<AbortController | null>(null);

  const savedSheet = snapshot?.sheet;
  const hasUnsavedChanges = Boolean(
    savedSheet &&
    JSON.stringify(draft.rows) !== JSON.stringify(savedSheet.rows),
  );
  const isLoading = loadTarget !== null;
  const liveStockUrl = stockWipRequestUrl(filters.period);
  const livePeriodKey = stockWipPeriodKey(filters.period);
  const liveMonthStart = selectedMonthStart(filters.period);
  const isBusy = isLoading || isSaving;
  const snapshotView =
    filters.period.view === "YEAR" ||
    liveStock?.status === "SNAPSHOT" ||
    showSnapshot ||
    hasUnsavedChanges;
  const canManageSnapshot =
    Boolean(snapshot) && !isBusy && !reloadRequired && !importOpen;
  const canEdit = canManageSnapshot && snapshotView;
  const canOpenRegistry =
    canManageSnapshot &&
    !hasUnsavedChanges &&
    !isRefreshingLiveStock &&
    Boolean(registry?.items.length);
  const earliestOpeningDate = registry?.items.reduce<string | undefined>(
    (earliest, item) =>
      !earliest || item.opening_date < earliest ? item.opening_date : earliest,
    undefined,
  );
  const readyStock = liveStock?.status === "READY" ? liveStock : null;
  const displayRows = useMemo(() => {
    if (snapshotView) return draft.rows;
    // A read-only refresh must keep the last verified rows visible.
    // A full period load still waits for the matching snapshot and ledger.
    if (!readyStock || !savedSheet || isLoading) return [];
    return buildPeriodTableRows(
      readyStock.balances,
      registry?.items ?? [],
      savedSheet.supports_bio_transfer,
    );
  }, [snapshotView, draft.rows, readyStock, savedSheet, registry, isLoading]);
  const visibleRows = useMemo(
    () => filterStockWipRows(displayRows, filters),
    [displayRows, filters],
  );
  const unallocatedMovements =
    readyStock?.balances.filter(
      (balance) =>
        /[1-9]/.test(balance.organic_movements.issued_as_product) ||
        /[1-9]/.test(balance.organic_movements.transferred_out) ||
        (!draft.supports_bio_transfer &&
          /[1-9]/.test(balance.registry_movements.transfer_bio)),
    ) ?? [];
  const selectedDailyRow =
    snapshotView && selectedDailyCode && draft.period.view === "MONTH"
      ? draft.rows.find((row) => row.item.code_new === selectedDailyCode)
      : undefined;
  const selectedMonthlyRow =
    selectedMonthlyCode && draft.period.view === "YEAR"
      ? draft.rows.find((row) => row.item.code_new === selectedMonthlyCode)
      : undefined;
  const deleteRow =
    deleteCode === null
      ? undefined
      : draft.rows.find((row) => row.item.code_new === deleteCode);
  const pendingDeletedRows = useMemo(() => {
    const codes = new Set(draft.rows.map((row) => row.item.code_new));
    return (
      savedSheet?.rows.filter((row) => !codes.has(row.item.code_new)) ?? []
    );
  }, [draft.rows, savedSheet]);
  const pendingDeleteCount = pendingDeletedRows.length;
  const editorDialogOpen =
    importOpen ||
    createOpen ||
    registryOpen ||
    Boolean(selectedDailyRow) ||
    Boolean(selectedMonthlyRow) ||
    Boolean(deleteRow) ||
    pendingFilters !== null;
  const dialogOpen = editorDialogOpen || pendingDeleteSave !== null;
  const errorCount = Object.keys(errors).length;

  // Live refresh is read-only. Never replace the editable snapshot, revision,
  // draft, filters, pending deletions or validation errors with this response.
  const refreshLiveStock = useCallback(async () => {
    if (isLoading || saveLock.current || liveRefreshController.current !== null)
      return;

    const controller = new AbortController();
    liveRefreshController.current = controller;
    setIsRefreshingLiveStock(true);

    try {
      const [payload, nextRegistry] = await Promise.all([
        requestStockJson(liveStockUrl, { signal: controller.signal }, false),
        loadRegistry(controller.signal).catch(() => null),
      ]);
      if (
        !controller.signal.aborted &&
        liveRefreshController.current === controller
      ) {
        setRegistry(nextRegistry);
        const next = readPeriodStock(
          payload.period_stock,
          livePeriodKey,
          liveMonthStart,
        );
        setLiveStock((current) =>
          next.status === "UNAVAILABLE" && current?.status === "SNAPSHOT"
            ? current
            : next,
        );
      }
    } catch {
      if (
        !controller.signal.aborted &&
        liveRefreshController.current === controller
      ) {
        setRegistry(null);
        // A failed refresh is not a verified balance or a reason to discard
        // the user's unrelated Excel draft.
        setLiveStock((current) =>
          current?.status === "SNAPSHOT" ? current : { status: "UNAVAILABLE" },
        );
      }
    } finally {
      if (liveRefreshController.current === controller) {
        liveRefreshController.current = null;
        setIsRefreshingLiveStock(false);
      }
    }
  }, [isLoading, liveStockUrl, livePeriodKey, liveMonthStart]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        void refreshLiveStock();
      }
    }

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
      // Do not allow a response from the previous period or an unmounted
      // workspace to update the current stock panel.
      liveRefreshController.current?.abort();
      liveRefreshController.current = null;
    };
  }, [refreshLiveStock]);

  function cancelLiveStockRefresh() {
    liveRefreshController.current?.abort();
    liveRefreshController.current = null;
    setIsRefreshingLiveStock(false);
  }

  useEffect(() => {
    if (errorCount > 0) {
      errorSummaryRef.current?.focus();
    }
  }, [errorCount]);

  useEffect(() => {
    if (!loadTarget) return;
    const controller = new AbortController();
    const target = loadTarget;

    async function load() {
      try {
        const next = await loadStockWip(target.period, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshot(next.snapshot);
        setRegistry(next.registry);
        setLiveStock(next.liveStock);
        setDraft(structuredClone(next.snapshot.sheet));
        setFilters(copyFilters(target));
        setErrors({});
        setReloadRequired(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        setLiveStock({ status: "UNAVAILABLE" });
        setRegistry(null);
        setNotice({
          tone: "error",
          title: "โหลดข้อมูลไม่สำเร็จ",
          text: error instanceof StockWipApiError ? error.message : LOAD_FAILED,
        });
      } finally {
        if (!controller.signal.aborted) {
          setIsRefreshingLiveStock(false);
          setLoadTarget(null);
        }
      }
    }

    void load();
    return () => controller.abort();
  }, [loadTarget]);

  useEffect(() => {
    if (!hasUnsavedChanges && !isSaving && !importOpen) return;
    function warnBeforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", warnBeforeUnload);
    return () => window.removeEventListener("beforeunload", warnBeforeUnload);
  }, [hasUnsavedChanges, isSaving, importOpen]);

  function openPeriod(nextFilters: StockWipFilterValues) {
    if (isBusy || saveLock.current || importOpen) return;
    // Keep the current draft until the requested period loads successfully.
    cancelLiveStockRefresh();
    if (stockWipPeriodKey(nextFilters.period) !== livePeriodKey)
      setShowSnapshot(false);
    setCreateOpen(false);
    setRegistryOpen(false);
    setSelectedDailyCode(null);
    setSelectedMonthlyCode(null);
    setDeleteCode(null);
    setPendingDeleteSave(null);
    setNotice(null);
    setLoadTarget(copyFilters(nextFilters));
  }

  function handleReload() {
    if (isBusy || saveLock.current || dialogOpen) return;
    if (hasUnsavedChanges) {
      setPendingFilters(copyFilters(filters));
      return;
    }
    openPeriod(filters);
  }

  function handleFiltersChange(nextFilters: StockWipFilterValues) {
    if (isBusy || saveLock.current || dialogOpen) return;
    const currentKey = stockWipPeriodKey(filters.period);
    const nextKey = stockWipPeriodKey(nextFilters.period);

    if (currentKey === nextKey) {
      setFilters(copyFilters(nextFilters));
      setSelectedDailyCode(null);
      setSelectedMonthlyCode(null);
      return;
    }

    if (hasUnsavedChanges) {
      setPendingFilters(copyFilters(nextFilters));
      return;
    }

    openPeriod(nextFilters);
  }

  function openImportDialog() {
    if (
      !canManageSnapshot ||
      saveLock.current ||
      dialogOpen ||
      hasUnsavedChanges
    )
      return;
    setImportOpen(true);
    setNotice(null);
  }

  function invalidateImportedSnapshot() {
    // Never use a preview or its revision as the next editable snapshot.
    cancelLiveStockRefresh();
    setSnapshot(null);
    setReloadRequired(true);
    setErrors({});
    setLoadTarget(copyFilters(filters));
  }

  function handleImported(result: StockWipFfImportResult) {
    invalidateImportedSnapshot();
    setNotice({
      tone: "success",
      title: "นำเข้า Excel สำเร็จ",
      text: `นำเข้า ${result.totals.sheet_count.toLocaleString("th-TH")} ชีต · เพิ่ม ${result.totals.inserted.toLocaleString("th-TH")} รายการ · อัปเดต ${result.totals.updated.toLocaleString("th-TH")} รายการ · เหมือนเดิม ${result.totals.unchanged.toLocaleString("th-TH")} รายการ`,
    });
  }

  function handleImportReloadRequired(message: string) {
    invalidateImportedSnapshot();
    setNotice({
      tone: "error",
      title: "กรุณาตรวจสอบผลการนำเข้า",
      text: message,
    });
  }

  function openRegistryForm() {
    if (!canOpenRegistry || saveLock.current || dialogOpen) return;
    setNotice(null);
    setRegistryOpen(true);
  }

  async function handleRegistryCreate(
    input: RegistryCreateCommandInput,
  ): Promise<void> {
    if (
      !registryOpen ||
      !canOpenRegistry ||
      saveLock.current ||
      !registry?.canCreate
    ) {
      throw new StockWipApiError(
        "ระบบยังไม่พร้อมบันทึกทะเบียน WIP จริง กรุณาตรวจสอบและโหลดข้อมูลใหม่",
      );
    }
    if (
      registry.items.some(
        (item) => item.code_new.toUpperCase() === input.code_new.toUpperCase(),
      )
    ) {
      throw new StockWipApiError("รหัสสินค้านี้มีอยู่ในทะเบียน WIP จริงแล้ว");
    }
    saveLock.current = true;
    cancelLiveStockRefresh();
    setIsSaving(true);
    setNotice(null);
    try {
      const created = await createRegistryItem(input);
      if (
        registry.items.some(
          (item) =>
            item.stock_item_id === created.stock_item_id ||
            item.wip_item_id === created.wip_item_id,
        )
      ) {
        throw new StockWipApiError(UNCERTAIN_SAVE, true);
      }
      // Commit succeeded; reload the selected period. Never write a live item
      // into an Excel draft or retry the create if the subsequent read fails.
      setRegistryOpen(false);
      setRegistry(null);
      setReloadRequired(true);
      setLoadTarget(copyFilters({ ...filters, search: "" }));
      if (filters.period.view === "MONTH" && !snapshotView)
        setShowSnapshot(false);
      setNotice({
        tone: "success",
        title: "บันทึกทะเบียน WIP สำเร็จ",
        text: `เพิ่ม ${created.code_new} ${created.name} แล้ว ระบบจะโหลดทะเบียนและยอดจริงใหม่ตามงวดที่เลือก`,
      });
    } catch (error) {
      if (!(error instanceof StockWipApiError) || error.reloadRequired) {
        setRegistry(null);
        setReloadRequired(true);
      }
      throw error;
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  }

  function openCreateForm() {
    if (
      !canEdit ||
      saveLock.current ||
      dialogOpen ||
      draft.period.view !== "MONTH"
    ) {
      return;
    }

    setSelectedDailyCode(null);
    setCreateOpen(true);
  }

  function handleCreate(input: StockWipCreateInput) {
    if (
      !canEdit ||
      saveLock.current ||
      !createOpen ||
      draft.period.view !== "MONTH"
    ) {
      return false;
    }
    // Removing and re-creating the same saved code in one batch is ambiguous:
    // the API identifies an existing row by Code New and preserves its item.
    // Require the pending deletion to be saved or discarded first.
    const code = input.code_new.trim();
    if (
      savedSheet?.rows.some((row) => row.item.code_new.trim() === code) &&
      !draft.rows.some((row) => row.item.code_new.trim() === code)
    ) {
      setNotice({
        tone: "error",
        text: `รหัส ${code} อยู่ในรายการรอลบ กรุณาบันทึกการลบหรือยกเลิกการแก้ไขก่อนเพิ่มรหัสเดิม`,
      });
      return false;
    }
    // Validate synchronously so the form can display creation errors.
    // The saved sheet remains unchanged until the user presses Save.
    const nextDraft = addStockWipRow(draft, input);

    setDraft(nextDraft);
    setFilters((current) => ({ ...current, search: "" }));
    setSelectedDailyCode(null);
    setErrors({});
    setNotice({
      tone: "info",
      title: "เพิ่มรายการ WIP ลงฉบับร่างแล้ว",
      text: "เพิ่มรายการ WIP แล้ว กรุณากดบันทึกข้อมูลจากหน้าหลักเพื่อเก็บการแก้ไขลงฐานข้อมูล",
    });
  }

  function handleSummaryChange(
    codeNew: string,
    field: StockWipSummaryField,
    value: string,
  ) {
    if (!canEdit || saveLock.current || dialogOpen) return;
    setDraft((current) =>
      updateStockWipSummary(current, codeNew, field, value),
    );
    setErrors({});
    setNotice(null);
  }

  function handleDailyChange(
    codeNew: string,
    date: string,
    field: StockWipMovementField,
    value: string,
  ) {
    if (
      !canEdit ||
      saveLock.current ||
      selectedDailyCode !== codeNew ||
      draft.period.view !== "MONTH" ||
      pendingDeleteSave !== null
    )
      return;
    setDraft((current) =>
      updateStockWipDaily(current, codeNew, date, field, value),
    );
    setErrors({});
    setNotice(null);
  }

  function openDeleteWip(row: StockWipRow) {
    if (!canEdit || saveLock.current || dialogOpen) return;
    if (draft.rows.some((entry) => entry.item.code_new === row.item.code_new)) {
      setDeleteCode(row.item.code_new);
    }
  }

  function confirmDeleteWip() {
    if (!deleteRow || !canEdit || saveLock.current) return;
    const code = deleteRow.item.code_new;
    const wasSaved = savedSheet?.rows.some((row) => row.item.code_new === code);
    setDraft((current) => ({
      ...current,
      rows: current.rows.filter((row) => row.item.code_new !== code),
    }));
    setDeleteCode(null);
    setSelectedDailyCode(null);
    setErrors({});
    setNotice({
      tone: "info",
      title: "นำสินค้า WIP ออกจากฉบับร่างแล้ว",
      text: wasSaved
        ? `รหัส ${code} รอลบถาวรเฉพาะงวดนี้ กรุณากดบันทึกข้อมูลเพื่อยืนยันการลบ`
        : `นำรหัส ${code} ที่ยังไม่ได้บันทึกออกแล้ว ไม่มีการเขียนข้อมูลลงฐานข้อมูล`,
    });
  }

  function handleDiscard() {
    if (isBusy || saveLock.current || dialogOpen) return;
    if (!savedSheet) {
      setNotice({
        tone: "error",
        text: "ไม่พบข้อมูลที่บันทึกไว้สำหรับช่วงเวลานี้",
      });
      return;
    }

    setDraft(structuredClone(savedSheet));
    setSelectedDailyCode(null);
    setSelectedMonthlyCode(null);
    setCreateOpen(false);
    setDeleteCode(null);
    setPendingDeleteSave(null);
    setErrors({});
    setNotice({
      tone: "info",
      text: reloadRequired
        ? "ยกเลิกฉบับร่างแล้ว กรุณาโหลดข้อมูลล่าสุดจากฐานข้อมูลก่อนแก้ไขอีกครั้ง"
        : "ยกเลิกการแก้ไขแล้ว ข้อมูลกลับไปเป็นค่าที่โหลดหรือบันทึกไว้ล่าสุด",
    });
  }

  async function handleSave(confirmation?: PendingWipDeleteSave) {
    if (
      !canEdit ||
      saveLock.current ||
      !snapshot ||
      !hasUnsavedChanges ||
      editorDialogOpen
    )
      return;
    if (confirmation) {
      if (
        confirmation !== pendingDeleteSave ||
        confirmation.snapshot !== snapshot ||
        confirmation.draft !== draft
      ) {
        return;
      }
    } else if (pendingDeleteSave !== null) {
      return;
    }
    const nextErrors = validateStockWipSheet(draft);
    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      setNotice({
        tone: "error",
        text: "ยังบันทึกไม่ได้ กรุณาแก้ไขช่องตัวเลขที่ไม่ถูกต้องก่อน",
      });
      return;
    }
    if (pendingDeleteCount > 0 && !confirmation) {
      setPendingDeleteSave({
        snapshot,
        draft,
        rows: pendingDeletedRows,
      });
      return;
    }
    const confirmedDeletedRefs =
      confirmation?.rows.map((row) => row.item.code_new) ?? [];
    saveLock.current = true;
    setIsSaving(true);
    setPendingDeleteSave(null);
    setNotice(null);
    try {
      const saved = await saveStockWip(snapshot, draft, confirmedDeletedRefs);
      setSnapshot(saved);
      setDraft(structuredClone(saved.sheet));
      setErrors({});
      setNotice({
        tone: "success",
        text:
          pendingDeleteCount > 0
            ? `บันทึกข้อมูลเรียบร้อยแล้ว รวมการลบสินค้า WIP ถาวร ${pendingDeleteCount.toLocaleString("th-TH")} รายการจากงวดนี้`
            : "บันทึกข้อมูล Stock WIP ลงฐานข้อมูลเรียบร้อยแล้ว",
      });
    } catch (error) {
      if (!(error instanceof StockWipApiError) || error.reloadRequired) {
        setReloadRequired(true);
      }
      setNotice({
        tone: "error",
        text:
          error instanceof StockWipApiError ? error.message : UNCERTAIN_SAVE,
      });
      // Keep the unsaved draft and original revision. Never retry automatically.
    } finally {
      saveLock.current = false;
      setIsSaving(false);
    }
  }

  function confirmPeriodChange() {
    if (isBusy || saveLock.current || !pendingFilters) {
      return;
    }

    openPeriod(pendingFilters);
    setPendingFilters(null);
  }

  // The live creation form is a separate view of this workspace, not a modal.
  // Keep the existing draft, filter, save and refresh state while it is open.
  if (registryOpen) {
    return (
      <StockWipRegistryCreateForm
        open={registryOpen}
        onOpenChange={(open) => {
          if (!open && !saveLock.current) setRegistryOpen(false);
          else if (open) openRegistryForm();
        }}
        onCreate={handleRegistryCreate}
        onCreateWithMovements={handleRegistryCreate}
        existingCodes={registry?.items.map((item) => item.code_new) ?? []}
        earliestOpeningDate={earliestOpeningDate}
        disabled={
          isBusy || isRefreshingLiveStock || reloadRequired || !registry
        }
        submitDisabled={!registry?.canCreate}
      />
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Stock WIP FF"
        description="ยอดสต๊อก WIP ตามช่วงเวลาที่เลือกจากฐานข้อมูล"
        actions={
          <>
            <Button
              type="button"
              variant="outline"
              onClick={openImportDialog}
              disabled={!canManageSnapshot || dialogOpen || hasUnsavedChanges}
              title={
                hasUnsavedChanges
                  ? "กรุณาบันทึกหรือยกเลิกฉบับร่างก่อนนำเข้า Excel"
                  : "นำเข้า Excel สต็อก WIP FF"
              }
            >
              <FileSpreadsheet className="size-4" aria-hidden="true" />
              นำเข้า Excel
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={openRegistryForm}
              disabled={!canOpenRegistry || dialogOpen}
              title={
                registry?.canCreate
                  ? "เพิ่มทะเบียนสินค้า WIP จริง"
                  : "เปิดดูฟอร์มได้ แต่ยังไม่เปิดบันทึกทะเบียนจริง"
              }
            >
              <Plus className="size-4" aria-hidden="true" />
              เพิ่มรายการ WIP
            </Button>
            {snapshotView && draft.period.view === "MONTH" && (
              <Button
                type="button"
                variant="outline"
                onClick={openCreateForm}
                disabled={!canEdit || dialogOpen}
                title="เพิ่มรายการ Excel"
              >
                <Plus className="size-4" aria-hidden="true" />
                เพิ่มรายการ Excel
              </Button>
            )}
          </>
        }
      />

      <fieldset
        disabled={isBusy || dialogOpen}
        className="min-w-0 border-0 p-0"
      >
        <StockWipFilters
          value={filters}
          onChange={handleFiltersChange}
          onReset={() => handleFiltersChange(defaultCurrentWipFilters())}
        />
      </fieldset>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0 space-y-1">
          <p className="text-sm font-semibold text-foreground">
            {periodLabel(filters.period)}
          </p>
          <p className="text-xs text-muted-foreground">
            {!snapshotView ? (
              "รายการเคลื่อนไหว Stock จากฐานข้อมูล · แก้ไขผ่านหน้ารับ-จ่าย WIP"
            ) : snapshot ? (
              <>
                {draft.source_sheet_name} · Excel เดิม · แสดง{" "}
                {visibleRows.length.toLocaleString("th-TH")} จาก{" "}
                {draft.rows.length.toLocaleString("th-TH")} รายการ
              </>
            ) : (
              "ยังไม่มีข้อมูลที่โหลดสำเร็จ"
            )}
          </p>
          <p className="text-xs text-muted-foreground">
            {loadTarget
              ? `กำลังโหลด ${periodLabel(loadTarget.period)} ...`
              : !snapshotView
                ? isRefreshingLiveStock
                  ? readyStock
                    ? "กำลังอัปเดตยอดตามงวด... (แสดงยอดล่าสุดที่โหลดสำเร็จ)"
                    : "กำลังอัปเดตยอดตามงวด..."
                  : "ข้อมูลตามงวดที่เลือก"
                : isSaving
                  ? "กำลังบันทึกข้อมูล..."
                  : reloadRequired
                    ? "กรุณาโหลดข้อมูลล่าสุดก่อนแก้ไขหรือบันทึกอีกครั้ง"
                    : !snapshot
                      ? "ยังไม่ได้โหลดข้อมูลจากฐานข้อมูล"
                      : hasUnsavedChanges
                        ? "มีการแก้ไขที่ยังไม่ได้บันทึก"
                        : "ข้อมูลตรงกับฉบับที่โหลดหรือบันทึกไว้ล่าสุด"}
          </p>
          {pendingDeleteCount > 0 && (
            <p className="text-xs font-medium text-danger">
              รอลบถาวร {pendingDeleteCount.toLocaleString("th-TH")} รายการ ·
              ต้องกดบันทึกข้อมูล
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {filters.period.view === "MONTH" &&
            liveStock?.status !== "SNAPSHOT" && (
              <Button
                type="button"
                variant="outline"
                disabled={
                  isBusy || dialogOpen || hasUnsavedChanges || !snapshot
                }
                onClick={() => {
                  if (snapshotView) {
                    setShowSnapshot(false);
                    void refreshLiveStock();
                  } else {
                    setShowSnapshot(true);
                    handleReload();
                  }
                }}
              >
                {snapshotView ? "ดูยอดจริง" : "ดูข้อมูล Excel เดิม"}
              </Button>
            )}
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (reloadRequired || snapshotView || !snapshot) handleReload();
              else void refreshLiveStock();
            }}
            disabled={
              isBusy || dialogOpen || (!snapshotView && isRefreshingLiveStock)
            }
          >
            <RefreshCw
              className={
                !snapshotView && isRefreshingLiveStock
                  ? "size-4 animate-spin"
                  : "size-4"
              }
              aria-hidden="true"
            />
            โหลดข้อมูลใหม่
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={handleDiscard}
            disabled={
              !snapshotView || isBusy || dialogOpen || !hasUnsavedChanges
            }
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            ยกเลิกการแก้ไข
          </Button>
          <Button
            type="button"
            onClick={() => {
              void handleSave();
            }}
            disabled={!canEdit || dialogOpen || !hasUnsavedChanges}
          >
            <Save className="size-4" aria-hidden="true" />
            {isSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
          </Button>
        </div>
      </div>

      {!snapshotView &&
        !isLoading &&
        !isRefreshingLiveStock &&
        liveStock?.status === "UNAVAILABLE" && (
          <Alert variant="destructive">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>{"ยังอ่านยอด Stock WIP จริงไม่ได้"}</AlertTitle>
            <AlertDescription>
              {
                "กรุณาตรวจสอบ API และ Stock Service ว่าเป็นฉบับล่าสุด แล้วโหลดข้อมูลใหม่"
              }
            </AlertDescription>
          </Alert>
        )}

      {!isLoading && snapshot && !registry && (
        <Alert>
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>ยังอ่านทะเบียน WIP จริงไม่ได้</AlertTitle>
          <AlertDescription>
            กรุณาโหลดข้อมูลใหม่ก่อนเพิ่มทะเบียน ข้อมูล Excel
            เดิมยังใช้งานแยกกันได้
          </AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert variant={notice.tone === "error" ? "destructive" : "default"}>
          {notice.tone === "success" ? (
            <CheckCircle2 className="size-4" aria-hidden="true" />
          ) : (
            <AlertTriangle className="size-4" aria-hidden="true" />
          )}
          <AlertTitle>
            {notice.title ??
              (notice.tone === "success"
                ? "บันทึกสำเร็จ"
                : notice.tone === "error"
                  ? "ต้องตรวจสอบข้อมูล"
                  : "ยกเลิกการแก้ไขแล้ว")}
          </AlertTitle>
          <AlertDescription>{notice.text}</AlertDescription>
        </Alert>
      )}

      {errorCount > 0 && (
        <div ref={errorSummaryRef} tabIndex={-1}>
          <Alert variant="destructive">
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>
              พบข้อมูลที่ไม่ผ่านการตรวจสอบ {errorCount} ช่อง
            </AlertTitle>
            <AlertDescription>
              ตรวจสอบช่องที่มีสีเตือนในตารางหลักหรือรายละเอียดรายวัน
              แล้วบันทึกใหม่
            </AlertDescription>
          </Alert>
        </div>
      )}

      {snapshot && (
        <>
          {snapshotView ? (
            <StockWipSummary rows={visibleRows} />
          ) : (
            <div
              className="space-y-1"
              role="status"
              aria-busy={isLoading || isRefreshingLiveStock}
            >
              {readyStock && !isLoading && (
                <>
                  {unallocatedMovements.map((balance) => (
                    <p
                      key={balance.wip_item_id}
                      className="text-xs text-muted-foreground"
                    >
                      {balance.code_new} {" · ใบรับ-จ่าย WIP: จ่ายสินค้า "}
                      {formatLiveStockAmount(
                        balance.organic_movements.issued_as_product,
                      )}
                      {" · โอนรวม "}
                      {formatLiveStockAmount(
                        balance.organic_movements.transferred_out,
                      )}{" "}
                      {balance.unit}
                      {!draft.supports_bio_transfer &&
                        /[1-9]/.test(
                          balance.registry_movements.transfer_bio,
                        ) && (
                          <>
                            {" · BIO (ไม่มีคอลัมน์ในงวดนี้) "}
                            {formatLiveStockAmount(
                              balance.registry_movements.transfer_bio,
                            )}{" "}
                            {balance.unit}
                          </>
                        )}
                      {" (หักจากยอดคงเหลือแล้ว ไม่นับซ้ำในช่องด้านล่าง)"}
                    </p>
                  ))}
                  <p className="text-xs text-muted-foreground">
                    {
                      "ยอดจริงสรุปตามงวด · API ยังไม่ส่งรายละเอียดยอดจริงแยกรายวัน · ดูรายวัน Excel ได้ในโหมด Excel เดิม"
                    }
                  </p>
                </>
              )}
            </div>
          )}
          {(snapshotView || (readyStock && !isLoading)) && (
            <StockWipTable
              rows={visibleRows}
              totalRows={snapshotView ? draft.rows : []}
              supportsBioTransfer={draft.supports_bio_transfer}
              onChange={handleSummaryChange}
              onViewDaily={
                snapshotView && draft.period.view === "MONTH"
                  ? (row) => {
                      if (!isBusy && !saveLock.current && !dialogOpen) {
                        setSelectedDailyCode(row.item.code_new);
                      }
                    }
                  : undefined
              }
              onViewMonthly={
                draft.period.view === "YEAR"
                  ? (row) => {
                      if (!isBusy && !saveLock.current && !dialogOpen) {
                        setSelectedMonthlyCode(row.item.code_new);
                      }
                    }
                  : undefined
              }
              onDelete={openDeleteWip}
              disabled={!canEdit || dialogOpen}
            />
          )}
        </>
      )}

      <StockWipFfImportDialog
        open={importOpen}
        onOpenChange={setImportOpen}
        onImported={handleImported}
        onReloadRequired={handleImportReloadRequired}
      />

      {snapshotView && draft.period.view === "MONTH" && (
        <StockWipFfCreateForm
          key={draft.id}
          open={createOpen}
          period={draft.period}
          onOpenChange={(open) => {
            if (!open) setCreateOpen(false);
            else openCreateForm();
          }}
          onCreate={handleCreate}
          disabled={!canEdit}
        />
      )}

      <Dialog
        open={Boolean(selectedDailyRow)}
        onOpenChange={(open) => {
          if (!open) {
            setSelectedDailyCode(null);
          }
        }}
      >
        <DialogContent
          showCloseButton={false}
          className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-none overflow-y-auto p-2 sm:max-w-[calc(100vw-3rem)] sm:p-4 2xl:max-w-360"
        >
          {selectedDailyRow && (
            <>
              <DialogTitle className="sr-only">
                ข้อมูลรายวันของ {selectedDailyRow.item.name}
              </DialogTitle>
              <DialogDescription className="sr-only">
                ดูและแก้ไขยอดเคลื่อนไหวรายวัน โดยต้องกดบันทึกข้อมูลจากหน้า Stock
                WIP หลัก
              </DialogDescription>
              <StockWipDailyDetail
                sheet={draft}
                row={selectedDailyRow}
                onChange={handleDailyChange}
                onClose={() => setSelectedDailyCode(null)}
                disabled={!canEdit}
              />
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(selectedMonthlyRow)}
        onOpenChange={(open) => {
          if (!open) setSelectedMonthlyCode(null);
        }}
      >
        {selectedMonthlyRow && draft.period.view === "YEAR" && (
          <StockWipMonthlyDetail
            period={draft.period}
            sourceSheetName={draft.source_sheet_name}
            row={selectedMonthlyRow}
          />
        )}
      </Dialog>

      <AlertDialog
        open={pendingDeleteSave !== null}
        onOpenChange={(open) => {
          if (!open && !saveLock.current) setPendingDeleteSave(null);
        }}
      >
        <AlertDialogContent className="max-h-[calc(100dvh-2rem)] overflow-y-auto">
          <AlertDialogHeader>
            <AlertDialogTitle>
              ยืนยันบันทึกและลบสินค้า WIP ถาวร
            </AlertDialogTitle>
            <AlertDialogDescription>
              ระบบจะลบทะเบียนสินค้า WIP ยอดสรุป
              และรายละเอียดการเคลื่อนไหวของรายการด้านล่างออกจากฐานข้อมูลในงวดที่เลือก
              พร้อมบันทึกการเพิ่มและแก้ไขทั้งหมด
              การลบที่บันทึกสำเร็จแล้วไม่สามารถเรียกคืนจากหน้านี้ได้
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 rounded-lg border bg-muted/25 p-3 text-sm">
            <p className="font-medium">
              {periodLabel(pendingDeleteSave?.draft.period ?? draft.period)} (
              {(pendingDeleteSave?.rows.length ?? 0).toLocaleString("th-TH")}{" "}
              รายการ)
            </p>
            <ul className="max-h-48 space-y-2 overflow-y-auto">
              {pendingDeleteSave?.rows.map((row) => (
                <li
                  key={row.item.code_new}
                  className="wrap-break-word border-b pb-2 last:border-b-0 last:pb-0"
                >
                  <span className="font-medium">{row.item.code_new}</span>
                  {row.item.code_old && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      Code Old: {row.item.code_old}
                    </span>
                  )}
                  {row.item.name && (
                    <span className="ml-2 text-xs text-muted-foreground">
                      {row.item.name}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={isSaving}>
              กลับไปยังฉบับร่าง
            </AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={
                !canEdit ||
                pendingDeleteSave === null ||
                pendingDeleteSave.rows.length === 0
              }
              onClick={() => {
                if (pendingDeleteSave) void handleSave(pendingDeleteSave);
              }}
            >
              <Trash2 className="size-4" aria-hidden="true" />
              บันทึกและลบถาวร
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog
        open={pendingFilters !== null}
        onOpenChange={(open) => {
          if (!open) {
            setPendingFilters(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>มีข้อมูลที่ยังไม่ได้บันทึก</AlertDialogTitle>
            <AlertDialogDescription>
              การโหลดข้อมูลใหม่หรือเปลี่ยนช่วงเวลาจะทิ้งฉบับร่างปัจจุบัน
              เมื่อโหลดข้อมูลสำเร็จ หากต้องการเก็บการแก้ไข กรุณากลับไปบันทึกก่อน
              (หากระบบยังอนุญาตให้บันทึก)
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>กลับไปตรวจสอบฉบับร่าง</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={confirmPeriodChange}
            >
              ทิ้งการแก้ไขและโหลดข้อมูล
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog
        open={deleteRow !== undefined}
        onOpenChange={(open) => {
          if (!open) setDeleteCode(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>นำสินค้า WIP ออกจากฉบับร่าง</AlertDialogTitle>
            <AlertDialogDescription>
              ต้องการนำสินค้า WIP ออกจากฉบับร่างของ {periodLabel(draft.period)}{" "}
              หรือไม่? หากเคยบันทึกไว้แล้ว
              ระบบจะลบถาวรเมื่อยืนยันบันทึกจากหน้าหลักเท่านั้น
              สามารถยกเลิกการแก้ไขเพื่อคืนข้อมูลได้ก่อนบันทึก
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteRow && (
            <div className="space-y-1 rounded-lg border bg-muted/30 p-3 text-sm">
              <p className="font-semibold">รหัส {deleteRow.item.code_new}</p>
              {deleteRow.item.code_old && (
                <p className="text-xs text-muted-foreground">
                  Code Old: {deleteRow.item.code_old}
                </p>
              )}
              {deleteRow.item.name && (
                <p className="text-muted-foreground">{deleteRow.item.name}</p>
              )}
              <p className="text-xs text-muted-foreground">
                ลำดับ {deleteRow.item.no} · {periodLabel(draft.period)}
              </p>
            </div>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={!canEdit}
              onClick={confirmDeleteWip}
            >
              นำออกจากฉบับร่าง
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
