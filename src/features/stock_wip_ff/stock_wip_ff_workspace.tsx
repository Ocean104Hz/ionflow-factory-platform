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
import {
  StockWipTable,
  type StockWipRemark,
} from "./stock_wip_ff_table";

/**
 * The Workspace owns the editable draft. Save and confirmed imports write to the database.
 * Daily, monthly and annual values are independent snapshots.
 * The default view is the server-combined read-only report. Only an explicit
 * Excel source editor can change the original snapshot draft.
 */

const STOCK_API = "/api/stock/wip-ff";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_CHANGED_ROWS = 2000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;
// Coalesce focus/visibility events; explicit reloads and committed writes
// must still be able to request fresh data immediately.
const AUTO_REFRESH_INTERVAL_MS = 30_000;
const REGISTRY_REFRESH_INTERVAL_MS = 30_000;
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** The API owns the historical/live join. These rows are never a save draft. */
const REPORT_REVIEW_REASONS = [
  "OPENING_REQUIRED",
  "LEDGER_UNAVAILABLE",
  "PERIOD_NOT_STARTED",
  "NO_LIVE_ITEM",
  "AMBIGUOUS_CODE",
  "IDENTITY_MISMATCH",
  "HISTORY_MISSING",
  "HISTORY_DETAILS_MISSING",
  "HISTORY_DETAILS_MISMATCH",
  "HISTORY_OPENING_MISSING",
  "HISTORY_BALANCE_INVALID",
  "CUTOVER_BALANCE_MISMATCH",
  "ACTIVATION_GAP",
] as const;

type ReportReviewReason = (typeof REPORT_REVIEW_REASONS)[number];
type ReportSource = "EXCEL" | "LIVE" | "COMBINED" | "EXCEL_REFERENCE" | "LIVE_PARTIAL";
type ReportStatus = "READY" | "REVIEW_REQUIRED" | "SETUP_REQUIRED" | "UNAVAILABLE" | "FUTURE" | "EMPTY";

type CombinedReportRow = Readonly<{
  row: StockWipRow;
  source: ReportSource;
  reviewReason: ReportReviewReason | null;
  sourcePeriodKey: string | null;
  wipItemId: string | null;
  unit: WipRegistryUnit | null;
  historicalThrough: string | null;
  liveFrom: string | null;
  unallocatedTransfer: string | null;
  unallocatedBio: string | null;
}>;

type CombinedReport = Readonly<{
  status: ReportStatus;
  periodKey: string;
  asOfDate: string;
  cutoverDate: string | null;
  supportsBioTransfer: boolean;
  totalsReady: boolean;
  rows: readonly CombinedReportRow[];
  remarks: ReadonlyMap<string, readonly StockWipRemark[]> | null;
}>;

type CombinedReportState = Readonly<{
  report: CombinedReport | null;
  error: string | null;
}>;

function isLiveStockAmount(value: unknown): value is string {
  return typeof value === "string" && /^\d+(?:\.\d+)?$/.test(value);
}

/** Verify exact decimal identities; never recalculate a report from Excel here. */
function sumLiveAmounts(amounts: readonly string[]): string {
  const scale = amounts.reduce(
    (max, amount) => Math.max(max, (amount.split(".")[1] ?? "").length),
    0,
  );
  const sum = amounts.reduce((total, amount) => {
    const [whole, fraction = ""] = amount.split(".");
    return total + BigInt(`${whole}${fraction.padEnd(scale, "0")}`);
  }, BigInt(0));
  if (scale === 0) return sum.toString();
  const digits = sum.toString().padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  return fraction ? `${whole}.${fraction}` : whole;
}

function isReportDate(value: unknown): value is string {
  return typeof value === "string" && isValidWipDate(value);
}

function reportPeriodStart(period: StockWipPeriod): string {
  const month = period.view === "YEAR" ? 1 : period.month;
  return `${period.year_be - 543}-${String(month).padStart(2, "0")}-01`;
}

function reportPeriodEnd(period: StockWipPeriod): string {
  return new Date(Date.UTC(period.year_be - 543, period.view === "YEAR" ? 12 : period.month, 0))
    .toISOString().slice(0, 10);
}

function isReportSource(value: unknown): value is ReportSource {
  return value === "EXCEL" || value === "LIVE" || value === "COMBINED" ||
    value === "EXCEL_REFERENCE" || value === "LIVE_PARTIAL";
}

function isReportStatus(value: unknown): value is ReportStatus {
  return value === "READY" || value === "REVIEW_REQUIRED" ||
    value === "SETUP_REQUIRED" || value === "UNAVAILABLE" ||
    value === "FUTURE" || value === "EMPTY";
}

function isReviewReason(value: unknown): value is ReportReviewReason {
  return REPORT_REVIEW_REASONS.some((reason) => reason === value);
}

/** An annual reference may come from the separate cutover-month snapshot. */
function reportSourcePeriod(
  key: unknown,
  selected: StockWipPeriod,
  cutover: string | null,
): StockWipPeriod | null {
  if (key === stockWipPeriodKey(selected)) return selected;
  if (selected.view !== "YEAR" || selected.year_be !== 2569 || !cutover ||
      cutover.slice(0, 4) !== String(selected.year_be - 543)) return null;
  const month = STOCK_WIP_MONTHS.find((value) => value === Number(cutover.slice(5, 7)));
  if (month === undefined) return null;
  const bridge: StockWipPeriod = { view: "MONTH", year_be: 2569, month };
  return key === stockWipPeriodKey(bridge) ? bridge : null;
}

type CombinedReportRowResult =
  | { ok: true; entry: CombinedReportRow }
  | { ok: false; field: string };

/** Validate each row against its actual source layout, not an invented unit. */
function readCombinedReportRow(
  raw: unknown,
  period: StockWipPeriod,
  cutover: string | null,
  through: string,
): CombinedReportRowResult {
  const invalid = (field: string): CombinedReportRowResult => ({
    ok: false,
    field,
  });
  if (!isRecord(raw)) return invalid("row");
  if (!isReportSource(raw.source)) return invalid("source");
  const {
    source,
    review_reason: reason,
    source_period_key: sourceKey,
    wip_item_id: itemId,
    unit,
    historical_through: historicalThrough,
    live_from: liveFrom,
    unallocated_transfer: transfer,
    unallocated_bio: bio,
  } = raw;
  const reference = source === "EXCEL_REFERENCE";
  const excel = source === "EXCEL" || reference;
  const partial = source === "LIVE_PARTIAL" || reference;
  if (partial ? !isReviewReason(reason) : reason !== null) {
    return invalid("review_reason");
  }
  if (reason !== null && !isReviewReason(reason)) {
    return invalid("review_reason");
  }
  const sourcePeriod = reportSourcePeriod(sourceKey, period, cutover);
  if (
    (excel
      ? !sourcePeriod
      : sourceKey !== null && sourceKey !== stockWipPeriodKey(period)) ||
    (source === "EXCEL" && sourceKey !== stockWipPeriodKey(period))
  ) {
    return invalid("source_period_key");
  }
  const rowPeriod = excel && sourcePeriod ? sourcePeriod : period;
  const row = raw.row;
  if (!isStockWipRow(row, stockWipSupportsBioTransfer(rowPeriod))) {
    return invalid("row (item/summary/daily/year_months)");
  }
  const errors = Object.keys(
    validateStockWipSheet({ ...blankStockWipSheet(rowPeriod), rows: [row] }),
  );
  if (errors.length > 0) return invalid(`row.${errors[0]}`);
  if (excel) {
    if (itemId !== null) return invalid("wip_item_id");
    if (unit !== null) return invalid("unit");
    if (historicalThrough !== null) return invalid("historical_through");
    if (liveFrom !== null) return invalid("live_from");
    if (transfer !== null) return invalid("unallocated_transfer");
    if (bio !== null) return invalid("unallocated_bio");
    if (typeof sourceKey !== "string") return invalid("source_period_key");
    return {
      ok: true,
      entry: {
        row,
        source,
        reviewReason: reason,
        sourcePeriodKey: sourceKey,
        wipItemId: null,
        unit: null,
        historicalThrough: null,
        liveFrom: null,
        unallocatedTransfer: null,
        unallocatedBio: null,
      },
    };
  }
  if (
    typeof itemId !== "string" ||
    !/^wip-(?:\d{2}|db-[1-9]\d{0,18})$/.test(itemId)
  ) {
    return invalid("wip_item_id");
  }
  if (unit !== "ลิตร" && unit !== "กก.") return invalid("unit");
  if (!cutover) return invalid("cutover_date");
  if (
    !isReportDate(liveFrom) ||
    liveFrom < cutover ||
    liveFrom < reportPeriodStart(period) ||
    liveFrom > through
  ) {
    return invalid("live_from");
  }
  if (!isLiveStockAmount(transfer)) return invalid("unallocated_transfer");
  if (!isLiveStockAmount(bio)) return invalid("unallocated_bio");
  if (sourceKey !== null && typeof sourceKey !== "string") {
    return invalid("source_period_key");
  }
  if (row.daily.length !== 0) return invalid("row.daily");
  if (row.year_months !== undefined && row.year_months.length !== 0) {
    return invalid("row.year_months");
  }
  if (source === "COMBINED") {
    if (sourceKey !== stockWipPeriodKey(period)) {
      return invalid("source_period_key");
    }
    if (liveFrom !== cutover) return invalid("live_from");
    if (
      !isReportDate(historicalThrough) ||
      historicalThrough < reportPeriodStart(period) ||
      new Date(Date.parse(`${historicalThrough}T00:00:00Z`) + 86400000)
        .toISOString()
        .slice(0, 10) !== liveFrom
    ) {
      return invalid("historical_through");
    }
  } else if (historicalThrough !== null) {
    return invalid("historical_through");
  }
  // Hidden quantities have already been deducted by the service. Verify
  // the existing balance identity exactly once, without changing a quantity.
  const summary = row.summary;
  const opening = summary.opening_balance;
  const received = summary.received;
  const closing = summary.closing_balance;
  if (!isLiveStockAmount(opening)) return invalid("row.summary.opening_balance");
  if (!isLiveStockAmount(received)) return invalid("row.summary.received");
  if (!isLiveStockAmount(closing)) return invalid("row.summary.closing_balance");
  const issues: string[] = [transfer, bio];
  for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
    if (field === "received") continue;
    const amount = summary[field];
    if (field === "transfer_bio" && !stockWipSupportsBioTransfer(period)) {
      if (amount !== null) return invalid(`row.summary.${field}`);
      continue;
    }
    if (!isLiveStockAmount(amount)) return invalid(`row.summary.${field}`);
    issues.push(amount);
  }
  if (stockWipSupportsBioTransfer(period) && sumLiveAmounts([bio]) !== "0") {
    return invalid("unallocated_bio");
  }
  if (sumLiveAmounts([opening, received]) !== sumLiveAmounts([closing, ...issues])) {
    return invalid("row.summary: ยอดรับ-จ่ายไม่ตรงกับยอดคงเหลือ");
  }
  return {
    ok: true,
    entry: {
      row,
      source,
      reviewReason: reason,
      sourcePeriodKey: sourceKey,
      wipItemId: itemId,
      unit,
      historicalThrough,
      liveFrom,
      unallocatedTransfer: transfer,
      unallocatedBio: bio,
    },
  };
}

/** Notes are independently checked. Missing notes never invalidate stock. */
function readCombinedRemarks(
  value: unknown,
  rows: readonly CombinedReportRow[],
  through: string,
): ReadonlyMap<string, readonly StockWipRemark[]> | null {
  if (!Array.isArray(value)) return null;
  const byId = new Map(
    rows
      .filter((entry) => entry.wipItemId !== null)
      .map((entry) => [entry.wipItemId, entry]),
  );
  const notes = new Map<string, StockWipRemark[]>();
  const seen = new Set<string>();
  const documentDates = new Map<string, string>();
  for (const raw of value as unknown[]) {
    if (
      !isRecord(raw) ||
      typeof raw.wip_item_id !== "string" ||
      typeof raw.document_id !== "string" ||
      !raw.document_id.trim() ||
      raw.document_id !== raw.document_id.trim() ||
      !isReportDate(raw.document_date) ||
      typeof raw.remark !== "string" ||
      !raw.remark.trim() ||
      raw.remark.length > 2000
    ) {
      return null;
    }
    const entry = byId.get(raw.wip_item_id);
    if (
      !entry ||
      !entry.liveFrom ||
      raw.document_date < entry.liveFrom ||
      raw.document_date > through
    ) {
      return null;
    }
    // A document may contain several items, but only one note per item.
    // The same document ID must always refer to the same document date.
    const documentId = raw.document_id;
    const date = raw.document_date;
    const knownDate = documentDates.get(documentId);
    if (knownDate !== undefined && knownDate !== date) return null;
    documentDates.set(documentId, date);
    const key = JSON.stringify([raw.wip_item_id, documentId]);
    if (seen.has(key)) return null;
    seen.add(key);
    const code = entry.row.item.code_new;
    const list = notes.get(code) ?? [];
    list.push({ documentId, date, text: raw.remark });
    notes.set(code, list);
  }
  // The report API supplies creation order for documents on the same date.
  // Stable sorting by date preserves that order without using UUID order.
  for (const list of notes.values()) {
    list.sort((left, right) => left.date.localeCompare(right.date));
  }
  return notes;
}

/** Never label a raw snapshot or an old period_stock response a combined report. */
function readCombinedReport(
  value: unknown,
  period: StockWipPeriod,
): CombinedReportState {
  const invalid = (detail: string): CombinedReportState => ({
    report: null,
    error: `รูปแบบรายงานรวมจาก API ไม่ถูกต้อง (${detail})`,
  });
  if (value === undefined) {
    return {
      report: null,
      error: "API ยังไม่ส่ง combined_report กรุณาใช้ route.ts ฉบับล่าสุด",
    };
  }
  if (!isRecord(value)) return invalid("combined_report");
  if (!isReportStatus(value.status)) return invalid("status");
  if (value.period_key !== stockWipPeriodKey(period)) return invalid("period_key");
  if (value.period_start !== reportPeriodStart(period)) return invalid("period_start");
  if (!isReportDate(value.as_of_date) || value.as_of_date > reportPeriodEnd(period)) {
    return invalid("as_of_date");
  }
  if (value.cutover_date !== null && !isReportDate(value.cutover_date)) {
    return invalid("cutover_date");
  }
  if (value.supports_bio_transfer !== stockWipSupportsBioTransfer(period)) {
    return invalid("supports_bio_transfer");
  }
  if (typeof value.totals_ready !== "boolean") return invalid("totals_ready");
  if (!Array.isArray(value.rows)) return invalid("rows");
  const { status, cutover_date: cutover, as_of_date: through } = value;
  const rows: CombinedReportRow[] = [];
  const codes = new Set<string>();
  const ids = new Set<string>();
  for (const [index, raw] of (value.rows as unknown[]).entries()) {
    const parsed = readCombinedReportRow(raw, period, cutover, through);
    if (!parsed.ok) {
      const code = isRecord(raw) && isRecord(raw.row) && isRecord(raw.row.item)
        ? raw.row.item.code_new
        : undefined;
      const identity = typeof code === "string" && code.trim()
        ? ` ${code.slice(0, 80)}`
        : "";
      return invalid(`แถว ${index + 1}${identity}: ${parsed.field}`);
    }
    const { entry } = parsed;
    const code = entry.row.item.code_new.trim();
    if (codes.has(code)) return invalid(`รหัสสินค้าซ้ำ ${code}`);
    if (entry.wipItemId !== null && ids.has(entry.wipItemId)) {
      return invalid(`wip_item_id ซ้ำ: ${code}`);
    }
    codes.add(code);
    if (entry.wipItemId !== null) ids.add(entry.wipItemId);
    rows.push(entry);
  }
  const complete =
    status === "READY" && rows.length > 0 && rows.every((entry) => entry.reviewReason === null);
  if (value.totals_ready !== complete) return invalid("totals_ready");
  if (status === "READY" && !complete) return invalid("status READY / rows");
  if ((status === "FUTURE" || status === "EMPTY") && rows.length !== 0) {
    return invalid(`status ${status} / rows`);
  }
  if (status === "FUTURE" && through >= reportPeriodStart(period)) {
    return invalid("status FUTURE / as_of_date");
  }
  if (
    (status === "READY" || status === "REVIEW_REQUIRED" || status === "EMPTY") &&
    through < reportPeriodStart(period)
  ) {
    return invalid(`status ${status} / as_of_date`);
  }
  if (
    (status === "SETUP_REQUIRED" || status === "UNAVAILABLE") &&
    rows.some((entry) => entry.source !== "EXCEL_REFERENCE")
  ) {
    return invalid(`status ${status} / source`);
  }
  if (
    status === "REVIEW_REQUIRED" &&
    rows.length > 0 &&
    rows.every((entry) => entry.reviewReason === null)
  ) {
    return invalid("status REVIEW_REQUIRED / review_reason");
  }
  if (rows.some((entry) => entry.source === "EXCEL" && (!cutover || reportPeriodEnd(period) >= cutover))) {
    return invalid("source EXCEL / cutover_date");
  }
  return {
    report: {
      status,
      periodKey: stockWipPeriodKey(period),
      asOfDate: through,
      cutoverDate: cutover,
      supportsBioTransfer: stockWipSupportsBioTransfer(period),
      totalsReady: value.totals_ready,
      rows,
      remarks: readCombinedRemarks(value.remarks, rows, through),
    },
    error: null,
  };
}

/** Keep the last verified rows on a failed refresh, with explicit stale status. */
function mergeCombinedReportRefresh(current: CombinedReportState, next: CombinedReportState): CombinedReportState {
  return next.report === null ? { report: current.report, error: next.error } : next;
}

type StockWipReportTotals = Readonly<{
  rows: readonly StockWipRow[];
  partial: boolean;
}>;

function combinedReportTotals(
  snapshotView: boolean,
  rows: readonly StockWipRow[],
  state: CombinedReportState,
  period: StockWipPeriod,
): StockWipReportTotals {
  if (snapshotView) return { rows, partial: false };

  const report = state.report;
  if (
    state.error !== null ||
    !report ||
    report.periodKey !== stockWipPeriodKey(period)
  ) {
    return { rows: [], partial: false };
  }
  if (report.status === "READY" && report.totalsReady) {
    return { rows, partial: false };
  }
  // Both monthly and annual review reports may display a clearly labelled
  // subtotal of verified rows. Never treat a subtotal as a complete period.
  if (report.status !== "REVIEW_REQUIRED") {
    return { rows: [], partial: false };
  }
  const verified = report.rows
    .filter(
      (entry) =>
        entry.reviewReason === null &&
        (entry.source === "EXCEL" ||
          entry.source === "LIVE" ||
          entry.source === "COMBINED"),
    )
    .map((entry) => entry.row);
  if (verified.length === 0 || verified.length >= report.rows.length) {
    return { rows: [], partial: false };
  }
  return { rows: verified, partial: true };
}

function reportStatusMessage(report: CombinedReport): string {
  switch (report.status) {
    case "REVIEW_REQUIRED": return "ข้อมูลช่วงรอยต่อหรือทะเบียนบางรายการยังไม่ครบ จึงยังไม่แสดง ST รวมทั้งงวด";
    case "SETUP_REQUIRED": return "ยังไม่ยืนยันวันเริ่มนับ Stock จริง แสดง Excel เพื่ออ้างอิงเท่านั้น";
    case "UNAVAILABLE": return "ยังอ่านรายงานรวมไม่ได้ ข้อมูล Excel ที่แสดงเป็นข้อมูลอ้างอิง ไม่ใช่ยอดจริง";
    case "FUTURE": return "ยังไม่ถึงช่วงเวลาที่เลือก";
    case "EMPTY": return "ไม่พบรายการในงวดที่เลือก";
    default: return "รายงานตามงวดจากข้อมูลย้อนหลังและ Stock จริงที่ตรวจสอบแล้ว";
  }
}

type RegistryState = {
  items: readonly WipRegistryItem[];
  canCreate: boolean;
};

type RegistryLoadResult = Readonly<{
  requestId: number;
  registry: RegistryState | null;
  loadedAt: number;
}>;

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
  combinedReport: CombinedReportState;
}> {
  const payload = await requestStockJson(
    stockWipRequestUrl(period),
    { signal },
    false,
  );
  return {
    snapshot: readSnapshot(payload, period, false),
    combinedReport: readCombinedReport(payload.combined_report, period),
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
  const [reportState, setReportState] = useState<CombinedReportState>({
    report: null, error: null,
  });
  const [isRefreshingReport, setIsRefreshingReport] = useState(false);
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
  // The registry is independent of the selected Excel period. A result
  // from an earlier request must never enable the live creation form.
  const [registryRequestId, setRegistryRequestId] = useState(0);
  const [registryResult, setRegistryResult] =
    useState<RegistryLoadResult | null>(null);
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
  const reportRefreshController = useRef<AbortController | null>(null);
  const lastReportLoadAt = useRef<number | null>(null);

  const savedSheet = snapshot?.sheet;
  const hasUnsavedChanges = useMemo(
    () => Boolean(
      savedSheet &&
      JSON.stringify(draft.rows) !== JSON.stringify(savedSheet.rows),
    ),
    [draft.rows, savedSheet],
  );
  const isLoadingRegistry = registryResult?.requestId !== registryRequestId;
  const registry = isLoadingRegistry ? null : registryResult?.registry ?? null;
  const isLoading = loadTarget !== null;
  const reportUrl = stockWipRequestUrl(filters.period);
  const reportPeriodKey = stockWipPeriodKey(filters.period);
  const isChangingPeriod =
    loadTarget !== null &&
    stockWipPeriodKey(loadTarget.period) !== reportPeriodKey;
  const reportPeriod = savedSheet?.period;
  const isBusy = isLoading || isSaving;
  // Viewing any month/year uses the combined report automatically. The
  // original Excel editor is an explicit write operation, not a data toggle.
  const snapshotView = showSnapshot || hasUnsavedChanges;
  const canManageSnapshot =
    Boolean(snapshot) && !isBusy && !reloadRequired && !importOpen;
  const canEdit = canManageSnapshot && snapshotView;
  const canOpenRegistry =
    canManageSnapshot &&
    !hasUnsavedChanges &&
    !isRefreshingReport &&
    reportState.error !== LOAD_FAILED &&
    !isLoadingRegistry &&
    Boolean(registry?.items.length);
  const earliestOpeningDate = registry?.items.reduce<string | undefined>(
    (earliest, item) =>
      !earliest || item.opening_date < earliest ? item.opening_date : earliest,
    undefined,
  );
  const report = reportState.report?.periodKey === reportPeriodKey ? reportState.report : null;
  const displayRows = useMemo(() => {
    // A same-period reload retains the last rendered rows. Never show a
    // previous period's rows under the new period label.
    if (isChangingPeriod) return [];
    if (snapshotView) return draft.rows;
    if (!report || !savedSheet) return [];
    return report.rows.map((entry) => entry.row);
  }, [snapshotView, draft.rows, report, savedSheet, isChangingPeriod]);
  const visibleRows = useMemo(
    () => filterStockWipRows(displayRows, filters),
    [displayRows, filters],
  );
  // During a full report reload (including after writes), retained rows are
  // display-only. Do not certify an old ST as the newly loaded total.
  const { rows: totalRows, partial: partialTotal } =
    !snapshotView && (isLoading || reloadRequired)
      ? { rows: [], partial: false }
      : combinedReportTotals(snapshotView, displayRows, reportState, filters.period);
  const selectedDailyRow =
    snapshotView && selectedDailyCode && draft.period.view === "MONTH"
      ? draft.rows.find((row) => row.item.code_new === selectedDailyCode)
      : undefined;
  const selectedMonthlyRow =
    snapshotView && selectedMonthlyCode && draft.period.view === "YEAR"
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

  // Load the global registry independently. Slow or failed registry reads
  // must not delay or discard an otherwise readable report.
  useEffect(() => {
    const controller = new AbortController();

    async function load() {
      const next = await loadRegistry(controller.signal).catch(() => null);
      if (!controller.signal.aborted) {
        setRegistryResult({
          requestId: registryRequestId,
          registry: next,
          loadedAt: Date.now(),
        });
      }
    }

    void load();
    return () => controller.abort();
  }, [registryRequestId]);

  const refreshRegistryIfNeeded = useCallback((force = false) => {
    if (isLoadingRegistry) return;
    if (
      !force &&
      registryResult &&
      Date.now() - registryResult.loadedAt < REGISTRY_REFRESH_INTERVAL_MS
    ) {
      return;
    }
    setRegistryRequestId((current) => current + 1);
  }, [isLoadingRegistry, registryResult]);

  // Report refresh is read-only. Never replace an original Excel draft or
  // its revision with a combined report, even if another editor saved changes.
  const refreshReport = useCallback(async (automatic = false) => {
    if (
      !reportPeriod ||
      snapshotView ||
      isLoading ||
      isSaving ||
      reloadRequired ||
      dialogOpen ||
      saveLock.current ||
      reportRefreshController.current !== null
    ) {
      return;
    }
    if (
      automatic &&
      lastReportLoadAt.current !== null &&
      Date.now() - lastReportLoadAt.current < AUTO_REFRESH_INTERVAL_MS
    ) {
      return;
    }

    const controller = new AbortController();
    reportRefreshController.current = controller;
    setIsRefreshingReport(true);
    // Manual reload bypasses the registry cooldown. Automatic refresh only
    // requests a registry read when needed; neither waits for that response.
    refreshRegistryIfNeeded(!automatic);

    try {
      const payload = await requestStockJson(
        reportUrl,
        { signal: controller.signal },
        false,
      );
      if (
        !controller.signal.aborted &&
        reportRefreshController.current === controller
      ) {
        const next = readCombinedReport(payload.combined_report, reportPeriod);
        setReportState((current) => mergeCombinedReportRefresh(current, next));
      }
    } catch {
      if (
        !controller.signal.aborted &&
        reportRefreshController.current === controller
      ) {
        setReportState((current) => mergeCombinedReportRefresh(current, {
          report: null, error: LOAD_FAILED,
        }));
      }
    } finally {
      if (reportRefreshController.current === controller) {
        lastReportLoadAt.current = Date.now();
        reportRefreshController.current = null;
        setIsRefreshingReport(false);
      }
    }
  }, [
    dialogOpen,
    isLoading,
    isSaving,
    refreshRegistryIfNeeded,
    reloadRequired,
    reportPeriod,
    reportUrl,
    snapshotView,
  ]);

  useEffect(() => {
    function refreshWhenVisible() {
      if (document.visibilityState === "visible") {
        void refreshReport(true);
      }
    }

    window.addEventListener("focus", refreshWhenVisible);
    document.addEventListener("visibilitychange", refreshWhenVisible);
    return () => {
      window.removeEventListener("focus", refreshWhenVisible);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [refreshReport]);

  // Listener dependencies may change while a registry read settles. Do not
  // abort an active report refresh just because those listeners are rebound.
  useEffect(() => {
    return () => {
      reportRefreshController.current?.abort();
      reportRefreshController.current = null;
    };
  }, []);

  function cancelReportRefresh() {
    reportRefreshController.current?.abort();
    reportRefreshController.current = null;
    setIsRefreshingReport(false);
  }

  useEffect(() => {
    if (errorCount > 0) {
      errorSummaryRef.current?.focus();
    }
  }, [errorCount]);

  useEffect(() => {
    if (!loadTarget) return;
    // A full-period load supersedes any read-only report refresh, even if
    // focus was received immediately before the load effect started.
    reportRefreshController.current?.abort();
    reportRefreshController.current = null;
    const controller = new AbortController();
    const target = loadTarget;

    async function load() {
      try {
        const next = await loadStockWip(target.period, controller.signal);
        if (controller.signal.aborted) return;
        setSnapshot(next.snapshot);
        setReportState((current) =>
          current.report?.periodKey === stockWipPeriodKey(target.period)
            ? mergeCombinedReportRefresh(current, next.combinedReport)
            : next.combinedReport,
        );
        setDraft(structuredClone(next.snapshot.sheet));
        setFilters(copyFilters(target));
        setErrors({});
        setReloadRequired(false);
      } catch (error) {
        if (controller.signal.aborted) return;
        setReportState((current) => mergeCombinedReportRefresh(current, {
          report: null, error: LOAD_FAILED,
        }));
        setReloadRequired(true);
        setNotice({
          tone: "error",
          title: "โหลดข้อมูลไม่สำเร็จ",
          text: error instanceof StockWipApiError ? error.message : LOAD_FAILED,
        });
      } finally {
        if (!controller.signal.aborted) {
          lastReportLoadAt.current = Date.now();
          setIsRefreshingReport(false);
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

  function openPeriod(
    nextFilters: StockWipFilterValues,
    forceRegistryRefresh = false,
  ) {
    if (isBusy || saveLock.current || importOpen) return;
    // Keep the current draft until the requested period loads successfully.
    cancelReportRefresh();
    refreshRegistryIfNeeded(forceRegistryRefresh);
    if (stockWipPeriodKey(nextFilters.period) !== reportPeriodKey)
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

  function handleReload(forceRegistryRefresh = true) {
    if (isBusy || saveLock.current || dialogOpen) return;
    if (hasUnsavedChanges) {
      setPendingFilters(copyFilters(filters));
      return;
    }
    openPeriod(filters, forceRegistryRefresh);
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
    cancelReportRefresh();
    setSnapshot(null);
    setShowSnapshot(false);
    setReloadRequired(true);
    setErrors({});
    refreshRegistryIfNeeded();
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
    cancelReportRefresh();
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
      // Force a fresh registry after this committed write, regardless of age.
      setRegistryRequestId((current) => current + 1);
      setReloadRequired(true);
      setLoadTarget(copyFilters({ ...filters, search: "" }));
      setShowSnapshot(false);
      setNotice({
        tone: "success",
        title: "บันทึกทะเบียน WIP สำเร็จ",
        text: `เพิ่ม ${created.code_new} ${created.name} แล้ว ระบบจะโหลดทะเบียนและยอดจริงใหม่ตามงวดที่เลือก`,
      });
    } catch (error) {
      if (!(error instanceof StockWipApiError) || error.reloadRequired) {
        // An uncertain write must disable creation until an explicit reload.
        setRegistryResult({
          requestId: registryRequestId,
          registry: null,
          loadedAt: Date.now(),
        });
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
    cancelReportRefresh();
    setIsSaving(true);
    setPendingDeleteSave(null);
    setNotice(null);
    try {
      const saved = await saveStockWip(snapshot, draft, confirmedDeletedRefs);
      setSnapshot(saved);
      setDraft(structuredClone(saved.sheet));
      setErrors({});
      // Re-read the server report after saving only the original Excel draft.
      setShowSnapshot(false);
      refreshRegistryIfNeeded();
      setLoadTarget(copyFilters(filters));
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

    openPeriod(
      pendingFilters,
      stockWipPeriodKey(pendingFilters.period) === reportPeriodKey,
    );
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
          isBusy || isRefreshingReport || reloadRequired || !registry
        }
        submitDisabled={!registry?.canCreate}
      />
    );
  }

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Stock WIP FF"
        description="รายงาน Stock WIP FF ต่อเนื่องจาก Excel เดิมและยอดจริงตามงวด"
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
                isLoadingRegistry
                  ? "กำลังโหลดทะเบียน WIP จริง"
                  : registry?.canCreate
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
              "รายงานรวมตามงวด · แก้ยอดจริงผ่านหน้ารับ-จ่าย WIP"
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
              ? `กำลังโหลด ${periodLabel(loadTarget.period)} ...${
                  snapshot && !isChangingPeriod && (snapshotView || report)
                    ? " (แสดงข้อมูลเดิมระหว่างโหลด)"
                    : ""
                }`
              : !snapshotView
                ? isRefreshingReport
                  ? report
                    ? "กำลังอัปเดตรายงาน... (แสดงข้อมูลล่าสุดที่โหลดสำเร็จ)"
                    : "กำลังอัปเดตรายงาน..."
                  : reportState.error
                    ? "ยังยืนยันข้อมูลล่าสุดไม่ได้"
                    : report?.status === "REVIEW_REQUIRED"
                      ? partialTotal
                        ? "ข้อมูลบางรายการยังไม่ครบ · ST รวมเฉพาะรายการที่ตรวจสอบแล้ว"
                        : "ข้อมูลบางรายการยังไม่ครบ · ยังไม่แสดง ST"
                      : "รายงานตามงวดที่เลือก"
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
          <Button
            type="button"
            variant="outline"
            disabled={!canManageSnapshot || dialogOpen || hasUnsavedChanges}
            onClick={() => {
              if (snapshotView) {
                setShowSnapshot(false);
                handleReload(false);
              } else {
                setShowSnapshot(true);
                handleReload(false);
              }
            }}
          >
            {snapshotView ? "กลับรายงานรวม" : "แก้ไข / ดูรายละเอียด Excel ต้นฉบับ"}
          </Button>
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              if (reloadRequired || snapshotView || !snapshot) handleReload();
              else void refreshReport();
            }}
            disabled={
              isBusy || dialogOpen || (!snapshotView && isRefreshingReport)
            }
          >
            <RefreshCw
              className={
                !snapshotView && isRefreshingReport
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

      {!snapshotView && !isLoading && reportState.error && (
        <Alert variant="destructive">
          <AlertTriangle className="size-4" aria-hidden="true" />
          <AlertTitle>ยังยืนยันรายงานรวมล่าสุดไม่ได้</AlertTitle>
          <AlertDescription>
            {reportState.error}
            {report && snapshot && " · แสดงรายงานที่โหลดสำเร็จครั้งก่อนโดยไม่รับรอง ST ล่าสุด"}
          </AlertDescription>
        </Alert>
      )}
      {!snapshotView &&
        !isLoading &&
        report &&
        report.status !== "READY" &&
        report.status !== "REVIEW_REQUIRED" && (
          <Alert
            variant={report.status === "UNAVAILABLE" ? "destructive" : "default"}
          >
            <AlertTriangle className="size-4" aria-hidden="true" />
            <AlertTitle>{reportStatusMessage(report)}</AlertTitle>
            <AlertDescription>
              {report.rows.length > 0
                ? "ข้อมูลที่แสดงยังไม่ใช่ยอดรวมที่ยืนยันแล้ว"
                : "ยังไม่มีรายงานสำหรับแสดงในช่วงนี้"}
            </AlertDescription>
          </Alert>
        )}

      {!isLoading && snapshot && !isLoadingRegistry && !registry && (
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

      {snapshot && !isChangingPeriod && (
        <>
          {snapshotView && <StockWipSummary rows={visibleRows} />}
          {(snapshotView || report) && (
            <StockWipTable
              rows={visibleRows}
              totalRows={totalRows}
              partialTotal={partialTotal}
              {...(snapshotView
                ? {}
                : {
                    remarks: report?.remarks ?? null,
                    reportRows: report?.rows ?? [],
                  })}
              supportsBioTransfer={
                snapshotView
                  ? draft.supports_bio_transfer
                  : report?.supportsBioTransfer ?? draft.supports_bio_transfer
              }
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
                snapshotView && draft.period.view === "YEAR"
                  ? (row) => {
                      if (!isBusy && !saveLock.current && !dialogOpen) {
                        setSelectedMonthlyCode(row.item.code_new);
                      }
                    }
                  : undefined
              }
              onDelete={snapshotView ? openDeleteWip : undefined}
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
