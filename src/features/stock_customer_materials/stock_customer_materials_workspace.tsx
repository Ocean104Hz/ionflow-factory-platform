"use client";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  Boxes,
  CalendarDays,
  ChevronDown,
  ClipboardCheck,
  Eye,
  FileSpreadsheet,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Trash2,
} from "lucide-react";

import { PageHeader, SelectField } from "@/src/components/factory/patterns";
import { Badge } from "@/src/components/ui/badge";
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/src/components/ui/dialog";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";

import { CustomerMaterialsForm } from "./stock_customer_materials_form";
import { CustomerMaterialsDailyForm } from "./stock_customer_materials_daily_form";
import { CustomerMaterialsCountForm } from "./stock_customer_materials_count_form";
import { CustomerMaterialsDetail } from "./stock_customer_materials_detail";
import {
  StockCustomerMaterialsImportDialog,
  type CustomerMaterialsReportImportSheetResult,
} from "./import/stock_customer_materials_import_dialog";
import {
  blankCustomerMaterialsRow,
  CUSTOMER_MATERIALS_DAILY_FIELDS,
  CUSTOMER_MATERIALS_DAILY_LABELS,
  CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
  CUSTOMER_MATERIALS_SHEET_NAMES,
  CUSTOMER_MATERIALS_SO_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_FIELDS,
  CUSTOMER_MATERIALS_SUMMARY_LABELS,
  customerMaterialsCarryoverSheetName,
  customerMaterialsReportDateForDay,
  customerMaterialsReportDaysInPeriod,
  customerMaterialsReportPeriodKey,
  customerMaterialsReportPeriodsForYear,
  customerMaterialsReportRowKey,
  filterCustomerMaterialsRows,
  isCustomerMaterialsReportYear,
  isCustomerMaterialsRow,
  isCustomerMaterialsCanonicalSoSheetName,
  resolveCustomerMaterialsSoSheetName,
  resolveCustomerMaterialsReportPeriod,
  replaceCustomerMaterialsRow,
  updateCustomerMaterialsCount,
  validateCustomerMaterialsRow,
  type CustomerMaterialsCanonicalSoSheetName,
  type CustomerMaterialsDailyValues,
  type CustomerMaterialsFormMode,
  type CustomerMaterialsItem,
  type CustomerMaterialsRow,
  type CustomerMaterialsSheet,
  type CustomerMaterialsSheetName,
  type CustomerMaterialsReportPeriodRef,
  type CustomerMaterialsReportSheetName,
  type CustomerMaterialsSoFilter,
  type CustomerMaterialsSummaryField,
} from "./stock_customer_materials_domain";

/* ---------------- configuration ---------------- */

const PAGE_SIZE = 25;
const STOCK_API = "/api/stock/customer-materials";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_CHANGED_ROWS = 2000;
const MAX_BODY_BYTES = 4 * 1024 * 1024;

// The first tab contains the annual overview and the original carryover sheet.
const DEFAULT_YEAR = CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE;

const SO_OPTIONS: { value: CustomerMaterialsSoFilter; label: string }[] = [
  { value: "ALL", label: "ทั้งหมด" },
  ...CUSTOMER_MATERIALS_SO_SHEET_NAMES.map((name) => ({
    value: name,
    label: name,
  })),
  { value: "UNASSIGNED", label: "ยังไม่ระบุ SO" },
];

type WorkspaceSoGroup = CustomerMaterialsCanonicalSoSheetName | "UNASSIGNED";

const SO_GROUP_ORDER: readonly WorkspaceSoGroup[] = [
  ...CUSTOMER_MATERIALS_SO_SHEET_NAMES,
  "UNASSIGNED",
];

// Keep material names and visible summary quantities adjacent in the main table.
const PRIMARY_ITEM_COLUMNS = [
  { field: "description", label: "รายละเอียด" },
  { field: "unit", label: "หน่วยนับ" },
] as const;

const SALES_CUSTOMER_COLUMN = {
  field: "sales_customer",
  label: "ฝ่ายขายลูกค้า",
} as const;

const MATERIAL_IDENTIFICATION_COLUMNS = [
  { field: "material_type", label: "ประเภทวัสดุ" },
  { field: "code", label: "รหัสสินค้า" },
] as const;

const NO_ITEM_COLUMN = { field: "no", label: "No." } as const;

const MATERIAL_TABLE_PRIMARY_COLUMNS = [
  SALES_CUSTOMER_COLUMN,
  ...MATERIAL_IDENTIFICATION_COLUMNS,
  NO_ITEM_COLUMN,
  ...PRIMARY_ITEM_COLUMNS,
] as const;

// Hide count fields only in the main table. Keep the complete domain summary.
const MATERIAL_TABLE_SUMMARY_FIELDS: readonly CustomerMaterialsSummaryField[] =
  CUSTOMER_MATERIALS_SUMMARY_FIELDS.filter(
    (field) => field !== "physical_count" && field !== "count_difference",
  );

const MATERIAL_TABLE_COLUMN_COUNT =
  MATERIAL_TABLE_PRIMARY_COLUMNS.length +
  MATERIAL_TABLE_SUMMARY_FIELDS.length +
  2; // Remark, actions.

/* ---------------- API and snapshot state ---------------- */

const LOAD_FAILED = "ไม่สามารถโหลดข้อมูลวัสดุคงเหลือลูกค้าจากฐานข้อมูลได้";
const UNCERTAIN_SAVE =
  "ไม่สามารถยืนยันผลการบันทึกได้ กรุณาโหลดข้อมูลใหม่และตรวจสอบก่อนบันทึกซ้ำ";

class CustomerMaterialsApiError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "CustomerMaterialsApiError";
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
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
    // Never send a write request without the CSRF token.
  }
  throw new CustomerMaterialsApiError("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}

async function requestJson(
  url: string,
  init: RequestInit,
  writing = false,
): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(url, {
      ...init,
      credentials: "same-origin",
      cache: "no-store",
    });
  } catch (error) {
    if (init.signal?.aborted) throw error;
    throw new CustomerMaterialsApiError(
      writing ? UNCERTAIN_SAVE : LOAD_FAILED,
      writing,
    );
  }

  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const reloadRequired =
      writing &&
      (response.ok ||
        response.status >= 500 ||
        response.status === 409 ||
        response.status === 404 ||
        response.status === 401 ||
        response.status === 403 ||
        !isRecord(payload) ||
        payload.ok !== false);
    const message =
      response.status === 401 || response.status === 403
        ? "กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์การใช้งาน stock_customer_materials"
        : isRecord(payload) &&
            typeof payload.message === "string" &&
            payload.message
          ? payload.message
          : writing
            ? UNCERTAIN_SAVE
            : LOAD_FAILED;
    throw new CustomerMaterialsApiError(message, reloadRequired);
  }
  return payload;
}

type ReportRow = Omit<CustomerMaterialsRow, "sheet_name"> &
  CustomerMaterialsReportPeriodRef;

type ReportSheet = Omit<CustomerMaterialsSheet, "name" | "rows"> & {
  name: CustomerMaterialsReportSheetName;
  report_year_be: number;
  rows: ReportRow[];
};

type ReportSnapshot = { sheet: ReportSheet; revision: string };

function sheetPeriod(sheet: ReportSheet): CustomerMaterialsReportPeriodRef {
  return { report_year_be: sheet.report_year_be, sheet_name: sheet.name };
}

function requirePeriod(year: number, name: CustomerMaterialsReportSheetName) {
  const period = resolveCustomerMaterialsReportPeriod(year, name);
  if (!period) throw new Error(LOAD_FAILED);
  return period;
}

function reportRowKey(row: ReportRow): string {
  return customerMaterialsReportRowKey(row, row.item);
}

function samePeriod(
  left: CustomerMaterialsReportPeriodRef,
  right: CustomerMaterialsReportPeriodRef,
): boolean {
  return (
    left.report_year_be === right.report_year_be &&
    left.sheet_name === right.sheet_name
  );
}

function isReportRow(
  value: unknown,
  period: CustomerMaterialsReportPeriodRef,
): value is ReportRow {
  if (
    !isRecord(value) ||
    value.report_year_be !== period.report_year_be ||
    value.sheet_name !== period.sheet_name
  ) {
    return false;
  }
  // Legacy validation is used only for common fields, never for the calendar.
  const common = { ...value, sheet_name: "JAN" };
  return (
    isCustomerMaterialsRow(common) &&
    Number.isSafeInteger(common.item.source_row)
  );
}

function readReportSnapshot(
  value: unknown,
  period: CustomerMaterialsReportPeriodRef,
): ReportSnapshot {
  if (
    !isRecord(value) ||
    value.ok !== true ||
    typeof value.revision !== "string" ||
    !/^[a-f0-9]{64}$/.test(value.revision) ||
    !isRecord(value.sheet)
  ) {
    throw new Error(LOAD_FAILED);
  }
  const sheet = value.sheet;
  if (
    sheet.name !== period.sheet_name ||
    sheet.report_year_be !== period.report_year_be ||
    typeof sheet.report_caption !== "string" ||
    typeof sheet.period_caption !== "string" ||
    !Array.isArray(sheet.rows)
  ) {
    throw new Error(LOAD_FAILED);
  }
  const rows: unknown[] = sheet.rows;
  if (
    !rows.every((row): row is ReportRow => isReportRow(row, period)) ||
    new Set(rows.map(reportRowKey)).size !== rows.length
  ) {
    throw new Error(LOAD_FAILED);
  }
  return {
    revision: value.revision,
    sheet: {
      name: period.sheet_name,
      report_year_be: period.report_year_be,
      report_caption: sheet.report_caption,
      period_caption: sheet.period_caption,
      // Canonical field order matches the API and the legacy editor bridge.
      rows: rows.map((row) => ({
        sheet_name: row.sheet_name,
        item: row.item,
        summary: row.summary,
        remark: row.remark,
        daily: row.daily,
        report_year_be: row.report_year_be,
      })),
    },
  };
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function readReportSaveResponse(
  value: unknown,
  period: CustomerMaterialsReportPeriodRef,
) {
  const snapshot = readReportSnapshot(value, period);
  if (
    !isRecord(value) ||
    !isCount(value.inserted) ||
    !isCount(value.updated) ||
    !isCount(value.deleted)
  ) {
    throw new Error(UNCERTAIN_SAVE);
  }
  return {
    ...snapshot,
    inserted: value.inserted,
    updated: value.updated,
    deleted: value.deleted,
  };
}

function buildReportSaveRequest(baseline: ReportSnapshot, draft: ReportSheet) {
  const period = sheetPeriod(baseline.sheet);
  if (
    !samePeriod(period, sheetPeriod(draft)) ||
    !/^[a-f0-9]{64}$/.test(baseline.revision)
  ) {
    throw new Error(UNCERTAIN_SAVE);
  }

  function index(rows: ReportRow[]) {
    const result = new Map<string, ReportRow>();
    for (const row of rows) {
      if (!isReportRow(row, period)) throw new Error(UNCERTAIN_SAVE);
      const key = reportRowKey(row);
      if (result.has(key)) throw new Error(UNCERTAIN_SAVE);
      result.set(key, row);
    }
    return result;
  }

  const original = index(baseline.sheet.rows);
  const edited = index(draft.rows);
  const changes: ReportRow[] = [];
  for (const [key, row] of edited) {
    const previous = original.get(key);
    if (!previous && !row.item.id) throw new Error(UNCERTAIN_SAVE);
    if (!previous || JSON.stringify(previous) !== JSON.stringify(row)) {
      changes.push(row);
    }
  }
  return {
    action: "save_sheet" as const,
    ...period,
    expected_revision: baseline.revision,
    changes,
    deleted_refs: [...original.keys()].filter((key) => !edited.has(key)),
  };
}

/* The old forms know only the original calendar and sheet names. Never
 * impersonate a different year or month to enable an incompatible editor. */
function legacySheetName(
  period: CustomerMaterialsReportPeriodRef,
): CustomerMaterialsSheetName | undefined {
  if (period.report_year_be !== DEFAULT_YEAR) return undefined;
  return CUSTOMER_MATERIALS_SHEET_NAMES.find(
    (name) => name === period.sheet_name,
  );
}

function toLegacyRow(row: ReportRow): CustomerMaterialsRow {
  const name = legacySheetName(row);
  if (name === undefined) throw new Error(LOAD_FAILED);
  return {
    sheet_name: name,
    item: row.item,
    summary: row.summary,
    remark: row.remark,
    daily: row.daily,
  };
}

function toLegacySheet(sheet: ReportSheet): CustomerMaterialsSheet {
  const name = legacySheetName(sheetPeriod(sheet));
  if (name === undefined) throw new Error(LOAD_FAILED);
  return {
    name,
    report_caption: sheet.report_caption,
    period_caption: sheet.period_caption,
    rows: sheet.rows.map(toLegacyRow),
  };
}

function fromLegacyRow(
  row: CustomerMaterialsRow,
  period: CustomerMaterialsReportPeriodRef,
): ReportRow {
  if (
    legacySheetName(period) !== row.sheet_name ||
    !isCustomerMaterialsRow(row)
  ) {
    throw new Error(UNCERTAIN_SAVE);
  }
  return {
    sheet_name: row.sheet_name,
    item: row.item,
    summary: row.summary,
    remark: row.remark,
    daily: row.daily,
    report_year_be: period.report_year_be,
  };
}

function fromLegacySheet(
  sheet: CustomerMaterialsSheet,
  period: CustomerMaterialsReportPeriodRef,
): ReportSheet {
  if (legacySheetName(period) !== sheet.name) throw new Error(UNCERTAIN_SAVE);
  return {
    ...sheet,
    name: period.sheet_name,
    report_year_be: period.report_year_be,
    rows: sheet.rows.map((row) => fromLegacyRow(row, period)),
  };
}

/** Use only the saved group; never infer membership from a literal Excel cell. */
function workspaceSoGroup(row: ReportRow): WorkspaceSoGroup {
  return resolveCustomerMaterialsSoSheetName(row.item.so_sheet) ?? "UNASSIGNED";
}

function workspaceSoLabel(group: WorkspaceSoGroup): string {
  return group === "UNASSIGNED" ? "ยังไม่ระบุ SO" : group;
}

/** Stable Excel group order; preserve the original order within each group. */
function groupReportRows(rows: readonly ReportRow[]) {
  const groups = new Map<WorkspaceSoGroup, ReportRow[]>(
    SO_GROUP_ORDER.map((group) => [group, []]),
  );
  for (const row of rows) {
    const group = workspaceSoGroup(row);
    groups.get(group)?.push(row);
  }
  return groups;
}

function filterReportRows(
  rows: readonly ReportRow[],
  search: string,
  so: CustomerMaterialsSoFilter,
): ReportRow[] {
  const common = rows.map(
    (row): CustomerMaterialsRow => ({ ...row, sheet_name: "JAN" }),
  );
  const matching = new Set(filterCustomerMaterialsRows(common, search, so));
  const query = search.trim().toLocaleLowerCase("th-TH");
  if (query) {
    // Search both the literal Excel unit and the saved master name/code.
    // Reuse the existing SO filter so master or alias matches cannot bypass it.
    const searchGroup = resolveCustomerMaterialsSoSheetName(search);
    for (const row of filterCustomerMaterialsRows(common, "", so)) {
      const reference = row.item.unit_ref;
      const matchesGroup =
        searchGroup !== null &&
        resolveCustomerMaterialsSoSheetName(row.item.so_sheet) === searchGroup;
      if (
        matchesGroup ||
        (reference &&
          [reference.name, reference.code].some((value) =>
            value.trim().toLocaleLowerCase("th-TH").includes(query),
          ))
      ) {
        matching.add(row);
      }
    }
  }
  // Group before pagination and reuse this order when locating saved drafts.
  const filtered = rows.filter((_, index) => matching.has(common[index]));
  return [...groupReportRows(filtered).values()].flat();
}

async function loadSnapshot(
  period: CustomerMaterialsReportPeriodRef,
  signal: AbortSignal,
): Promise<ReportSnapshot> {
  requirePeriod(period.report_year_be, period.sheet_name);
  const params = new URLSearchParams({
    report_year_be: String(period.report_year_be),
    sheet_name: period.sheet_name,
  });
  const payload = await requestJson(`${STOCK_API}?${params}`, { signal });
  return readReportSnapshot(payload, period);
}

async function loadReportYears(signal: AbortSignal): Promise<number[]> {
  const value = await requestJson(`${STOCK_API}?action=list_years`, { signal });
  if (!isRecord(value) || !Array.isArray(value.years)) {
    throw new Error(LOAD_FAILED);
  }
  const years: unknown[] = value.years;
  if (
    !years.every(isCustomerMaterialsReportYear) ||
    new Set(years).size !== years.length
  ) {
    throw new Error(LOAD_FAILED);
  }
  return [...years].sort((a, b) => b - a);
}

/** Verify the saved unit link without treating an old unlinked row as invalid. */
function matchesSavedUnit(
  draft: CustomerMaterialsItem,
  saved: CustomerMaterialsItem,
  previous?: CustomerMaterialsItem,
): boolean {
  if (draft.unit !== saved.unit) return false;

  // The server preserves an existing reference if an older client omitted it
  // while leaving the literal unit unchanged.
  const expected =
    draft.unit_ref ??
    (previous?.unit === draft.unit ? previous?.unit_ref : undefined);
  const actual = saved.unit_ref;
  if (expected) {
    return (
      actual !== undefined &&
      actual.kind === expected.kind &&
      actual.id === expected.id &&
      actual.code === expected.code &&
      actual.name === expected.name &&
      actual.value === expected.value
    );
  }

  // The API permits historical rows to remain unlinked. A new row or changed
  // unit, however, must have been resolved against the master on the server.
  return previous && previous.unit === draft.unit
    ? actual === undefined
    : actual !== undefined;
}

async function saveSnapshot(
  baseline: ReportSnapshot,
  draft: ReportSheet,
  confirmedDeletedRefs: readonly string[],
) {
  const request = buildReportSaveRequest(baseline, draft);
  // Confirmation belongs to this complete draft, not to a filtered table.
  if (
    request.deleted_refs.length !== confirmedDeletedRefs.length ||
    request.deleted_refs.some(
      (ref, index) => ref !== confirmedDeletedRefs[index],
    )
  ) {
    throw new CustomerMaterialsApiError(
      "กรุณายืนยันรายการที่จะลบถาวรก่อนบันทึกข้อมูล",
    );
  }
  if (request.changes.length + request.deleted_refs.length > MAX_CHANGED_ROWS) {
    throw new CustomerMaterialsApiError(
      "รายการเปลี่ยนแปลงเกิน 2,000 รายการต่อการบันทึก",
    );
  }
  const body = JSON.stringify({
    ...request,
    ...(request.deleted_refs.length > 0 ? { confirm_hard_delete: true } : {}),
  });
  if (new TextEncoder().encode(body).byteLength > MAX_BODY_BYTES) {
    throw new CustomerMaterialsApiError("ข้อมูลที่บันทึกมีขนาดเกิน 4 MB");
  }
  const payload = await requestJson(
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
    const saved = readReportSaveResponse(payload, sheetPeriod(baseline.sheet));
    const savedByKey = new Map(
      saved.sheet.rows.map((row) => [reportRowKey(row), row]),
    );
    const previousByKey = new Map(
      baseline.sheet.rows.map((row) => [reportRowKey(row), row.item]),
    );
    if (
      saved.deleted !== request.deleted_refs.length ||
      request.deleted_refs.some((ref) => savedByKey.has(ref)) ||
      savedByKey.size !== draft.rows.length ||
      draft.rows.some((row) => {
        const key = reportRowKey(row);
        const actual = savedByKey.get(key);
        return (
          !actual ||
          !matchesSavedUnit(row.item, actual.item, previousByKey.get(key))
        );
      })
    ) {
      throw new CustomerMaterialsApiError(UNCERTAIN_SAVE, true);
    }
    return saved;
  } catch {
    // A successful HTTP status alone cannot confirm the write result.
    throw new CustomerMaterialsApiError(UNCERTAIN_SAVE, true);
  }
}

interface LoadRequest {
  name: CustomerMaterialsReportSheetName;
  year: number;
  openCreate?: true;
}

function requestPeriod(request: LoadRequest): CustomerMaterialsReportPeriodRef {
  return { report_year_be: request.year, sheet_name: request.name };
}

function sameRequest(left: LoadRequest, right: LoadRequest): boolean {
  return samePeriod(requestPeriod(left), requestPeriod(right));
}

interface LoadedSheet {
  request: LoadRequest;
  baseline: ReportSnapshot;
  draft: ReportSheet;
}

interface LoadFailure {
  request: LoadRequest;
  message: string;
}

/* ---------------- dialog state ---------------- */

interface EditorBase {
  row: ReportRow;
  snapshot: ReportSheet;
  returnToDetail: boolean;
}

type EditorState = EditorBase &
  (
    | { kind: "MATERIAL"; mode: CustomerMaterialsFormMode }
    | { kind: "DAILY"; day: number }
    | { kind: "COUNT" }
  );

type DialogState =
  | EditorState
  | { kind: "DETAIL"; key: string }
  | { kind: "CREATE_PERIOD"; year: number }
  | {
      kind: "IMPORT";
      sheetName: CustomerMaterialsReportSheetName;
      year: number;
    }
  | {
      kind: "DELETE";
      row: ReportRow;
      snapshot: ReportSheet;
    }
  | { kind: "SAVE_DELETE"; snapshot: LoadedSheet; deletedRefs: string[] }
  | null;

/** Use the legacy blank factory only for the common material fields. */
function createMaterialEditor(sheet: ReportSheet): EditorState {
  const period = sheetPeriod(sheet);
  if (requirePeriod(period.report_year_be, period.sheet_name).month === null) {
    throw new Error("กรุณาเลือกเดือนก่อนเพิ่มวัสดุ");
  }
  const { item, summary, remark, daily } = blankCustomerMaterialsRow(
    crypto.randomUUID(),
    "JAN",
  );
  const row: ReportRow = {
    sheet_name: period.sheet_name,
    item,
    summary,
    remark,
    daily,
    report_year_be: period.report_year_be,
  };
  return {
    kind: "MATERIAL",
    mode: "CREATE",
    row,
    snapshot: sheet,
    returnToDetail: false,
  };
}

/** Stage only material fields in the actual selected report period.
 * Daily movements and count fields still belong to their dedicated editors. */
function upsertReportMaterialRow(
  sheet: ReportSheet,
  row: ReportRow,
  mode: CustomerMaterialsFormMode,
): ReportSheet {
  const period = sheetPeriod(sheet);
  if (
    requirePeriod(period.report_year_be, period.sheet_name).month === null ||
    !isReportRow(row, period)
  ) {
    throw new Error("งวดข้อมูลไม่ถูกต้อง");
  }
  const key = reportRowKey(row);
  const previous = sheet.rows.find((entry) => reportRowKey(entry) === key);
  if (
    (mode === "CREATE" && (previous || row.item.source_row !== 0)) ||
    (mode === "EDIT" && !previous)
  ) {
    throw new Error(UNCERTAIN_SAVE);
  }
  if (
    mode === "CREATE" &&
    (!row.item.unit_ref ||
      !row.item.unit?.trim() ||
      row.daily.length > 0 ||
      row.summary.physical_count !== "" ||
      row.summary.count_difference !== "")
  ) {
    throw new Error(UNCERTAIN_SAVE);
  }
  // Match the server: common material-field validation only, never a
  // different persisted period or a legacy calendar for the report row.
  const errors = validateCustomerMaterialsRow(
    { ...row, sheet_name: "JAN" },
    mode,
    previous ? { ...previous, sheet_name: "JAN" } : undefined,
  );
  if (Object.keys(errors).length > 0) {
    throw new Error(Object.values(errors).join(" / "));
  }
  const saved = previous
    ? {
        ...row,
        daily: previous.daily,
        summary: {
          ...row.summary,
          physical_count: previous.summary.physical_count,
          count_difference: previous.summary.count_difference,
        },
      }
    : row;
  return {
    ...sheet,
    rows: previous
      ? sheet.rows.map((entry) => (reportRowKey(entry) === key ? saved : entry))
      : [...sheet.rows, saved],
  };
}

function WorkspaceCreatePeriodDialog({
  year,
  onSelect,
  onCancel,
}: {
  year: number;
  onSelect: (name: CustomerMaterialsReportSheetName) => void;
  onCancel: () => void;
}) {
  const inputId = useId();
  const [name, setName] = useState("");
  const months = customerMaterialsReportPeriodsForYear(year).filter(
    (period) => period.month !== null,
  );
  const selected = months.find((period) => period.sheet_name === name);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onCancel();
      }}
    >
      <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md factory-itech-theme factory-stock-material-theme">
        <DialogTitle>เลือกเดือนที่จะเพิ่มวัสดุ</DialogTitle>
        <DialogDescription>
          โหลดข้อมูลของเดือนที่เลือกก่อนเปิดฟอร์มเพิ่มวัสดุ
        </DialogDescription>
        <div className="space-y-3">
          <div className="rounded-lg border border-border bg-muted/25 p-3 text-sm">
            ปี (พ.ศ.) {year}
          </div>
          <div className="grid gap-2">
            <Label htmlFor={inputId}>เดือน</Label>
            <select
              id={inputId}
              value={name}
              onChange={(event) => setName(event.currentTarget.value)}
              className="h-10 w-full min-w-0 rounded-md border border-input bg-surface px-3 text-sm shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
            >
              <option value="" disabled>
                กรุณาเลือกเดือน
              </option>
              {months.map((period) => (
                <option key={period.sheet_name} value={period.sheet_name}>
                  {period.label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel}>
              ยกเลิก
            </Button>
            <Button
              type="button"
              disabled={!selected}
              onClick={() => {
                if (selected) onSelect(selected.sheet_name);
              }}
            >
              เปิดฟอร์มเพิ่มวัสดุ
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function displayValue(value: string | null | undefined): string {
  return value === null || value === undefined || value === "" ? "–" : value;
}

/** Display the historical master snapshot, never rewrite the Excel cell. */
function WorkspaceUnitValue({ item }: { item: CustomerMaterialsItem }) {
  const reference = item.unit_ref;
  return (
    <div className="min-w-0 space-y-0.5 whitespace-normal wrap-break-word">
      <span
        className="block"
        title={reference ? `${reference.name} (${reference.code})` : undefined}
      >
        {displayValue(reference?.name ?? item.unit)}
      </span>
      {/* {reference && reference.name !== item.unit && (
        <span className="block text-xs text-muted-foreground">
          ต้นฉบับ: {displayValue(item.unit)}
        </span>
      )} */}
      {!reference && Boolean(item.unit?.trim()) && (
        <span className="block text-xs text-muted-foreground">
          ยังไม่เชื่อม Master
        </span>
      )}
    </div>
  );
}

function pendingDeletedRows(snapshot: LoadedSheet): ReportRow[] {
  const draftKeys = new Set(snapshot.draft.rows.map(reportRowKey));
  return snapshot.baseline.sheet.rows.filter(
    (row) => !draftKeys.has(reportRowKey(row)),
  );
}

/* ---------------- Read-only quantity summaries ---------------- */

type WorkspaceQuantityTotal = {
  total: number;
  numericCount: number;
  textCount: number;
};

type WorkspaceDailyRow = {
  row: ReportRow;
  values: CustomerMaterialsDailyValues;
};

const WORKSPACE_QUANTITY_FORMAT = new Intl.NumberFormat("th-TH", {
  maximumFractionDigits: 10,
});

/** Sum only complete numeric cells. Never reinterpret historical text. */
function sumWorkspaceQuantity(
  values: Iterable<string>,
): WorkspaceQuantityTotal {
  let total = 0;
  let numericCount = 0;
  let textCount = 0;

  for (const value of values) {
    const trimmed = value.trim();
    if (!trimmed) continue;
    if (
      !/^[+-]?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(
        trimmed,
      )
    ) {
      textCount += 1;
      continue;
    }
    const quantity = Number(trimmed.replace(/,/g, ""));
    if (!Number.isFinite(quantity)) {
      textCount += 1;
      continue;
    }
    total += quantity;
    numericCount += 1;
  }

  return { total, numericCount, textCount };
}

function formatWorkspaceQuantity(value: WorkspaceQuantityTotal): string {
  if (value.numericCount === 0) return "–";
  if (!Number.isFinite(value.total)) return "ไม่สามารถรวมยอด";
  return WORKSPACE_QUANTITY_FORMAT.format(value.total === 0 ? 0 : value.total);
}

function buildWorkspaceSheetSummary(sheet: ReportSheet) {
  const summary = CUSTOMER_MATERIALS_SUMMARY_FIELDS.map((field) => ({
    field,
    quantity: sumWorkspaceQuantity(sheet.rows.map((row) => row.summary[field])),
  }));
  const allowedDays = new Set(
    customerMaterialsReportDaysInPeriod(sheetPeriod(sheet)),
  );
  const entriesByDay = new Map<number, WorkspaceDailyRow[]>();

  for (const row of sheet.rows) {
    for (const entry of row.daily) {
      if (
        CUSTOMER_MATERIALS_DAILY_FIELDS.every(
          (field) => !entry.values[field].trim(),
        )
      ) {
        continue;
      }
      const entries = entriesByDay.get(entry.day) ?? [];
      entries.push({ row, values: entry.values });
      entriesByDay.set(entry.day, entries);
    }
  }

  // Show the real calendar days, plus any nonempty historical source slots.
  // The carryover sheet has literal slots 1–31, not an inferred month.
  const dayNumbers = [
    ...new Set([...allowedDays, ...entriesByDay.keys()]),
  ].sort((left, right) => left - right);
  const days = dayNumbers.map((day) => {
    const entries = entriesByDay.get(day) ?? [];
    return {
      day,
      outsidePeriod: !allowedDays.has(day),
      entries,
      quantities: CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => ({
        field,
        quantity: sumWorkspaceQuantity(
          entries.map(({ values }) => values[field]),
        ),
      })),
    };
  });
  const dailyTotals = CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => ({
    field,
    quantity: sumWorkspaceQuantity(
      days.flatMap(({ entries }) => entries.map(({ values }) => values[field])),
    ),
  }));

  return { summary, days, dailyTotals };
}

function WorkspaceQuantity({ quantity }: { quantity: WorkspaceQuantityTotal }) {
  return (
    <>
      <span className="tabular-nums">{formatWorkspaceQuantity(quantity)}</span>
      {quantity.textCount > 0 && (
        <span className="block text-xs font-normal text-warning">
          ไม่รวมข้อความ {quantity.textCount.toLocaleString("th-TH")} ช่อง
        </span>
      )}
    </>
  );
}

type WorkspaceSheetSummary = ReturnType<typeof buildWorkspaceSheetSummary>;

/* ---------------- Annual overview (read-only) ---------------- */

const ANNUAL_SUMMARY_FIELDS: readonly CustomerMaterialsSummaryField[] =
  MATERIAL_TABLE_SUMMARY_FIELDS.filter((field) => field !== "opening_quantity");

// A report-only projection, deliberately not a ReportRow or an editable sheet.
type WorkspaceAnnualSource = Pick<ReportRow, "item" | "summary" | "remark"> & {
  key: string;
  group: WorkspaceSoGroup;
};

type WorkspaceAnnualPeriod = {
  period: ReturnType<typeof requirePeriod>;
  rows: WorkspaceAnnualSource[];
};

type WorkspaceAnnualLoadResult = {
  request: LoadRequest;
  version: number;
  months: WorkspaceAnnualPeriod[] | null;
  error: string;
};

function summarizeAnnualPeriod(sheet: ReportSheet): WorkspaceAnnualPeriod {
  return {
    period: requirePeriod(sheet.report_year_be, sheet.name),
    rows: sheet.rows.map((row) => ({
      key: reportRowKey(row),
      group: workspaceSoGroup(row),
      item: row.item,
      summary: row.summary,
      remark: row.remark,
    })),
  };
}

/** Load only the selected year's months, with at most two monthly reads in
 * flight. Retain the report projection, without daily entries or edit state. */
async function loadWorkspaceAnnualMonths(
  year: number,
  signal: AbortSignal,
): Promise<WorkspaceAnnualPeriod[]> {
  const months = customerMaterialsReportPeriodsForYear(year).filter(
    (period) => period.month !== null,
  );
  const results: WorkspaceAnnualPeriod[] = [];
  for (let offset = 0; offset < months.length; offset += 2) {
    if (signal.aborted) throw new Error(LOAD_FAILED);
    const batch = await Promise.all(
      months.slice(offset, offset + 2).map(async (period) => {
        const { sheet } = await loadSnapshot(period, signal);
        return summarizeAnnualPeriod(sheet);
      }),
    );
    results.push(...batch);
  }
  return results;
}

function sumAnnualPeriodQuantities(
  quantities: readonly WorkspaceQuantityTotal[],
): WorkspaceQuantityTotal {
  return quantities.reduce(
    (result, quantity) => ({
      total: result.total + quantity.total,
      numericCount: result.numericCount + quantity.numericCount,
      textCount: result.textCount + quantity.textCount,
    }),
    { total: 0, numericCount: 0, textCount: 0 },
  );
}

/** Exact source-field grouping, not a cross-period material identity match.
 * No. and Excel row numbers are not reliable product identifiers. */
function annualMaterialKey(row: WorkspaceAnnualSource): string {
  const { item, group } = row;
  return JSON.stringify([
    group,
    item.code?.trim() ?? "",
    item.description.trim(),
    item.material_type?.trim() ?? "",
    item.unit?.trim() ?? "",
    item.unit_ref?.id ?? null,
    // Without a saved SO, even equal material names may have different owners.
    group === "UNASSIGNED" ? row.key : null,
  ]);
}

function uniqueAnnualText(values: readonly (string | null | undefined)[]) {
  return [
    ...new Set(values.map((value) => value?.trim() ?? "").filter(Boolean)),
  ];
}

function summarizeAnnualMaterial(
  key: string,
  sources: readonly WorkspaceAnnualSource[],
) {
  const first = sources[0];
  const numbers = uniqueAnnualText(sources.map(({ item }) => item.no));
  return {
    key,
    group: first.group,
    item: { ...first.item, no: numbers.length === 1 ? numbers[0] : null },
    numbers,
    remark: uniqueAnnualText(sources.map(({ remark }) => remark)).join("\n"),
    sources,
    summary: MATERIAL_TABLE_SUMMARY_FIELDS.map((field) => ({
      field,
      quantity: sumWorkspaceQuantity(
        sources.map(({ summary }) => summary[field]),
      ),
    })),
  };
}

type WorkspaceAnnualMaterial = ReturnType<typeof summarizeAnnualMaterial>;

function buildWorkspaceAnnualSummary(
  months: readonly WorkspaceAnnualPeriod[],
  carryover: WorkspaceAnnualPeriod,
  so: CustomerMaterialsSoFilter,
) {
  const group = resolveCustomerMaterialsSoSheetName(so) ?? "UNASSIGNED";
  function scopedRows(entry: WorkspaceAnnualPeriod) {
    return entry.rows.filter((row) => so === "ALL" || row.group === group);
  }
  const monthly = months.map(scopedRows);
  const carryoverRows = scopedRows(carryover);
  const grouped = new Map<string, WorkspaceAnnualSource[]>();
  for (const row of [carryoverRows, ...monthly].flat()) {
    const key = annualMaterialKey(row);
    const entries = grouped.get(key) ?? [];
    entries.push(row);
    grouped.set(key, entries);
  }
  const materials = [...grouped].map(([key, sources]) =>
    summarizeAnnualMaterial(key, sources),
  );
  materials.sort(
    (left, right) =>
      SO_GROUP_ORDER.indexOf(left.group) - SO_GROUP_ORDER.indexOf(right.group),
  );
  // Derive the cards and footer from the very same grouped material totals.
  const tableSummary = MATERIAL_TABLE_SUMMARY_FIELDS.map((field, index) => ({
    field,
    quantity: sumAnnualPeriodQuantities(
      materials.map((material) => material.summary[index].quantity),
    ),
  }));
  return {
    materials,
    tableSummary,
    summary: tableSummary.filter(({ field }) =>
      ANNUAL_SUMMARY_FIELDS.includes(field),
    ),
    monthsWithData: monthly.filter((rows) => rows.length > 0).length,
    carryoverWithData: carryoverRows.length > 0,
  };
}

function filterAnnualMaterials(
  materials: readonly WorkspaceAnnualMaterial[],
  search: string,
): readonly WorkspaceAnnualMaterial[] {
  const query = search.trim().toLocaleLowerCase("th-TH");
  if (!query) return materials;
  const searchGroup = resolveCustomerMaterialsSoSheetName(search);
  return materials.filter(
    (material) =>
      (searchGroup !== null && material.group === searchGroup) ||
      material.sources.some(({ item, remark }) =>
        [
          workspaceSoLabel(material.group),
          item.so_sheet ?? "",
          item.sales_customer ?? "",
          item.material_type ?? "",
          item.code ?? "",
          item.no ?? "",
          item.description,
          item.unit ?? "",
          item.unit_ref?.name ?? "",
          item.unit_ref?.code ?? "",
          remark,
        ].some((value) =>
          value.trim().toLocaleLowerCase("th-TH").includes(query),
        ),
      ),
  );
}

type WorkspaceAnnualSummary = ReturnType<typeof buildWorkspaceAnnualSummary>;

/** Aggregated rows are read-only; only the original period table can be edited. */
function WorkspaceAnnualMaterialsTable({
  year,
  soLabel,
  report,
  error,
  search,
}: {
  year: number;
  soLabel: string | null;
  report: WorkspaceAnnualSummary | null;
  error: string;
  search: string;
}) {
  const [page, setPage] = useState(1);
  const rows = useMemo(
    () =>
      report && !error ? filterAnnualMaterials(report.materials, search) : [],
    [report, error, search],
  );
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  // Same material/quantity columns as the period table, but no edit actions.
  const columnCount = MATERIAL_TABLE_COLUMN_COUNT - 1;
  return (
    <section
      id="customer-materials-annual-materials"
      aria-label="ตารางสรุปยอดวัสดุทั้งปี"
      className="min-w-0 rounded-xl border border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
        <div className="space-y-1">
          <h2 className="font-semibold">
            รายการวัสดุ · ภาพรวมทั้งหมด {year}
            {soLabel && ` · ${soLabel}`}
          </h2>
        </div>
        {report && !error && (
          <Badge variant="outline">
            {soLabel && `${soLabel} · `}
            {report.materials.length.toLocaleString("th-TH")} รายการ
          </Badge>
        )}
      </div>
      <div
        className="max-h-[65dvh] overflow-auto"
        tabIndex={0}
        role="region"
        aria-label="ตารางสรุปวัสดุทั้งปีแบบเลื่อนแนวนอนและแนวตั้ง"
      >
        <Table className="min-w-[1800px] text-xs">
          <TableHeader variant="history" className="sticky top-0 z-10">
            <TableRow>
              {MATERIAL_TABLE_PRIMARY_COLUMNS.map(({ field, label }) => (
                <TableHead
                  key={field}
                  className={field === "description" ? "min-w-72" : "min-w-24"}
                >
                  {label}
                </TableHead>
              ))}
              {MATERIAL_TABLE_SUMMARY_FIELDS.map((field) => (
                <TableHead key={field} className="min-w-24 text-right">
                  {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]} รวม
                </TableHead>
              ))}
              <TableHead className="min-w-40">หมายเหตุ</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visibleRows.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={columnCount}
                  className="py-10 text-center text-sm text-muted-foreground"
                >
                  {error
                    ? "ไม่สามารถโหลดข้อมูลครบทุกงวด กรุณาโหลดข้อมูลใหม่"
                    : !report
                      ? "กำลังโหลดข้อมูลยอดยกมาและรายเดือน..."
                      : search.trim()
                        ? "ไม่พบวัสดุที่ตรงกับตัวกรอง"
                        : "ยังไม่มีรายการวัสดุในปีนี้"}
                </TableCell>
              </TableRow>
            )}
            {visibleRows.map((row) => (
              <TableRow key={row.key}>
                {MATERIAL_TABLE_PRIMARY_COLUMNS.map(({ field }) => (
                  <TableCell
                    key={field}
                    className={
                      field === "description"
                        ? "max-w-96 whitespace-normal wrap-break-word font-medium"
                        : "max-w-48 whitespace-normal wrap-break-word"
                    }
                    title={
                      field === "no" && row.numbers.length > 1
                        ? row.numbers.join(", ")
                        : undefined
                    }
                  >
                    {field === "unit" ? (
                      <WorkspaceUnitValue item={row.item} />
                    ) : field === "sales_customer" ? (
                      <span className="block font-medium">
                        {workspaceSoLabel(row.group)}
                      </span>
                    ) : (
                      displayValue(row.item[field])
                    )}
                  </TableCell>
                ))}
                {row.summary.map(({ field, quantity }) => (
                  <TableCell
                    key={field}
                    className={
                      field === "remaining_quantity"
                        ? "max-w-40 whitespace-normal wrap-break-word text-right font-semibold tabular-nums"
                        : "max-w-40 whitespace-normal wrap-break-word text-right tabular-nums"
                    }
                  >
                    <WorkspaceQuantity quantity={quantity} />
                  </TableCell>
                ))}
                <TableCell className="max-w-56 whitespace-pre-wrap wrap-break-word">
                  {displayValue(row.remark)}
                </TableCell>
              </TableRow>
            ))}
            {report && !error && report.materials.length > 0 && (
              <TableRow className="border-t border-border bg-muted/40 font-semibold">
                <TableCell
                  colSpan={MATERIAL_TABLE_PRIMARY_COLUMNS.length}
                  className="whitespace-normal"
                >
                  {soLabel ? `รวม ${soLabel}` : "รวมทั้งปี"} (
                  {report.materials.length.toLocaleString("th-TH")} รายการ)
                </TableCell>
                {report.tableSummary.map(({ field, quantity }) => (
                  <TableCell key={field} className="text-right tabular-nums">
                    <WorkspaceQuantity quantity={quantity} />
                  </TableCell>
                ))}
                <TableCell />
              </TableRow>
            )}
          </TableBody>
        </Table>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
        <p className="text-muted-foreground">
          แสดง {rows.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}–
          {Math.min(currentPage * PAGE_SIZE, rows.length)} จาก{" "}
          {rows.length.toLocaleString("th-TH")} รายการ
        </p>
        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={currentPage <= 1}
            onClick={() => setPage(currentPage - 1)}
          >
            ก่อนหน้า
          </Button>
          <span className="min-w-18 text-center tabular-nums">
            หน้า {currentPage}/{pageCount}
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={currentPage >= pageCount}
            onClick={() => setPage(currentPage + 1)}
          >
            ถัดไป
          </Button>
        </div>
      </div>
    </section>
  );
}

function chooseImportedSheet(
  selected: LoadRequest,
  sheets: readonly CustomerMaterialsReportImportSheetResult[],
  year: number,
): CustomerMaterialsReportSheetName | undefined {
  if (
    !isCustomerMaterialsReportYear(year) ||
    sheets.length === 0 ||
    sheets.some(
      (sheet) =>
        sheet.report_year_be !== year ||
        !resolveCustomerMaterialsReportPeriod(year, sheet.sheet_name),
    )
  )
    return undefined;
  if (
    selected.year === year &&
    sheets.some((sheet) => sheet.sheet_name === selected.name)
  )
    return selected.name;
  const carryover = customerMaterialsCarryoverSheetName(year);
  if (sheets.some((sheet) => sheet.sheet_name === carryover)) return carryover;
  return sheets[0]?.sheet_name;
}

function WorkspaceSummaryCards({
  sheet,
  totals,
  soLabel,
  draft,
  stale,
}: {
  sheet: ReportSheet;
  totals: WorkspaceSheetSummary;
  soLabel: string | null;
  draft: boolean;
  stale: boolean;
}) {
  return (
    <section
      id="customer-materials-summary"
      aria-label={soLabel ? `สรุปยอดวัสดุ · ${soLabel}` : "สรุปยอดวัสดุทั้งงวด"}
      className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <h2 className="font-semibold">
            สรุปยอด · {requirePeriod(sheet.report_year_be, sheet.name).label}
            {soLabel && ` · ${soLabel}`}
          </h2>
          <p className="text-xs text-muted-foreground">
            {soLabel
              ? `รวมจากวัสดุกลุ่ม ${soLabel} ในชีตนี้`
              : "รวมจากทุกแถวในชีตนี้"}{" "}
            ไม่ขึ้นกับการค้นหาหรือแบ่งหน้า และไม่รวมยอดยกมาของเดือนอื่น
          </p>
          <p className="text-xs text-muted-foreground">
            อาจมีหลายหน่วยนับ · ขีด (–) คือไม่มีค่าตัวเลขให้รวม ไม่ใช่ศูนย์ ·
            แสดงทศนิยมไม่เกิน 10 ตำแหน่ง
          </p>
        </div>
        <Badge variant="outline">
          {stale
            ? "ข้อมูลก่อนโหลดใหม่"
            : draft
              ? "ฉบับร่าง"
              : "ข้อมูลที่บันทึกแล้ว"}
        </Badge>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {totals.summary.map(({ field, quantity }) => (
          <div
            key={field}
            className="min-w-0 rounded-lg border border-border bg-card p-3"
          >
            <p className="text-xs font-medium text-muted-foreground">
              {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
            </p>
            <div className="mt-1 wrap-break-word text-xl font-semibold tabular-nums">
              <WorkspaceQuantity quantity={quantity} />
            </div>
          </div>
        ))}
      </div>
      <p className="text-xs text-muted-foreground">
        {sheet.rows.length.toLocaleString("th-TH")} รายการวัสดุในงวด
        {soLabel && ` · ${soLabel}`}
      </p>
    </section>
  );
}

function WorkspaceDailySummary({
  sheet,
  totals,
  soLabel,
}: {
  sheet: ReportSheet;
  totals: WorkspaceSheetSummary;
  soLabel: string | null;
}) {
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [dayPage, setDayPage] = useState(1);
  const { days, dailyTotals } = totals;
  const period = requirePeriod(sheet.report_year_be, sheet.name);
  const activeDay = days.find(({ day }) => day === selectedDay);
  const dayRowCount = activeDay?.entries.length ?? 0;
  const dayPageCount = Math.max(1, Math.ceil(dayRowCount / PAGE_SIZE));
  const currentDayPage = Math.min(dayPage, dayPageCount);
  const dayRows =
    activeDay?.entries.slice(
      (currentDayPage - 1) * PAGE_SIZE,
      currentDayPage * PAGE_SIZE,
    ) ?? [];

  return (
    <details className="group min-w-0 rounded-xl border border-border bg-card">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-xl p-4 hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="flex min-w-0 items-center gap-2 font-semibold">
          <CalendarDays
            className="size-4 shrink-0 text-primary"
            aria-hidden="true"
          />
          สรุปยอดรับ-จ่ายรายวัน · {period.label}
          {soLabel && ` · ${soLabel}`}
        </span>
        <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
          {days.length.toLocaleString("th-TH")} วัน/ช่อง
          <ChevronDown
            className="size-4 transition-transform group-open:rotate-180 motion-reduce:transition-none"
            aria-hidden="true"
          />
        </span>
      </summary>
      <div className="min-w-0 space-y-3 border-t border-border p-4">
        <p className="text-xs text-muted-foreground">
          {period.month === null
            ? "วันที่ 1–31 เป็นช่องรายวันของชีตยอดยกมา ไม่ระบุเดือนเพิ่มเติม"
            : "แสดงวันของเดือนที่เลือก หากมีข้อมูลในช่องนอกเดือนจะแสดงแยกไว้ตามต้นฉบับ"}
          {" · "}กดวันที่เพื่อดูรายการวัสดุของวันนั้น
        </p>
        <div className="min-w-0 overflow-hidden rounded-lg border border-border">
          <Table
            className="min-w-140 text-xs sm:text-sm"
            containerProps={{
              className: "max-h-[48dvh] overflow-auto",
              tabIndex: 0,
              role: "region",
              "aria-label": "ตารางสรุปรับจ่ายรายวัน",
            }}
          >
            <TableHeader variant="history" className="sticky top-0 z-10">
              <TableRow>
                <TableHead>วันที่</TableHead>
                {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                  <TableHead key={field} className="text-right">
                    {CUSTOMER_MATERIALS_DAILY_LABELS[field]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {days.map(({ day, outsidePeriod, quantities }) => (
                <TableRow
                  key={day}
                  className={selectedDay === day ? "bg-muted/50" : undefined}
                >
                  <TableCell>
                    <Button
                      type="button"
                      size="sm"
                      variant={selectedDay === day ? "default" : "outline"}
                      aria-pressed={selectedDay === day}
                      onClick={() => {
                        setSelectedDay((previous) =>
                          previous === day ? null : day,
                        );
                        setDayPage(1);
                      }}
                    >
                      วันที่ {day}
                    </Button>
                    {outsidePeriod && (
                      <p className="mt-1 text-xs text-warning">
                        ช่องนอกเดือน
                      </p>
                    )}
                  </TableCell>
                  {quantities.map(({ field, quantity }) => (
                    <TableCell key={field} className="text-right tabular-nums">
                      <WorkspaceQuantity quantity={quantity} />
                    </TableCell>
                  ))}
                </TableRow>
              ))}
              <TableRow className="bg-muted/40 font-semibold">
                <TableCell>รวมช่องรายวัน</TableCell>
                {dailyTotals.map(({ field, quantity }) => (
                  <TableCell key={field} className="text-right tabular-nums">
                    <WorkspaceQuantity quantity={quantity} />
                  </TableCell>
                ))}
              </TableRow>
            </TableBody>
          </Table>
        </div>
        <p className="text-xs text-muted-foreground">
          ยอดรวมรายวันเป็นผลรวมจากช่องรายวัน ไม่เขียนทับยอดสรุปของชีต
          และไม่คำนวณยอดข้ามเดือน
        </p>
        {activeDay && (
          <section
            aria-label={`รายการวัสดุวันที่ ${activeDay.day}`}
            className="min-w-0 overflow-hidden rounded-lg border border-border"
          >
            <div className="space-y-1 border-b border-border px-3 py-3">
              <h3 className="text-sm font-semibold">
                รายการวัสดุวันที่ {activeDay.day} ·{" "}
                {dayRowCount.toLocaleString("th-TH")} รายการ
              </h3>
              {activeDay.outsidePeriod && (
                <p className="text-xs text-warning">
                  แสดงช่องนอกเดือนตามข้อมูลต้นฉบับ
                </p>
              )}
            </div>
            <Table
              className="min-w-212.5 text-xs sm:text-sm"
              containerProps={{
                className: "max-h-[48dvh] overflow-auto",
                tabIndex: 0,
                role: "region",
                "aria-label": "รายละเอียดวัสดุรายวัน",
              }}
            >
              <TableHeader variant="history" className="sticky top-0 z-10">
                <TableRow>
                  <TableHead className="min-w-64">รายละเอียด</TableHead>
                  <TableHead>หน่วยนับ</TableHead>
                  {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                    <TableHead key={field} className="text-right">
                      {CUSTOMER_MATERIALS_DAILY_LABELS[field]}
                    </TableHead>
                  ))}
                  <TableHead>แถว Excel</TableHead>
                  <TableHead>รหัสสินค้า</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {dayRows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={4 + CUSTOMER_MATERIALS_DAILY_FIELDS.length}
                      className="py-6 text-center text-muted-foreground"
                    >
                      ไม่พบข้อมูลรับ-จ่ายในวันนี้
                    </TableCell>
                  </TableRow>
                )}
                {dayRows.map(({ row, values }) => (
                  <TableRow key={reportRowKey(row)}>
                    <TableCell className="max-w-96 whitespace-normal wrap-break-word font-medium">
                      {displayValue(row.item.description)}
                    </TableCell>
                    <TableCell>
                      <WorkspaceUnitValue item={row.item} />
                    </TableCell>
                    {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                      <TableCell
                        key={field}
                        className="text-right tabular-nums"
                      >
                        {displayValue(values[field])}
                      </TableCell>
                    ))}
                    <TableCell className="tabular-nums">
                      {row.item.source_row > 0
                        ? row.item.source_row
                        : "เพิ่มเอง"}
                    </TableCell>
                    <TableCell>{displayValue(row.item.code)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2 text-xs">
              <p className="text-muted-foreground">
                แสดง{" "}
                {dayRowCount === 0 ? 0 : (currentDayPage - 1) * PAGE_SIZE + 1}–
                {Math.min(currentDayPage * PAGE_SIZE, dayRowCount)} จาก{" "}
                {dayRowCount.toLocaleString("th-TH")} รายการ
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentDayPage <= 1}
                  onClick={() => setDayPage(currentDayPage - 1)}
                >
                  ก่อนหน้า
                </Button>
                <span className="tabular-nums">
                  หน้า {currentDayPage}/{dayPageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentDayPage >= dayPageCount}
                  onClick={() => setDayPage(currentDayPage + 1)}
                >
                  ถัดไป
                </Button>
              </div>
            </div>
          </section>
        )}
      </div>
    </details>
  );
}

function ReportReadOnlyDetail({
  row,
  onClose,
}: {
  row: ReportRow;
  onClose: () => void;
}) {
  const period = requirePeriod(row.report_year_be, row.sheet_name);
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="max-h-[90dvh] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-4xl factory-itech-theme factory-stock-material-theme">
        <DialogTitle>{displayValue(row.item.description)}</DialogTitle>
        <DialogDescription>
          {period.label} ({row.sheet_name})
        </DialogDescription>
        <div className="grid gap-2 sm:grid-cols-3">
          {[
            ...PRIMARY_ITEM_COLUMNS,
            SALES_CUSTOMER_COLUMN,
            ...MATERIAL_IDENTIFICATION_COLUMNS,
            NO_ITEM_COLUMN,
          ].map(({ field, label }) => (
            <div
              key={field}
              className="min-w-0 rounded-lg border border-border p-3"
            >
              <p className="text-xs text-muted-foreground">{label}</p>
              <div className="wrap-break-word text-sm">
                {field === "unit" ? (
                  <WorkspaceUnitValue item={row.item} />
                ) : (
                  displayValue(row.item[field])
                )}
              </div>
            </div>
          ))}
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {CUSTOMER_MATERIALS_SUMMARY_FIELDS.map((field) => (
            <div key={field} className="rounded-lg border border-border p-3">
              <p className="text-xs text-muted-foreground">
                {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
              </p>
              <p className="wrap-break-word font-medium tabular-nums">
                {displayValue(row.summary[field])}
              </p>
            </div>
          ))}
        </div>
        <p className="whitespace-pre-wrap text-sm">
          {displayValue(row.remark)}
        </p>
        <Table
          className="min-w-140 text-xs"
          containerProps={{ className: "max-h-[40dvh] overflow-auto" }}
        >
          <TableHeader variant="history">
            <TableRow>
              <TableHead>วันที่</TableHead>
              {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                <TableHead key={field} className="text-right">
                  {CUSTOMER_MATERIALS_DAILY_LABELS[field]}
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {row.daily.map(({ day, values }) => (
              <TableRow key={day}>
                <TableCell>
                  {customerMaterialsReportDateForDay(row, day) ??
                    `${day} (${row.sheet_name})`}
                </TableCell>
                {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                  <TableCell key={field} className="text-right tabular-nums">
                    {displayValue(values[field])}
                  </TableCell>
                ))}
              </TableRow>
            ))}
            {row.daily.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={1 + CUSTOMER_MATERIALS_DAILY_FIELDS.length}
                  className="text-center text-muted-foreground"
                >
                  ไม่พบข้อมูลรับ-จ่าย
                </TableCell>
              </TableRow>
            )}
          </TableBody>
        </Table>
        <Button type="button" variant="outline" onClick={onClose}>
          ปิด
        </Button>
      </DialogContent>
    </Dialog>
  );
}

/* ---------------- workspace ---------------- */

export function StockCustomerMaterialsWorkspace() {
  const searchId = useId();
  const [loadRequest, setLoadRequest] = useState<LoadRequest>(() => ({
    name: customerMaterialsCarryoverSheetName(DEFAULT_YEAR),
    year: DEFAULT_YEAR,
  }));
  const selectedSheet = loadRequest.name;
  const selectedYear = loadRequest.year;
  const overviewSheet = customerMaterialsCarryoverSheetName(selectedYear);
  const periods = useMemo(
    () => customerMaterialsReportPeriodsForYear(selectedYear),
    [selectedYear],
  );
  const legacyEditorsSupported =
    legacySheetName(requestPeriod(loadRequest)) !== undefined;
  const [yearVersion, setYearVersion] = useState(0);
  const [yearResult, setYearResult] = useState<{
    version: number;
    years: number[];
    error: string;
  } | null>(null);
  const yearStatus = yearResult?.version === yearVersion ? yearResult : null;
  const years = [...new Set([selectedYear, ...(yearResult?.years ?? [])])].sort(
    (a, b) => b - a,
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadReportYears(controller.signal)
      .then((years) => {
        if (!controller.signal.aborted)
          setYearResult({ version: yearVersion, years, error: "" });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted)
          setYearResult((previous) => ({
            version: yearVersion,
            years: previous?.years ?? [],
            error: error instanceof Error ? error.message : LOAD_FAILED,
          }));
      });
    return () => controller.abort();
  }, [yearVersion]);
  const [selectedSo, setSelectedSo] =
    useState<CustomerMaterialsSoFilter>("ALL");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [dialog, setDialog] = useState<DialogState>(null);
  const [saveError, setSaveError] = useState("");
  const [notice, setNotice] = useState("");

  const [loaded, setLoaded] = useState<LoadedSheet | null>(null);
  const [loadFailure, setLoadFailure] = useState<LoadFailure | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [pendingLoad, setPendingLoad] = useState<LoadRequest | null>(null);
  const savingRef = useRef(false);
  const [annualResult, setAnnualResult] =
    useState<WorkspaceAnnualLoadResult | null>(null);
  const annualStatus =
    annualResult?.request === loadRequest &&
    annualResult.version === yearVersion
      ? annualResult
      : null;

  // Object identity distinguishes repeated loads of the same sheet.
  const active = loaded?.request === loadRequest ? loaded : null;
  const displayed =
    loaded && sameRequest(loaded.request, loadRequest) ? loaded : null;
  const sheet = displayed?.draft;
  const loadError =
    loadFailure?.request === loadRequest ? loadFailure.message : "";
  const isLoading = active === null && loadError === "";
  const isImportOpen = dialog?.kind === "IMPORT";
  const readOnly =
    active === null || isSaving || reloadRequired || isImportOpen;
  const hasUnsavedChanges = useMemo(
    () =>
      displayed !== null &&
      displayed.draft !== displayed.baseline.sheet &&
      JSON.stringify(displayed.draft.rows) !==
        JSON.stringify(displayed.baseline.sheet.rows),
    [displayed],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadSnapshot(requestPeriod(loadRequest), controller.signal)
      .then((baseline) => {
        if (controller.signal.aborted) return;
        setLoaded({ request: loadRequest, baseline, draft: baseline.sheet });
        setLoadFailure(null);
        setReloadRequired(false);
        // The create intent belongs to this exact, successfully loaded period.
        if (loadRequest.openCreate) {
          try {
            setDialog(createMaterialEditor(baseline.sheet));
          } catch (error) {
            setSaveError(error instanceof Error ? error.message : LOAD_FAILED);
          }
        }
      })
      .catch((error: unknown) => {
        if (controller.signal.aborted) return;
        setLoadFailure({
          request: loadRequest,
          message: error instanceof Error ? error.message : LOAD_FAILED,
        });
      });
    return () => controller.abort();
  }, [loadRequest]);

  useEffect(() => {
    if (loadRequest.name !== overviewSheet) return;
    const controller = new AbortController();
    void loadWorkspaceAnnualMonths(loadRequest.year, controller.signal)
      .then((months) => {
        if (!controller.signal.aborted) {
          setAnnualResult({
            request: loadRequest,
            version: yearVersion,
            months,
            error: "",
          });
        }
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setAnnualResult({
            request: loadRequest,
            version: yearVersion,
            months: null,
            error: error instanceof Error ? error.message : LOAD_FAILED,
          });
          controller.abort();
        }
      });
    return () => controller.abort();
  }, [loadRequest, overviewSheet, yearVersion]);

  useEffect(() => {
    if (!hasUnsavedChanges && !isSaving) return;
    function beforeUnload(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = "";
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [hasUnsavedChanges, isSaving]);

  const rows = useMemo(
    () => (sheet ? filterReportRows(sheet.rows, search, selectedSo) : []),
    [sheet, search, selectedSo],
  );
  const pageCount = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const currentPage = Math.min(page, pageCount);
  const visibleRows = rows.slice(
    (currentPage - 1) * PAGE_SIZE,
    currentPage * PAGE_SIZE,
  );
  // Summary scope follows the selected SO, not text search or pagination.
  // Keep the complete sheet untouched for draft editing and API writes.
  const summarySheet = useMemo(() => {
    if (!sheet || selectedSo === "ALL") return sheet;
    return {
      ...sheet,
      rows: filterReportRows(sheet.rows, "", selectedSo),
    };
  }, [sheet, selectedSo]);
  const summarySoLabel =
    selectedSo === "ALL"
      ? null
      : workspaceSoLabel(
          resolveCustomerMaterialsSoSheetName(selectedSo) ?? "UNASSIGNED",
        );
  const totals = useMemo(
    () => (summarySheet ? buildWorkspaceSheetSummary(summarySheet) : null),
    [summarySheet],
  );
  // Reuse the persisted carryover snapshot; never sum an unsaved draft or
  // present monthly totals alone while the carryover snapshot is unavailable.
  const savedCarryoverSheet =
    selectedSheet === overviewSheet ? active?.baseline.sheet : undefined;
  const annualSummary = useMemo(
    () =>
      annualStatus?.months && savedCarryoverSheet
        ? buildWorkspaceAnnualSummary(
            annualStatus.months,
            summarizeAnnualPeriod(savedCarryoverSheet),
            selectedSo,
          )
        : null,
    [annualStatus, savedCarryoverSheet, selectedSo],
  );
  const pendingDeletions = useMemo(
    () => (displayed ? pendingDeletedRows(displayed) : []),
    [displayed],
  );
  const period = requirePeriod(selectedYear, selectedSheet);
  const detailRow =
    dialog?.kind === "DETAIL"
      ? sheet?.rows.find((row) => reportRowKey(row) === dialog.key)
      : undefined;

  function clearFeedback() {
    setSaveError("");
    setNotice("");
  }

  function beginLoad(request: LoadRequest, fromCreatePicker = false) {
    if (
      savingRef.current ||
      (dialog !== null &&
        !(fromCreatePicker && dialog.kind === "CREATE_PERIOD"))
    ) {
      return;
    }
    if (fromCreatePicker) setDialog(null);
    clearFeedback();
    setPendingLoad(null);
    if (!sameRequest(request, loadRequest)) {
      // An accepted period switch discards only the previous local draft.
      setLoaded(null);
      setReloadRequired(false);
      setSearch("");
      setSelectedSo("ALL");
      setPage(1);
    }
    if (sameRequest(request, loadRequest)) {
      setYearVersion((version) => version + 1);
    }
    setLoadRequest(request);
  }

  function requestLoad(
    name: CustomerMaterialsReportSheetName,
    year = selectedYear,
  ) {
    if (savingRef.current || dialog !== null || pendingLoad !== null) return;
    const request = { name, year };
    if (hasUnsavedChanges) {
      setPendingLoad(request);
      return;
    }
    beginLoad(request);
  }

  function chooseSheet(value: string) {
    const next = resolveCustomerMaterialsReportPeriod(selectedYear, value);
    if (!next || next.sheet_name === selectedSheet) return;
    requestLoad(next.sheet_name);
  }

  function chooseYear(value: string) {
    const year = Number(value);
    if (
      !isCustomerMaterialsReportYear(year) ||
      !years.includes(year) ||
      year === selectedYear
    )
      return;
    requestLoad(customerMaterialsCarryoverSheetName(year), year);
  }

  function handleReload() {
    if (isLoading) return;
    requestLoad(selectedSheet);
  }

  function handleDiscard() {
    if (
      !active ||
      savingRef.current ||
      dialog !== null ||
      pendingLoad !== null ||
      !hasUnsavedChanges
    )
      return;
    setLoaded({ ...active, draft: active.baseline.sheet });
    setSaveError("");
    setNotice(
      "ยกเลิกการแก้ไขแล้ว คืนค่าจากข้อมูลที่โหลดหรือบันทึกสำเร็จล่าสุด",
    );
  }

  function handleSave() {
    if (
      !active ||
      readOnly ||
      savingRef.current ||
      dialog !== null ||
      pendingLoad !== null ||
      !hasUnsavedChanges
    )
      return;
    clearFeedback();
    try {
      const request = buildReportSaveRequest(active.baseline, active.draft);
      if (request.deleted_refs.length > 0) {
        setDialog({
          kind: "SAVE_DELETE",
          snapshot: active,
          deletedRefs: request.deleted_refs,
        });
        return;
      }
      void persistDraft(active, []);
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : UNCERTAIN_SAVE);
    }
  }

  async function persistDraft(
    target: LoadedSheet,
    confirmedDeletedRefs: readonly string[],
  ) {
    if (
      active !== target ||
      readOnly ||
      savingRef.current ||
      pendingLoad !== null ||
      !hasUnsavedChanges
    )
      return;
    if (confirmedDeletedRefs.length > 0) {
      if (
        dialog?.kind !== "SAVE_DELETE" ||
        dialog.snapshot !== target ||
        dialog.deletedRefs !== confirmedDeletedRefs
      )
        return;
    } else if (dialog !== null) return;

    savingRef.current = true;
    setIsSaving(true);
    setDialog(null);
    clearFeedback();
    try {
      const saved = await saveSnapshot(
        target.baseline,
        target.draft,
        confirmedDeletedRefs,
      );
      const baseline: ReportSnapshot = {
        sheet: saved.sheet,
        revision: saved.revision,
      };
      setLoaded({ request: target.request, baseline, draft: baseline.sheet });
      setYearVersion((version) => version + 1);
      setNotice(
        `บันทึกลงฐานข้อมูลสำเร็จ · เพิ่ม ${saved.inserted} · แก้ไข ${saved.updated} · ลบถาวร ${saved.deleted} รายการ`,
      );
    } catch (error) {
      if (error instanceof CustomerMaterialsApiError && error.reloadRequired) {
        setReloadRequired(true);
      }
      setSaveError(error instanceof Error ? error.message : UNCERTAIN_SAVE);
    } finally {
      savingRef.current = false;
      setIsSaving(false);
    }
  }

  function confirmHardDeleteSave() {
    if (dialog?.kind !== "SAVE_DELETE") return;
    void persistDraft(dialog.snapshot, dialog.deletedRefs);
  }

  function chooseSo(value: string) {
    if (
      value !== "ALL" &&
      value !== "UNASSIGNED" &&
      !isCustomerMaterialsCanonicalSoSheetName(value)
    ) {
      return;
    }
    clearFeedback();
    setSelectedSo(value);
    setPage(1);
  }

  /* ---------------- Excel import ---------------- */

  function openImportExcel() {
    if (
      !active ||
      readOnly ||
      savingRef.current ||
      dialog !== null ||
      pendingLoad !== null ||
      hasUnsavedChanges
    ) {
      return;
    }

    clearFeedback();
    setDialog({ kind: "IMPORT", sheetName: selectedSheet, year: selectedYear });
  }

  function handleImportOpenChange(open: boolean) {
    if (!open && dialog?.kind === "IMPORT") {
      setDialog(null);
    }
  }

  function handleImported(
    imported: number,
    sheets: readonly CustomerMaterialsReportImportSheetResult[],
    reportYearBe: number,
  ) {
    if (dialog?.kind !== "IMPORT") return;
    const target = chooseImportedSheet(
      { name: dialog.sheetName, year: dialog.year },
      sheets,
      reportYearBe,
    );
    if (target === undefined) {
      handleImportReloadRequired("ไม่พบงวดที่นำเข้าสำเร็จ กรุณาโหลดข้อมูลใหม่");
      return;
    }

    // The dialog has already verified the whole-workbook result. Fetch the
    // persisted sheet, not the Preview rows, and keep the dialog session
    // mounted until the user closes the success message.
    setSelectedSo("ALL");
    setSearch("");
    setPage(1);
    setSaveError("");
    setNotice(
      `นำเข้า Excel สำเร็จ: ${imported.toLocaleString("th-TH")} รายการ · ${sheets.length.toLocaleString("th-TH")} ชีต (${sheets.map((sheet) => sheet.sheet_name).join(", ")}) · เปิด ${requirePeriod(reportYearBe, target).label}`,
    );
    setLoaded(null);
    setLoadFailure(null);
    // While the fresh request is pending, active is null and edits are disabled.
    setReloadRequired(false);
    setYearVersion((version) => version + 1);
    setLoadRequest({ name: target, year: reportYearBe });
  }

  function handleImportReloadRequired(message: string) {
    setReloadRequired(true);
    setNotice("");
    setSaveError(message);
  }

  function openCreate() {
    if (
      readOnly ||
      !active ||
      !sheet ||
      savingRef.current ||
      dialog !== null ||
      pendingLoad !== null
    ) {
      return;
    }
    clearFeedback();
    if (selectedSheet === overviewSheet) {
      // Never silently discard a local draft when moving to a target month.
      if (hasUnsavedChanges) return;
      setDialog({ kind: "CREATE_PERIOD", year: selectedYear });
      return;
    }
    try {
      setDialog(createMaterialEditor(sheet));
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : LOAD_FAILED);
    }
  }

  function confirmCreatePeriod(name: CustomerMaterialsReportSheetName) {
    if (
      dialog?.kind !== "CREATE_PERIOD" ||
      dialog.year !== selectedYear ||
      selectedSheet !== overviewSheet ||
      !active ||
      readOnly ||
      savingRef.current ||
      pendingLoad !== null ||
      hasUnsavedChanges
    ) {
      return;
    }
    const target = resolveCustomerMaterialsReportPeriod(dialog.year, name);
    if (!target || target.month === null) return;
    beginLoad(
      {
        name: target.sheet_name,
        year: target.report_year_be,
        openCreate: true,
      },
      true,
    );
  }

  function openMaterialEditor(row: ReportRow, returnToDetail = false) {
    if (
      readOnly ||
      !sheet ||
      savingRef.current ||
      selectedSheet === overviewSheet ||
      pendingLoad !== null ||
      (dialog !== null && dialog.kind !== "DETAIL") ||
      !samePeriod(row, sheetPeriod(sheet))
    ) {
      return;
    }
    clearFeedback();
    setDialog({
      kind: "MATERIAL",
      mode: "EDIT",
      row,
      snapshot: sheet,
      returnToDetail,
    });
  }

  function openDailyEditor(row: ReportRow, day: number) {
    if (
      readOnly ||
      !sheet ||
      savingRef.current ||
      !legacyEditorsSupported ||
      !customerMaterialsReportDaysInPeriod(row).includes(day)
    )
      return;
    clearFeedback();
    setDialog({
      kind: "DAILY",
      row,
      day,
      snapshot: sheet,
      returnToDetail: true,
    });
  }

  function openCountEditor(row: ReportRow, returnToDetail = false) {
    if (readOnly || !sheet || savingRef.current || !legacyEditorsSupported)
      return;
    clearFeedback();
    setDialog({ kind: "COUNT", row, snapshot: sheet, returnToDetail });
  }

  function openDelete(row: ReportRow) {
    if (readOnly || !sheet || savingRef.current) return;
    clearFeedback();
    setDialog({ kind: "DELETE", row, snapshot: sheet });
  }

  function closeEditor() {
    setSaveError("");
    if (
      dialog &&
      (dialog.kind === "MATERIAL" ||
        dialog.kind === "DAILY" ||
        dialog.kind === "COUNT") &&
      dialog.returnToDetail
    ) {
      setDialog({ kind: "DETAIL", key: reportRowKey(dialog.row) });
    } else {
      setDialog(null);
    }
  }

  /** Stage manual edits only. The main Save button persists these edits. */
  function stageSheet(nextSheet: ReportSheet, expectedSnapshot: ReportSheet) {
    if (readOnly || !active || savingRef.current) {
      throw new Error("ระบบยังไม่พร้อมแก้ไขข้อมูล กรุณาโหลดข้อมูลใหม่");
    }
    if (
      !samePeriod(sheetPeriod(nextSheet), requestPeriod(loadRequest)) ||
      active.draft !== expectedSnapshot
    ) {
      throw new Error(
        "ข้อมูลมีการเปลี่ยนแปลง กรุณาปิดฟอร์มและเปิดใหม่ก่อนบันทึก",
      );
    }
    setLoaded({ ...active, draft: nextSheet });
  }

  function saveEditor(editedRow: CustomerMaterialsRow | ReportRow) {
    if (
      !sheet ||
      !dialog ||
      (dialog.kind !== "MATERIAL" &&
        dialog.kind !== "DAILY" &&
        dialog.kind !== "COUNT")
    )
      return;
    clearFeedback();
    try {
      const reportMode = "report_year_be" in editedRow;
      if (reportMode !== (dialog.kind === "MATERIAL")) {
        throw new Error(UNCERTAIN_SAVE);
      }
      const row =
        "report_year_be" in editedRow
          ? editedRow
          : fromLegacyRow(editedRow, sheetPeriod(sheet));
      if (!isReportRow(row, sheetPeriod(sheet))) {
        throw new Error(UNCERTAIN_SAVE);
      }
      const key = reportRowKey(row);
      if (
        !samePeriod(row, requestPeriod(loadRequest)) ||
        key !== reportRowKey(dialog.row)
      ) {
        throw new Error("รายการวัสดุไม่ตรงกับฟอร์มที่เปิดอยู่");
      }
      const current = sheet.rows.find(
        (existing) => reportRowKey(existing) === key,
      );
      let nextSheet: ReportSheet;
      let message: string;

      if (dialog.kind === "MATERIAL") {
        nextSheet = upsertReportMaterialRow(sheet, row, dialog.mode);
        message =
          dialog.mode === "CREATE"
            ? "เพิ่มวัสดุลงฉบับร่างแล้ว"
            : "แก้ไขวัสดุในฉบับร่างแล้ว";
      } else {
        if (!current) throw new Error("ไม่พบรายการวัสดุที่ต้องการบันทึก");
        // Dedicated editors may only modify their own group of fields.
        if (dialog.kind === "DAILY") {
          nextSheet = fromLegacySheet(
            replaceCustomerMaterialsRow(toLegacySheet(sheet), {
              ...toLegacyRow(current),
              daily: row.daily,
            }),
            sheetPeriod(sheet),
          );
          message = "บันทึกรับ-จ่ายวัสดุลงฉบับร่างแล้ว";
        } else {
          const counted = updateCustomerMaterialsCount(toLegacyRow(current), {
            physical_count: row.summary.physical_count,
            count_difference: row.summary.count_difference,
            remark: row.remark,
          });
          nextSheet = fromLegacySheet(
            replaceCustomerMaterialsRow(toLegacySheet(sheet), counted),
            sheetPeriod(sheet),
          );
          message = "บันทึกตรวจนับวัสดุลงฉบับร่างแล้ว";
        }
      }

      stageSheet(nextSheet, dialog.snapshot);
      setNotice(
        `${message} กรุณากดบันทึกข้อมูลจากหน้าหลักเพื่อจัดเก็บลงฐานข้อมูล`,
      );
      if (dialog.kind === "MATERIAL") {
        setSearch("");
        // Locate the saved row within the filtered table, not the full sheet.
        // Use the same group order as the paginated table.
        let matchingRows = filterReportRows(nextSheet.rows, "", selectedSo);
        let index = matchingRows.findIndex(
          (existing) => reportRowKey(existing) === key,
        );
        if (index === -1) {
          // A newly created/reassigned row can be outside the selected SO.
          // Show all groups so the saved item remains visible.
          setSelectedSo("ALL");
          matchingRows = filterReportRows(nextSheet.rows, "", "ALL");
          index = matchingRows.findIndex(
            (existing) => reportRowKey(existing) === key,
          );
        }
        setPage(Math.max(1, Math.floor(index / PAGE_SIZE) + 1));
      }
      closeEditor();
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "ไม่สามารถบันทึกข้อมูลได้",
      );
    }
  }

  function confirmDelete() {
    if (!sheet || dialog?.kind !== "DELETE") return;
    clearFeedback();
    try {
      const key = reportRowKey(dialog.row);
      if (!sheet.rows.some((row) => reportRowKey(row) === key)) {
        throw new Error("ไม่พบรายการวัสดุที่ต้องการลบ");
      }
      const wasSaved = active?.baseline.sheet.rows.some(
        (row) => reportRowKey(row) === key,
      );
      stageSheet(
        {
          ...sheet,
          rows: sheet.rows.filter((row) => reportRowKey(row) !== key),
        },
        dialog.snapshot,
      );
      setDialog(null);
      setPage(currentPage);
      setNotice(
        wasSaved
          ? "นำวัสดุออกจากฉบับร่างแล้ว จะลบถาวรเมื่อยืนยันบันทึกข้อมูล"
          : "นำวัสดุที่ยังไม่ได้บันทึกออกจากฉบับร่างแล้ว ไม่มีการลบข้อมูลในฐานข้อมูล",
      );
    } catch (error) {
      setSaveError(
        error instanceof Error ? error.message : "ไม่สามารถลบข้อมูลได้",
      );
    }
  }

  return (
    <div className="min-w-0 space-y-5 factory-itech-theme factory-stock-material-theme">
      <PageHeader
        title="วัสดุคงเหลือลูกค้า"
        description="จัดการวัสดุของลูกค้า ยอดสรุป รับ-จ่ายรายวัน และตรวจนับ แยกตามงวดข้อมูล"
        actions={
          <>
            <Badge variant="outline">ฐานข้อมูล</Badge>{" "}
            <Button
              type="button"
              variant="outline"
              disabled={
                readOnly ||
                dialog !== null ||
                pendingLoad !== null ||
                hasUnsavedChanges
              }
              title={
                hasUnsavedChanges
                  ? "กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนนำเข้า Excel"
                  : "นำเข้า Excel ทุกชีตที่มีในไฟล์"
              }
              onClick={openImportExcel}
              className="w-full xl:w-auto"
            >
              <FileSpreadsheet
                className="size-4 text-success"
                aria-hidden="true"
              />
              นำเข้า Excel
            </Button>
            <Button
              variant="outline"
              type="button"
              disabled={
                readOnly ||
                !sheet ||
                dialog !== null ||
                pendingLoad !== null ||
                (selectedSheet === overviewSheet && hasUnsavedChanges)
              }
              onClick={openCreate}
              className="w-full xl:w-auto"
            >
              <Plus className="size-4" aria-hidden="true" /> เพิ่มวัสดุ
            </Button>
          </>
        }
      />

      {loadError && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {loadError}
        </p>
      )}
      {reloadRequired && (
        <p
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          ระบบยังไม่ยืนยันสถานะการบันทึกหรือข้อมูลมีการเปลี่ยนแปลง
          ฉบับร่างยังอยู่ กรุณาตรวจสอบข้อมูลและโหลดข้อมูลใหม่ก่อนบันทึกอีกครั้ง
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg border border-success/30 bg-success/5 p-3 text-sm text-success"
        >
          {notice}
        </p>
      )}
      {saveError && (
        <p
          role="alert"
          className="fixed right-4 bottom-4 z-1000 max-w-[calc(100vw-2rem)] rounded-lg border border-destructive/30 bg-background p-4 text-sm text-destructive shadow-lg sm:max-w-sm"
        >
          {saveError}
        </p>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <div className="flex items-center gap-3">
          <Boxes className="size-5 shrink-0 text-primary" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="font-semibold">
              {selectedSheet === overviewSheet
                ? `ภาพรวมทั้งหมด · ปี ${selectedYear}`
                : `${period.label} (${selectedSheet})`}
            </p>
            <p className="text-xs text-muted-foreground">
              {sheet?.report_caption ||
                (isLoading ? "กำลังโหลดข้อมูล..." : "ยังไม่ได้โหลดข้อมูล")}
            </p>
            {sheet?.period_caption && (
              <p className="text-xs text-muted-foreground">
                ข้อความงวดตาม Excel: {sheet.period_caption}
              </p>
            )}
          </div>
        </div>
        <Badge variant="secondary">
          {isSaving
            ? "กำลังบันทึก"
            : isLoading
              ? "กำลังโหลด"
              : loadError || reloadRequired
                ? "ต้องโหลดข้อมูลใหม่"
                : hasUnsavedChanges
                  ? "มีการแก้ไขที่ยังไม่ได้บันทึก"
                  : "ข้อมูลที่บันทึกแล้ว"}
        </Badge>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-card p-4">
        <p className="text-xs leading-relaxed text-muted-foreground">
          เพิ่ม แก้ไข รับ-จ่าย ตรวจนับ และลบในฉบับร่างก่อน
          แล้วกดบันทึกข้อมูลเพื่อจัดเก็บลงฐานข้อมูลพร้อมกัน
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={
              isLoading || isSaving || dialog !== null || pendingLoad !== null
            }
            onClick={handleReload}
          >
            <RefreshCw className="size-4" aria-hidden="true" /> โหลดข้อมูลใหม่
          </Button>
          <Button
            type="button"
            variant="outline"
            disabled={
              !active ||
              !hasUnsavedChanges ||
              isSaving ||
              dialog !== null ||
              pendingLoad !== null
            }
            onClick={handleDiscard}
          >
            <RotateCcw className="size-4" aria-hidden="true" /> ยกเลิกการแก้ไข
          </Button>
          <Button
            type="button"
            disabled={
              readOnly ||
              !hasUnsavedChanges ||
              dialog !== null ||
              pendingLoad !== null
            }
            onClick={handleSave}
          >
            <Save className="size-4" aria-hidden="true" />
            {isSaving ? "กำลังบันทึก..." : "บันทึกข้อมูล"}
          </Button>
        </div>
      </div>

      {hasUnsavedChanges && (
        <p className="text-xs text-muted-foreground">
          กรุณาบันทึกหรือยกเลิกการแก้ไขก่อนนำเข้า Excel
        </p>
      )}

      {pendingDeletions.length > 0 && (
        <p
          role="status"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          รายการรอลบถาวรเมื่อบันทึก:{" "}
          {pendingDeletions.length.toLocaleString("th-TH")} รายการ
        </p>
      )}

      <section
        aria-label="ตัวกรองวัสดุคงเหลือลูกค้า"
        className="min-w-0 space-y-3 rounded-xl border border-border bg-card p-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0 space-y-1">
            <h2 className="text-sm font-semibold">ตัวกรองวัสดุคงเหลือลูกค้า</h2>
            <p className="text-xs text-muted-foreground">
              เลือกปี เดือน และค้นหารายการวัสดุจากฐานข้อมูล
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={
              isSaving ||
              dialog !== null ||
              pendingLoad !== null ||
              (selectedSo === "ALL" && search === "")
            }
            title="ล้างกลุ่ม SO และคำค้นหา โดยคงปีและเดือนที่เลือกไว้"
            onClick={() => {
              setSelectedSo("ALL");
              setSearch("");
              setPage(1);
            }}
          >
            <RotateCcw className="size-4" aria-hidden="true" /> ล้างตัวกรอง
          </Button>
        </div>

        <div className="grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,2fr)]">
          <SelectField
            selectContentClassName="factory-itech-theme"
            label="ปี (พ.ศ.)"
            value={String(selectedYear)}
            options={years.map((year) => ({
              value: String(year),
              label: String(year),
            }))}
            onChange={chooseYear}
            disabled={isSaving || dialog !== null || pendingLoad !== null}
          />
          <SelectField
            selectContentClassName="factory-itech-theme"
            label="เดือน"
            value={selectedSheet}
            options={periods.map(({ sheet_name: name, label }) => ({
              value: name,
              label:
                name === overviewSheet
                  ? "ภาพรวมทั้งหมด"
                  : label.replace(` ${selectedYear}`, ""),
            }))}
            onChange={chooseSheet}
            disabled={isSaving || dialog !== null || pendingLoad !== null}
          />
          <SelectField
            selectContentClassName="factory-itech-theme"
            label="กลุ่ม SO"
            value={selectedSo}
            onChange={chooseSo}
            options={SO_OPTIONS}
          />
          <div className="grid min-w-0 gap-2">
            <Label htmlFor={searchId}>ค้นหาวัสดุ</Label>
            <div className="relative min-w-0">
              <Search
                className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                aria-hidden="true"
              />
              <Input
                id={searchId}
                type="search"
                autoComplete="off"
                className="w-full pl-9"
                value={search}
                placeholder="ค้นหา SO ลูกค้า รหัสสินค้า รายละเอียด หรือหน่วยนับ"
                onChange={(event) => {
                  setSearch(event.currentTarget.value);
                  setPage(1);
                }}
              />
            </div>
          </div>
        </div>

        {yearStatus === null && (
          <p role="status" className="text-xs text-muted-foreground">
            กำลังโหลดรายชื่อปี...
          </p>
        )}
        {yearStatus?.error && (
          <div
            role="alert"
            className="flex flex-wrap items-center gap-2 text-xs text-destructive"
          >
            <span>{yearStatus.error}</span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setYearVersion((version) => version + 1)}
            >
              <RefreshCw className="size-4" aria-hidden="true" /> โหลดปีใหม่
            </Button>
          </div>
        )}
        <div className="space-y-1 border-t border-border pt-3 text-xs text-muted-foreground">
          <p>
            {selectedSheet === overviewSheet
              ? `ตารางภาพรวมรวมข้อมูลยอดยกมา ${selectedYear - 1} และทุกเดือนของปี ${selectedYear} ตามกลุ่ม SO ที่เลือก`
              : `แสดงข้อมูลตามงวด ${period.label}`}
          </p>
          <p>ล้างตัวกรองจะล้างเฉพาะกลุ่ม SO และคำค้นหา ไม่เปลี่ยนปีหรือเดือน</p>
        </div>
      </section>

      {!legacyEditorsSupported && selectedSheet !== overviewSheet && (
        <p className="rounded-lg border border-border bg-muted/25 p-3 text-sm text-muted-foreground">
          เพิ่มและแก้ไขวัสดุในงวดรายเดือนได้
          แต่ฟอร์มรับ-จ่ายและตรวจนับเดิมยังไม่รองรับงวดนี้
        </p>
      )}

      {selectedSheet === overviewSheet && (
        <>
          <WorkspaceAnnualMaterialsTable
            key={`${selectedYear}:${selectedSo}:${search}`}
            year={selectedYear}
            soLabel={summarySoLabel}
            report={annualSummary}
            error={annualStatus?.error || loadError}
            search={search}
          />
        </>
      )}

      {selectedSheet !== overviewSheet && (
        <section
          aria-label="ตารางวัสดุคงเหลือลูกค้า"
          className="min-w-0 space-y-4"
        >
          <div className="rounded-xl border border-border bg-card">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border p-4">
              <div className="space-y-1">
                <h2 className="font-semibold">
                  รายการวัสดุคงเหลือ · {period.label}
                </h2>
                <p className="text-xs text-muted-foreground">
                  แสดงรายละเอียดตามข้อมูลที่บันทึกไว้ ·
                  {summarySoLabel
                    ? `แถวรวมท้ายตารางเป็นยอดกลุ่ม ${summarySoLabel}`
                    : "แถวรวมท้ายตารางเป็นยอดทั้งงวด"}{" "}
                  ไม่ขึ้นกับการค้นหาหรือแบ่งหน้า
                </p>
                <p className="text-xs text-muted-foreground">
                  หน่วยนับแสดงชื่อ Master ที่บันทึกอ้างอิงไว้
                  พร้อมข้อความต้นฉบับ หากยังไม่เชื่อม Master จะแสดงหน่วยเดิม
                  ไม่แปลงหน่วยหรือยอดจำนวน
                </p>
              </div>
              {summarySheet && (
                <Badge variant="outline">
                  {summarySoLabel && `${summarySoLabel} · `}
                  {summarySheet.rows.length.toLocaleString("th-TH")} รายการ
                </Badge>
              )}
            </div>
            {summarySheet && totals && (
              <div className="border-b border-border p-4">
                <WorkspaceSummaryCards
                  sheet={summarySheet}
                  totals={totals}
                  soLabel={summarySoLabel}
                  draft={hasUnsavedChanges}
                  stale={active === null || reloadRequired}
                />
              </div>
            )}
            <div
              className="max-h-[65dvh] overflow-auto"
              tabIndex={0}
              role="region"
              aria-label="ตารางวัสดุแบบเลื่อนแนวนอนและแนวตั้ง"
            >
              <Table className="min-w-[2000px] text-xs">
                <TableHeader variant="history" className="sticky top-0 z-10">
                  <TableRow>
                    {MATERIAL_TABLE_PRIMARY_COLUMNS.map(({ field, label }) => (
                      <TableHead
                        key={field}
                        className={
                          field === "description" ? "min-w-72" : "min-w-24"
                        }
                      >
                        {label}
                      </TableHead>
                    ))}
                    {MATERIAL_TABLE_SUMMARY_FIELDS.map((field) => (
                      <TableHead key={field} className="min-w-24 text-right">
                        {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
                      </TableHead>
                    ))}
                    <TableHead className="min-w-40">หมายเหตุ</TableHead>
                    <TableHead className="min-w-44 text-center">
                      จัดการ
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {visibleRows.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={MATERIAL_TABLE_COLUMN_COUNT}
                        className="py-10 text-center text-sm text-muted-foreground"
                      >
                        {!sheet
                          ? isLoading
                            ? "กำลังโหลดข้อมูลจากฐานข้อมูล..."
                            : "ยังไม่สามารถแสดงข้อมูลได้ กรุณาโหลดข้อมูลใหม่"
                          : search.trim() || selectedSo !== "ALL"
                            ? "ไม่พบวัสดุที่ตรงกับตัวกรอง"
                            : "ยังไม่มีรายการวัสดุในงวดนี้"}
                      </TableCell>
                    </TableRow>
                  )}
                  {visibleRows.map((row) => {
                    const key = reportRowKey(row);
                    const name = row.item.description || "วัสดุไม่มีรายละเอียด";
                    const group = workspaceSoGroup(row);
                    const label = workspaceSoLabel(group);
                    return (
                      <TableRow key={key}>
                        {MATERIAL_TABLE_PRIMARY_COLUMNS.map(({ field }) => (
                          <TableCell
                            key={field}
                            className={
                              field === "description"
                                ? "max-w-96 whitespace-normal wrap-break-word font-medium"
                                : "max-w-48 whitespace-normal wrap-break-word"
                            }
                          >
                            {field === "unit" ? (
                              <WorkspaceUnitValue item={row.item} />
                            ) : field === "sales_customer" ? (
                              <div className="min-w-0 space-y-0.5 whitespace-normal wrap-break-word">
                                <span className="block font-medium">
                                  {label}
                                </span>
                                {/* {row.item.sales_customer?.trim() &&
                                  row.item.sales_customer.trim() !== label && (
                                    <span className="block text-xs text-muted-foreground">
                                      ต้นฉบับ:{" "}
                                      {displayValue(row.item.sales_customer)}
                                    </span>
                                  )} */}
                              </div>
                            ) : (
                              displayValue(row.item[field])
                            )}
                          </TableCell>
                        ))}
                        {MATERIAL_TABLE_SUMMARY_FIELDS.map((field) => (
                          <TableCell
                            key={field}
                            className={
                              field === "remaining_quantity"
                                ? "max-w-40 whitespace-normal wrap-break-word text-right font-semibold tabular-nums"
                                : "max-w-40 whitespace-normal wrap-break-word text-right tabular-nums"
                            }
                          >
                            {displayValue(row.summary[field])}
                          </TableCell>
                        ))}
                        <TableCell className="max-w-56 whitespace-pre-wrap wrap-break-word">
                          {displayValue(row.remark)}
                        </TableCell>
                        <TableCell>
                          <RowActionMenu contentClassName="factory-itech-theme factory-stock-material-theme">
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              aria-label={`ดูรายละเอียด ${name}`}
                              title="ดูรายละเอียดและรับ-จ่ายรายวัน"
                              onClick={() => {
                                clearFeedback();
                                setDialog({ kind: "DETAIL", key });
                              }}
                            >
                              <Eye className="size-4" aria-hidden="true" />
                            </Button>
                            <RowActionItem
                              type="button"
                              disabled={readOnly}
                              aria-label={`แก้ไข ${name}`}
                              title="แก้ไขวัสดุ"
                              onClick={() => openMaterialEditor(row)}
                            >
                              <Pencil className="size-4" aria-hidden="true" />
                              แก้ไขวัสดุ
                            </RowActionItem>
                            <RowActionItem
                              type="button"
                              disabled={readOnly || !legacyEditorsSupported}
                              aria-label={`ตรวจนับ ${name}`}
                              title="บันทึกตรวจนับ"
                              onClick={() => openCountEditor(row)}
                            >
                              <ClipboardCheck
                                className="size-4"
                                aria-hidden="true"
                              />
                              บันทึกตรวจนับ
                            </RowActionItem>
                            <RowActionItem
                              type="button"
                              disabled={readOnly}
                              aria-label={`ลบ ${name}`}
                              title="ลบวัสดุ"
                              onClick={() => openDelete(row)}
                              className="w-full justify-start text-destructive"
                            >
                              <Trash2 className="size-4" aria-hidden="true" />
                              ลบวัสดุ
                            </RowActionItem>
                          </RowActionMenu>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                  {summarySheet && totals && summarySheet.rows.length > 0 && (
                    <TableRow className="border-t border-border bg-muted/40 font-semibold">
                      <TableCell
                        colSpan={MATERIAL_TABLE_PRIMARY_COLUMNS.length}
                        className="whitespace-normal"
                      >
                        {summarySoLabel
                          ? `รวม ${summarySoLabel}`
                          : "รวมทั้งงวด"}{" "}
                        ({summarySheet.rows.length.toLocaleString("th-TH")}{" "}
                        รายการ)
                      </TableCell>
                      {totals.summary
                        .filter(({ field }) =>
                          MATERIAL_TABLE_SUMMARY_FIELDS.includes(field),
                        )
                        .map(({ field, quantity }) => (
                          <TableCell
                            key={field}
                            className="text-right tabular-nums"
                          >
                            <WorkspaceQuantity quantity={quantity} />
                          </TableCell>
                        ))}
                      <TableCell colSpan={2} />
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-4 py-3 text-sm">
              <p className="text-muted-foreground">
                แสดง {rows.length === 0 ? 0 : (currentPage - 1) * PAGE_SIZE + 1}
                –{Math.min(currentPage * PAGE_SIZE, rows.length)} จาก{" "}
                {rows.length.toLocaleString("th-TH")} รายการ
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage <= 1}
                  onClick={() => setPage(currentPage - 1)}
                >
                  ก่อนหน้า
                </Button>
                <span className="min-w-18 text-center tabular-nums">
                  หน้า {currentPage}/{pageCount}
                </span>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={currentPage >= pageCount}
                  onClick={() => setPage(currentPage + 1)}
                >
                  ถัดไป
                </Button>
              </div>
            </div>
          </div>
          {summarySheet && totals && (
            <WorkspaceDailySummary
              key={`${customerMaterialsReportPeriodKey(sheetPeriod(summarySheet))}:${selectedSo}`}
              sheet={summarySheet}
              totals={totals}
              soLabel={summarySoLabel}
            />
          )}
          <p className="text-xs text-muted-foreground">
            การแก้ไขด้วยฟอร์มจะถูกจัดเก็บลงฐานข้อมูลเมื่อกดบันทึกจากหน้าหลัก
            การนำเข้า Excel ใช้ขั้นตอนตรวจสอบและยืนยันแยกต่างหาก ไม่แก้ไข Excel
            ต้นฉบับ และไม่คำนวณยอดข้ามเดือนอัตโนมัติ
          </p>
        </section>
      )}

      {dialog?.kind === "IMPORT" && (
        <StockCustomerMaterialsImportDialog
          open
          onOpenChange={handleImportOpenChange}
          sheetName={dialog.sheetName}
          reportYearBe={dialog.year}
          onImported={handleImported}
          onReloadRequired={handleImportReloadRequired}
        />
      )}

      {pendingLoad && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setPendingLoad(null);
          }}
        >
          <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md factory-itech-theme factory-stock-material-theme">
            <DialogTitle>มีข้อมูลที่ยังไม่ได้บันทึก</DialogTitle>
            <DialogDescription>
              {sameRequest(pendingLoad, loadRequest)
                ? "การโหลดข้อมูลใหม่สำเร็จจะแทนที่ฉบับร่างปัจจุบัน หากต้องการเก็บฉบับร่าง กรุณากลับไปตรวจสอบก่อน"
                : "การเปลี่ยนงวดจะทิ้งฉบับร่างของงวดปัจจุบันโดยไม่บันทึกลงฐานข้อมูล"}
            </DialogDescription>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => setPendingLoad(null)}
              >
                กลับไปตรวจสอบ
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={isSaving}
                onClick={() => beginLoad(pendingLoad)}
              >
                {sameRequest(pendingLoad, loadRequest)
                  ? "โหลดข้อมูลใหม่"
                  : "ทิ้งฉบับร่างและเปลี่ยนงวด"}
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {detailRow && legacyEditorsSupported && (
        <CustomerMaterialsDetail
          row={toLegacyRow(detailRow)}
          readOnly={readOnly}
          onEditMaterial={() => openMaterialEditor(detailRow, true)}
          onEditDaily={(day) => openDailyEditor(detailRow, day)}
          onEditCount={() => openCountEditor(detailRow, true)}
          onClose={() => setDialog(null)}
        />
      )}
      {detailRow && !legacyEditorsSupported && (
        <ReportReadOnlyDetail row={detailRow} onClose={() => setDialog(null)} />
      )}
      {dialog?.kind === "CREATE_PERIOD" && (
        <WorkspaceCreatePeriodDialog
          year={dialog.year}
          onSelect={confirmCreatePeriod}
          onCancel={() => setDialog(null)}
        />
      )}
      {dialog?.kind === "MATERIAL" && (
        <CustomerMaterialsForm
          row={dialog.row}
          mode={dialog.mode}
          onSave={saveEditor}
          onCancel={closeEditor}
        />
      )}
      {dialog?.kind === "DAILY" && legacyEditorsSupported && (
        <CustomerMaterialsDailyForm
          row={toLegacyRow(dialog.row)}
          initialDay={dialog.day}
          onSave={saveEditor}
          onCancel={closeEditor}
        />
      )}
      {dialog?.kind === "COUNT" && legacyEditorsSupported && (
        <CustomerMaterialsCountForm
          row={toLegacyRow(dialog.row)}
          onSave={saveEditor}
          onCancel={closeEditor}
        />
      )}
      {dialog?.kind === "DELETE" && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) closeEditor();
          }}
        >
          <DialogContent className="w-[calc(100vw-2rem)] sm:max-w-md factory-itech-theme factory-stock-material-theme">
            <DialogTitle>นำวัสดุออกจากฉบับร่าง</DialogTitle>
            <DialogDescription>
              นำวัสดุและข้อมูลรับ-จ่ายของงวดที่เลือกออกจากฉบับร่าง
              หากเคยบันทึกไว้แล้ว
              ระบบจะลบถาวรเมื่อยืนยันบันทึกจากหน้าหลักเท่านั้น
              สามารถยกเลิกการแก้ไขเพื่อคืนรายการก่อนบันทึกได้
              โดยไม่กระทบงวดอื่นหรือ Excel ต้นฉบับ
            </DialogDescription>
            <div className="space-y-1 rounded-lg border border-border bg-muted/25 p-4">
              <p className="wrap-break-word font-semibold">
                {displayValue(dialog.row.item.description)}
              </p>
              <p className="text-xs text-muted-foreground">
                {
                  requirePeriod(
                    dialog.row.report_year_be,
                    dialog.row.sheet_name,
                  ).label
                }{" "}
                · รหัสสินค้า: {displayValue(dialog.row.item.code)} · รับ-จ่าย{" "}
                {dialog.row.daily.length} วัน
              </p>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button type="button" variant="outline" onClick={closeEditor}>
                ยกเลิก
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={readOnly}
                onClick={confirmDelete}
              >
                นำออกจากฉบับร่าง
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {dialog?.kind === "SAVE_DELETE" && (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open && !savingRef.current) setDialog(null);
          }}
        >
          <DialogContent className="max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] overflow-y-auto sm:max-w-lg factory-itech-theme factory-stock-material-theme">
            <DialogTitle>ยืนยันบันทึกและลบวัสดุถาวร</DialogTitle>
            <DialogDescription>
              รายการที่แสดงด้านล่างจะถูกลบถาวรพร้อมยอดสรุปและข้อมูลรับ-จ่ายของงวดที่เลือก
              การเพิ่มและแก้ไขจะถูกบันทึกพร้อมกัน
              ไม่สามารถเรียกคืนรายการที่ลบสำเร็จแล้วจากหน้านี้ได้
            </DialogDescription>
            <div className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
              <p className="text-sm font-semibold text-destructive">
                งวด{" "}
                {
                  requirePeriod(
                    dialog.snapshot.draft.report_year_be,
                    dialog.snapshot.draft.name,
                  ).label
                }{" "}
                ({dialog.snapshot.draft.name})
              </p>
              <p className="text-sm font-medium">
                รายการรอลบถาวรเมื่อบันทึก:{" "}
                {dialog.deletedRefs.length.toLocaleString("th-TH")} รายการ
              </p>
              <ul className="max-h-60 space-y-2 overflow-y-auto">
                {pendingDeletions.map((row) => (
                  <li
                    key={reportRowKey(row)}
                    className="space-y-1 rounded-md border border-border bg-card p-2 text-sm"
                  >
                    <p className="wrap-break-word font-medium">
                      {row.item.description || "วัสดุไม่มีรายละเอียด"}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      รหัสสินค้า: {displayValue(row.item.code)}
                    </p>
                    <p className="wrap-break-word text-xs text-muted-foreground">
                      รหัสอ้างอิง: {reportRowKey(row)}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
            <div className="flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => setDialog(null)}
              >
                กลับไปตรวจสอบ
              </Button>
              <Button
                type="button"
                variant="destructive"
                disabled={
                  readOnly ||
                  active !== dialog.snapshot ||
                  pendingDeletions.length !== dialog.deletedRefs.length
                }
                onClick={confirmHardDeleteSave}
              >
                <Trash2 className="size-4" aria-hidden="true" />
                บันทึกและลบถาวร
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}
