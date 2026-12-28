"use client";
import { businessFetch } from "@/src/lib/factory-path";

import { useId, useRef, useState } from "react";
import {
  AlertCircle,
  CheckCircle2,
  FileSpreadsheet,
  Loader2,
} from "lucide-react";

import { Alert, AlertDescription, AlertTitle } from "@/src/components/ui/alert";
import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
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

import {
  STOCK_MATERIAL_FF_DAILY_FIELDS,
  STOCK_MATERIAL_FF_SUMMARY_FIELDS,
  isStockMaterialReportYear,
  isValidStockMaterialNumber,
  resolveStockMaterialReportPeriod,
  stockMaterialReportDateForDay,
  stockMaterialReportDaysInPeriod,
  stockMaterialReportPeriodKey,
  type StockMaterialDailyField,
  type StockMaterialReportPeriodRef,
  type StockMaterialReportSheetName,
  type StockMaterialRow,
  type StockMaterialSummaryField,
} from "../stock_remaining_materials_ff_domain";

const IMPORT_API = "/api/stock/remaining-materials-ff";
const IMPORT_SCOPE = "replace_report_year_workbook_sheets";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_FILE_NAME_LENGTH = 255;
const MAX_ROWS = 10_000;
const ROW_PAGE_SIZE = 25;
const INVALID_PREVIEW =
  "ข้อมูล Preview ไม่ตรงกับไฟล์หรืองวดรายงาน กรุณาตรวจสอบ API แล้วเลือกไฟล์ใหม่";
const UNCERTAIN_IMPORT =
  "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณาโหลดข้อมูลล่าสุดและตรวจสอบก่อนนำเข้าใหม่";

const SUMMARY_LABELS: Record<StockMaterialSummaryField, string> = {
  opening_quantity: "ยอดยกมา (F)",
  purchased_quantity: "รับซื้อ จำนวน (G)",
  purchased_unit_price: "รับซื้อ ราคาต่อชิ้น (H)",
  purchased_value: "รับซื้อ รวมราคา (I)",
  transfer_received_quantity: "รับโอน จำนวน (J)",
  transfer_received_unit_price: "รับโอน ราคาต่อชิ้น (K)",
  transfer_received_value: "รับโอน รวมราคา (L)",
  combined_quantity: "ยอดรวม จำนวน (M)",
  combined_unit_price: "ยอดรวม ราคาต่อชิ้น (N)",
  combined_value: "ยอดรวม รวมราคา (O)",
  issued_for_production: "จ่ายผลิต (P)",
  issued_damaged: "จ่ายชำรุด (Q)",
  issued_to_bio: "จ่ายโอน BIO (R)",
  issued_other: "จ่ายอื่น ๆ (S)",
  total_issued_quantity: "รวมจ่าย (T)",
  closing_quantity: "คงเหลือ (U)",
};
const DAILY_LABELS: Record<StockMaterialDailyField, string> = {
  purchased_quantity: "รับซื้อ",
  transfer_received_quantity: "รับโอน",
  unit_price: "ราคาต่อชิ้น",
  received_value: "รวมราคา",
  issued_for_production: "จ่ายผลิต",
  issued_damaged: "ชำรุด",
  issued_transfer: "โอน",
  issued_other: "อื่น ๆ",
};

/* ---------------- Client-side API contracts ---------------- */

type ImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  sheet_name?: string;
  cell?: string;
  source_row?: number;
};
type UnitIdentity = { id: string; code: string; name: string };
type UnitPlanEntry = {
  key: string;
  source_units: string[];
  code: string;
  name: string;
} & (
  | { action: "reuse"; master_id: string; version: string }
  | { action: "create"; master_id: null; version: null }
);
type ImportSheet = StockMaterialReportPeriodRef & {
  id: string;
  period: StockMaterialReportPeriodRef;
  source_sheet_name: StockMaterialReportSheetName;
  report_caption: string;
  period_caption: string;
  existing_rows: number;
  skipped_total_rows: number;
  skipped_outside_month_zero_cells: number;
  rows: StockMaterialRow[];
};
type ImportSummary = {
  sheet_count: number;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  warning_count: number;
  error_count: number;
};
type ImportPreview = {
  import_scope: typeof IMPORT_SCOPE;
  report_year_be: number;
  source: {
    report_year_be: number;
    file_name: string;
    sheet_names: StockMaterialReportSheetName[];
  };
  summary: ImportSummary;
  existing_rows: number;
  sheets: ImportSheet[];
  issues: ImportIssue[];
  unit_plan: UnitPlanEntry[];
  can_confirm: boolean;
  preview_token: string | null;
};
export type StockRemainingMaterialsFfImportSheetResult =
  StockMaterialReportPeriodRef & {
    imported: number;
    replaced: number;
  };
export type StockRemainingMaterialsFfImportResult = {
  report_year_be: number;
  imported: number;
  sheets: StockRemainingMaterialsFfImportSheetResult[];
  created_units: UnitIdentity[];
};
export type StockRemainingMaterialsFfImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (result: StockRemainingMaterialsFfImportResult) => void;
  // Workspace must invalidate its saved snapshot and disable further writes
  // until it has fetched current data. Do not retry an uncertain confirmation.
  onReloadRequired: (message: string) => void;
};
type ImportAction = "import_preview" | "import_confirm";
type BusyAction = "preview" | "confirm" | null;

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}
function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function isNonemptyText(value: unknown): value is string {
  return (
    typeof value === "string" && value.trim() !== "" && !value.includes("\0")
  );
}
function isNullableText(value: unknown): value is string | null {
  return value === null || (typeof value === "string" && !value.includes("\0"));
}
function isNumericRecord(value: unknown, fields: readonly string[]): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every(
      (field) =>
        typeof value[field] === "string" &&
        isValidStockMaterialNumber(value[field]),
    )
  );
}
function normalizeUnit(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}
function isUnitText(value: unknown): value is string {
  if (!isNonemptyText(value) || value.trim().length > 100) return false;
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code <= 0x1f || code === 0x7f || (code >= 0xd800 && code <= 0xdfff))
      return false;
  }
  return true;
}
function isUnitId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}
function isUnitCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z0-9_-]{1,30}$/i.test(value);
}
function isUnitIdentity(value: unknown): value is UnitIdentity {
  return (
    isRecord(value) &&
    isUnitId(value.id) &&
    isUnitCode(value.code) &&
    isUnitText(value.name)
  );
}
function isUnitPlanEntry(value: unknown): value is UnitPlanEntry {
  if (
    !isRecord(value) ||
    !isUnitText(value.name) ||
    !isUnitCode(value.code) ||
    typeof value.key !== "string" ||
    !Array.isArray(value.source_units)
  )
    return false;
  const units: unknown[] = value.source_units;
  const key = value.key;
  if (
    units.length === 0 ||
    !units.every(isUnitText) ||
    new Set(units).size !== units.length ||
    !units.every((unit) => normalizeUnit(unit) === key)
  )
    return false;
  if (value.action === "create") {
    return (
      value.master_id === null &&
      value.version === null &&
      units.some((unit) => unit.trim() === value.name)
    );
  }
  return (
    value.action === "reuse" &&
    isUnitId(value.master_id) &&
    typeof value.version === "string" &&
    /^[1-9]\d*$/.test(value.version)
  );
}
function isIssue(value: unknown): value is ImportIssue {
  return (
    isRecord(value) &&
    (value.severity === "error" || value.severity === "warning") &&
    isNonemptyText(value.code) &&
    isNonemptyText(value.message) &&
    (value.sheet_name === undefined || typeof value.sheet_name === "string") &&
    (value.cell === undefined || typeof value.cell === "string") &&
    (value.source_row === undefined ||
      (isCount(value.source_row) && value.source_row > 0))
  );
}
function isImportRow(
  value: unknown,
  period: StockMaterialReportPeriodRef,
): value is StockMaterialRow {
  if (
    !isRecord(value) ||
    !isRecord(value.item) ||
    !isNumericRecord(value.summary, STOCK_MATERIAL_FF_SUMMARY_FIELDS) ||
    typeof value.remark !== "string" ||
    typeof value.safety_stock !== "string" ||
    !Array.isArray(value.daily)
  )
    return false;
  const item = value.item;
  if (
    !isCount(item.source_row) ||
    item.source_row < 6 ||
    item.client_id !== undefined ||
    (item.no !== null && (!isCount(item.no) || item.no === 0)) ||
    !isNullableText(item.category) ||
    !isNullableText(item.code) ||
    !isNonemptyText(item.name) ||
    !isUnitText(item.unit)
  )
    return false;
  const days = new Set(
    stockMaterialReportDaysInPeriod(period).map((day) =>
      stockMaterialReportDateForDay(period, day),
    ),
  );
  const dates = new Set<string>();
  const entries: unknown[] = value.daily;
  if (entries.length > days.size) return false;
  return entries.every((entry) => {
    if (
      !isRecord(entry) ||
      typeof entry.date !== "string" ||
      !days.has(entry.date) ||
      dates.has(entry.date) ||
      !isNumericRecord(entry.values, STOCK_MATERIAL_FF_DAILY_FIELDS)
    )
      return false;
    dates.add(entry.date);
    return true;
  });
}
function isImportSheet(value: unknown, year: number): value is ImportSheet {
  if (!isRecord(value) || !isRecord(value.period) || !Array.isArray(value.rows))
    return false;
  const period = resolveStockMaterialReportPeriod(year, value.sheet_name);
  if (
    !period ||
    value.report_year_be !== year ||
    value.period.report_year_be !== year ||
    value.period.sheet_name !== period.sheet_name ||
    value.source_sheet_name !== period.sheet_name ||
    value.id !== stockMaterialReportPeriodKey(period) ||
    typeof value.report_caption !== "string" ||
    typeof value.period_caption !== "string" ||
    !isCount(value.existing_rows) ||
    !isCount(value.skipped_total_rows) ||
    !isCount(value.skipped_outside_month_zero_cells)
  )
    return false;
  const rows: unknown[] = value.rows;
  if (
    rows.length === 0 ||
    rows.length > MAX_ROWS ||
    !rows.every((row) => isImportRow(row, period))
  )
    return false;
  return new Set(rows.map((row) => row.item.source_row)).size === rows.length;
}
function isSummary(value: unknown): value is ImportSummary {
  return (
    isRecord(value) &&
    isCount(value.sheet_count) &&
    isCount(value.total_rows) &&
    isCount(value.valid_rows) &&
    isCount(value.invalid_rows) &&
    isCount(value.warning_count) &&
    isCount(value.error_count)
  );
}
function matchesUnitPlan(
  entries: readonly UnitPlanEntry[],
  sheets: readonly ImportSheet[],
): boolean {
  const expected = new Set(
    sheets.flatMap((sheet) => sheet.rows.map((row) => row.item.unit ?? "")),
  );
  const covered = new Set<string>();
  const keys = new Set<string>();
  const codes = new Map<string, string | null>();
  const reused = new Map<string, string>();
  for (const entry of entries) {
    if (keys.has(entry.key)) return false;
    keys.add(entry.key);
    const code = normalizeUnit(entry.code);
    if (
      codes.has(code) &&
      (entry.action === "create" || codes.get(code) !== entry.master_id)
    )
      return false;
    codes.set(code, entry.master_id);
    if (entry.action === "reuse") {
      const identity = JSON.stringify([entry.code, entry.name, entry.version]);
      if (
        reused.has(entry.master_id) &&
        reused.get(entry.master_id) !== identity
      )
        return false;
      reused.set(entry.master_id, identity);
    }
    for (const unit of entry.source_units) {
      if (!expected.has(unit) || covered.has(unit)) return false;
      covered.add(unit);
    }
  }
  return expected.size === covered.size;
}

/** Reject a malformed preview before enabling any confirmation. */
export function readStockRemainingMaterialsFfImportPreview(
  payload: unknown,
  fileName: string,
): ImportPreview {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.action !== "preview" ||
    !isRecord(payload.preview)
  )
    throw new Error(INVALID_PREVIEW);
  const value = payload.preview;
  const year = value.report_year_be;
  if (
    value.import_scope !== IMPORT_SCOPE ||
    !isStockMaterialReportYear(year) ||
    !isRecord(value.source) ||
    value.source.report_year_be !== year ||
    value.source.file_name !== fileName ||
    !Array.isArray(value.source.sheet_names) ||
    !isSummary(value.summary) ||
    !isCount(value.existing_rows) ||
    !Array.isArray(value.sheets) ||
    !Array.isArray(value.issues) ||
    !Array.isArray(value.unit_plan) ||
    typeof value.can_confirm !== "boolean"
  )
    throw new Error(INVALID_PREVIEW);
  const sheets: unknown[] = value.sheets;
  const issues: unknown[] = value.issues;
  const unitPlan: unknown[] = value.unit_plan;
  if (
    sheets.length === 0 ||
    sheets.length > 13 ||
    !sheets.every((sheet) => isImportSheet(sheet, year)) ||
    !issues.every(isIssue) ||
    !unitPlan.every(isUnitPlanEntry) ||
    !matchesUnitPlan(unitPlan, sheets)
  )
    throw new Error(INVALID_PREVIEW);
  const names = sheets.map((sheet) => sheet.sheet_name);
  const total = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
  const existing = sheets.reduce((sum, sheet) => sum + sheet.existing_rows, 0);
  const errors = issues.filter((issue) => issue.severity === "error").length;
  const warnings = issues.length - errors;
  if (
    new Set(names).size !== names.length ||
    JSON.stringify(value.source.sheet_names) !== JSON.stringify(names) ||
    total > MAX_ROWS ||
    value.summary.sheet_count !== sheets.length ||
    value.summary.total_rows !== total ||
    value.summary.valid_rows !== total ||
    value.summary.invalid_rows !== 0 ||
    value.existing_rows !== existing ||
    value.summary.error_count !== errors ||
    value.summary.warning_count !== warnings ||
    value.can_confirm !== (errors === 0) ||
    (value.can_confirm
      ? !isToken(value.preview_token)
      : value.preview_token !== null)
  )
    throw new Error(INVALID_PREVIEW);
  const token = value.preview_token;
  if (token !== null && !isToken(token)) throw new Error(INVALID_PREVIEW);
  return {
    import_scope: IMPORT_SCOPE,
    report_year_be: year,
    source: { report_year_be: year, file_name: fileName, sheet_names: names },
    summary: value.summary,
    existing_rows: existing,
    sheets,
    issues,
    unit_plan: unitPlan,
    can_confirm: value.can_confirm,
    preview_token: token,
  };
}
function isSheetResult(
  value: unknown,
  year: number,
): value is StockRemainingMaterialsFfImportSheetResult {
  return (
    isRecord(value) &&
    value.report_year_be === year &&
    Boolean(resolveStockMaterialReportPeriod(year, value.sheet_name)) &&
    isCount(value.imported) &&
    isCount(value.replaced)
  );
}
export function readStockRemainingMaterialsFfImportResult(
  payload: unknown,
  preview: ImportPreview,
): StockRemainingMaterialsFfImportResult {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.action !== "confirm" ||
    payload.import_scope !== IMPORT_SCOPE ||
    payload.report_year_be !== preview.report_year_be ||
    payload.imported !== preview.summary.valid_rows ||
    !Array.isArray(payload.sheets) ||
    !Array.isArray(payload.created_units)
  )
    throw new Error(UNCERTAIN_IMPORT);
  const sheets: unknown[] = payload.sheets;
  const units: unknown[] = payload.created_units;
  const expectedUnits = preview.unit_plan.filter(
    (entry) => entry.action === "create",
  );
  const reusedIds = new Set(
    preview.unit_plan
      .filter((entry) => entry.action === "reuse")
      .map((entry) => entry.master_id),
  );
  if (
    !sheets.every((sheet) => isSheetResult(sheet, preview.report_year_be)) ||
    sheets.length !== preview.sheets.length ||
    new Set(sheets.map((sheet) => sheet.sheet_name)).size !== sheets.length ||
    !preview.sheets.every((expected) =>
      sheets.some(
        (sheet) =>
          sheet.sheet_name === expected.sheet_name &&
          sheet.imported === expected.rows.length &&
          sheet.replaced === expected.existing_rows,
      ),
    ) ||
    !units.every(isUnitIdentity) ||
    units.length !== expectedUnits.length ||
    new Set(units.map((unit) => unit.id)).size !== units.length ||
    units.some((unit) => reusedIds.has(unit.id)) ||
    !expectedUnits.every((entry) =>
      units.some(
        (unit) => unit.code === entry.code && unit.name === entry.name,
      ),
    )
  )
    throw new Error(UNCERTAIN_IMPORT);
  return {
    report_year_be: preview.report_year_be,
    imported: preview.summary.valid_rows,
    sheets,
    created_units: units,
  };
}

/* ---------------- Import request ---------------- */

function getCsrfToken(): string {
  try {
    const cookie = document.cookie
      .split(";")
      .map((entry) => entry.trim())
      .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));
    const token = cookie
      ? decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1))
      : "";
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) return token;
  } catch {
    // Do not send a write request when the cookie cannot be read.
  }
  throw new Error("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}
function fileError(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".xlsx"))
    return "รองรับไฟล์ .xlsx เท่านั้น";
  if (file.name.length > MAX_FILE_NAME_LENGTH)
    return "ชื่อไฟล์ต้องไม่เกิน 255 ตัวอักษร";
  if (file.size === 0) return "ไฟล์ Excel ว่างเปล่า";
  if (file.size >= MAX_REQUEST_BYTES)
    return "ไฟล์และข้อมูลคำขอรวมต้องมีขนาดไม่เกิน 4 MiB";
  return null;
}
function issueLocation(issue: ImportIssue): string {
  return [
    issue.sheet_name,
    issue.cell ?? (issue.source_row ? `แถว ${issue.source_row}` : ""),
  ]
    .filter(Boolean)
    .join(" · ");
}
function apiErrorMessage(payload: unknown, fallback: string): string {
  if (!isRecord(payload) || !isNonemptyText(payload.message)) return fallback;
  const issue = Array.isArray(payload.issues)
    ? (payload.issues as unknown[]).find(isIssue)
    : undefined;
  const location = issue ? issueLocation(issue) : "";
  return location ? `${payload.message} (${location})` : payload.message;
}
export async function requestStockRemainingMaterialsFfImport(
  action: ImportAction,
  file: File,
  preview?: ImportPreview,
): Promise<unknown> {
  const confirming = action === "import_confirm";
  const invalidFile = fileError(file);
  if (invalidFile) throw new Error(invalidFile);
  if (
    confirming &&
    (!preview?.can_confirm ||
      !isToken(preview.preview_token) ||
      preview.source.file_name !== file.name ||
      !isStockMaterialReportYear(preview.report_year_be))
  )
    throw new Error(INVALID_PREVIEW);
  const form = new FormData();
  form.set("action", action);
  form.set("import_scope", IMPORT_SCOPE);
  form.set("file", file);
  if (confirming && preview?.preview_token) {
    form.set("preview_token", preview.preview_token);
    form.set("report_year_be", String(preview.report_year_be));
  }
  const csrfToken = getCsrfToken();
  let response: Response;
  try {
    response = await businessFetch(IMPORT_API, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "x-csrf-token": csrfToken },
      body: form,
    });
  } catch {
    throw new Error(
      confirming
        ? UNCERTAIN_IMPORT
        : "ไม่สามารถตรวจสอบไฟล์ Excel ได้ กรุณาลองใหม่",
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    if (response.status === 401 || response.status === 403)
      throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์นำเข้า Excel");
    const fallback = confirming
      ? UNCERTAIN_IMPORT
      : "ไม่สามารถตรวจสอบไฟล์ Excel ได้";
    throw new Error(apiErrorMessage(payload, fallback));
  }
  return payload;
}

/* ---------------- Preview presentation ---------------- */

const formatCount = (count: number) => count.toLocaleString("th-TH");
const displayCell = (value: string | number | null) =>
  value === "" || value === null ? "—" : String(value);
function periodLabel(period: StockMaterialReportPeriodRef): string {
  return (
    resolveStockMaterialReportPeriod(period.report_year_be, period.sheet_name)
      ?.label ?? period.sheet_name
  );
}
function Pager({
  page,
  count,
  size,
  onChange,
}: {
  page: number;
  count: number;
  size: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>
        หน้า {page + 1} / {pages} · {formatCount(count)} รายการ
      </span>
      <div className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page === 0}
          onClick={() => onChange(page - 1)}
        >
          ก่อนหน้า
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page + 1 >= pages}
          onClick={() => onChange(page + 1)}
        >
          ถัดไป
        </Button>
      </div>
    </div>
  );
}

function DailyDetail({
  row,
  period,
}: {
  row: StockMaterialRow;
  period: StockMaterialReportPeriodRef;
}) {
  return (
    <DialogContent
      variant="preview"
      className="h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[85dvh] sm:max-w-5xl factory-itech-theme factory-stock-material-theme"
    >
      <DialogHeader className="pr-8">
        <DialogTitle>รายละเอียดรับ-จ่ายรายวัน</DialogTitle>
        <DialogDescription className="wrap-break-word">
          {row.item.name} · แถว Excel {row.item.source_row} ·{" "}
          {periodLabel(period)}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {row.daily.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            ไม่มีข้อมูลรายวันใน Excel
          </p>
        ) : (
          <Table className="min-w-4xl">
            <TableHeader variant="history">
              <TableRow>
                <TableHead>วันที่ (ค.ศ.)</TableHead>
                {STOCK_MATERIAL_FF_DAILY_FIELDS.map((field) => (
                  <TableHead key={field} className="text-right">
                    {DAILY_LABELS[field]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {row.daily.map((entry) => (
                <TableRow key={entry.date}>
                  <TableCell>{entry.date}</TableCell>
                  {STOCK_MATERIAL_FF_DAILY_FIELDS.map((field) => (
                    <TableCell key={field} className="text-right tabular-nums">
                      {displayCell(entry.values[field])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            ปิดรายละเอียด
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}
function SheetRows({ sheet }: { sheet: ImportSheet }) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [dailyRow, setDailyRow] = useState<number | null>(null);
  const search = query.trim().toLocaleLowerCase("th");
  const filtered = sheet.rows.filter((row) =>
    [
      row.item.code,
      row.item.name,
      row.item.category,
      row.item.unit,
      String(row.item.source_row),
    ].some((value) => value?.toLocaleLowerCase("th").includes(search)),
  );
  const visible = filtered.slice(
    page * ROW_PAGE_SIZE,
    (page + 1) * ROW_PAGE_SIZE,
  );
  return (
    <section className="min-w-0 space-y-3" aria-label="รายการวัสดุก่อนนำเข้า">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold">
            {periodLabel(sheet)} · {sheet.sheet_name}
          </h3>
          <p className="wrap-break-wordword text-xs text-muted-foreground">
            {sheet.report_caption} {sheet.period_caption}
          </p>
          <p className="text-xs text-muted-foreground">
            ข้อมูลใหม่ {formatCount(sheet.rows.length)} รายการ · เดิม{" "}
            {formatCount(sheet.existing_rows)} รายการ · ข้ามแถวรวม{" "}
            {formatCount(sheet.skipped_total_rows)} แถว · ข้ามศูนย์นอกปฏิทิน{" "}
            {formatCount(sheet.skipped_outside_month_zero_cells)} ช่อง
          </p>
        </div>
        <div className="w-full space-y-1 sm:max-w-xs">
          <Label htmlFor={searchId}>ค้นหาวัสดุ</Label>
          <Input
            id={searchId}
            type="search"
            value={query}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setPage(0);
              setDailyRow(null);
            }}
            placeholder="รหัส ชื่อ ประเภท หน่วย หรือแถว Excel"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        แสดงค่าจาก Excel โดยไม่คำนวณใหม่ · เครื่องหมาย — คือช่องว่าง ไม่ใช่เลข 0
        · เลื่อนตารางแนวนอนเพื่อดูทุกคอลัมน์
      </p>
      <div className="min-w-0 rounded-lg border">
        <Table>
          <TableHeader variant="history">
            <TableRow>
              <TableHead>แถว Excel</TableHead>
              <TableHead>ลำดับ</TableHead>
              <TableHead>ประเภท</TableHead>
              <TableHead>รหัสวัสดุ</TableHead>
              <TableHead>รายการบรรจุภัณฑ์</TableHead>
              <TableHead>หน่วยนับ</TableHead>
              {STOCK_MATERIAL_FF_SUMMARY_FIELDS.map((field) => (
                <TableHead key={field} className="text-right">
                  {SUMMARY_LABELS[field]}
                </TableHead>
              ))}
              <TableHead>หมายเหตุ</TableHead>
              <TableHead>Safety Stock</TableHead>
              <TableHead>รายวัน</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={6 + STOCK_MATERIAL_FF_SUMMARY_FIELDS.length + 3}
                  className="py-6 text-center text-muted-foreground"
                >
                  ไม่พบรายการที่ค้นหา
                </TableCell>
              </TableRow>
            )}
            {visible.map((row) => (
              <TableRow key={row.item.source_row}>
                <TableCell>{row.item.source_row}</TableCell>
                <TableCell>{displayCell(row.item.no)}</TableCell>
                <TableCell>{displayCell(row.item.category)}</TableCell>
                <TableCell>{displayCell(row.item.code)}</TableCell>
                <TableCell className="min-w-48 whitespace-normal">
                  {row.item.name}
                </TableCell>
                <TableCell>{displayCell(row.item.unit)}</TableCell>
                {STOCK_MATERIAL_FF_SUMMARY_FIELDS.map((field) => (
                  <TableCell key={field} className="text-right tabular-nums">
                    {displayCell(row.summary[field])}
                  </TableCell>
                ))}
                <TableCell className="min-w-32 whitespace-normal">
                  {displayCell(row.remark)}
                </TableCell>
                <TableCell>{displayCell(row.safety_stock)}</TableCell>
                <TableCell>
                  <Dialog
                    open={dailyRow === row.item.source_row}
                    onOpenChange={(open) => {
                      setDailyRow((current) =>
                        open
                          ? row.item.source_row
                          : current === row.item.source_row
                            ? null
                            : current,
                      );
                    }}
                  >
                    <DialogTrigger asChild>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-label={`ดูรายวัน ${row.item.name} แถว Excel ${row.item.source_row}`}
                      >
                        ดูรายวัน ({row.daily.length})
                      </Button>
                    </DialogTrigger>
                    {dailyRow === row.item.source_row && (
                      <DailyDetail row={row} period={sheet.period} />
                    )}
                  </Dialog>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <Pager
        page={page}
        count={filtered.length}
        size={ROW_PAGE_SIZE}
        onChange={(next) => {
          setPage(next);
          setDailyRow(null);
        }}
      />
    </section>
  );
}
function PreviewContent({ preview }: { preview: ImportPreview }) {
  const [sheetName, setSheetName] = useState<StockMaterialReportSheetName>(
    preview.sheets[0].sheet_name,
  );
  const sheet =
    preview.sheets.find((candidate) => candidate.sheet_name === sheetName) ??
    preview.sheets[0];
  const summary = [
    { label: "จำนวนชีต", value: preview.summary.sheet_count },
    { label: "รายการใหม่", value: preview.summary.total_rows },
    { label: "รายการเดิมที่จะแทนที่", value: preview.existing_rows },
    { label: "ข้อผิดพลาด", value: preview.summary.error_count },
    { label: "คำเตือน", value: preview.summary.warning_count },
  ];
  return (
    <div className="min-w-0 space-y-4">
      <p className="text-sm font-medium">
        ปีรายงาน พ.ศ. {preview.report_year_be}
      </p>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {summary.map((entry) => (
          <div
            key={entry.label}
            className="space-y-1 rounded-lg border bg-muted/30 p-3"
          >
            <p className="text-xs text-muted-foreground">{entry.label}</p>
            <p className="text-xl font-semibold tabular-nums">
              {formatCount(entry.value)}
            </p>
          </div>
        ))}
      </div>
      <section
        className="space-y-3 rounded-lg border p-3"
        aria-label="งวดที่จะนำเข้า"
      >
        <h3 className="text-sm font-semibold">
          เลือกชีตเพื่อดูตัวอย่าง (นำเข้าทุกชีตที่มีข้อมูล)
        </h3>
        <div className="flex flex-wrap gap-2">
          {preview.sheets.map((entry) => (
            <Button
              key={entry.id}
              type="button"
              size="sm"
              variant={sheetName === entry.sheet_name ? "default" : "outline"}
              aria-pressed={sheetName === entry.sheet_name}
              onClick={() => setSheetName(entry.sheet_name)}
            >
              {entry.sheet_name} ({formatCount(entry.rows.length)})
            </Button>
          ))}
        </div>
        <SheetRows key={sheet.id} sheet={sheet} />
      </section>
    </div>
  );
}

/* ---------------- Dialog session ---------------- */

function ImportDialogSession({
  onOpenChange,
  onImported,
  onReloadRequired,
}: StockRemainingMaterialsFfImportDialogProps) {
  const fileId = useId();
  const requestLock = useRef(false);
  const completedLock = useRef(false);
  const reloadLock = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] =
    useState<StockRemainingMaterialsFfImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [previewSession, setPreviewSession] = useState(0);
  const locked = busy !== null || reloadRequired || result !== null;
  const canConfirm =
    !locked &&
    file !== null &&
    preview?.can_confirm === true &&
    isToken(preview.preview_token);

  async function selectFile(next: File | null) {
    if (requestLock.current || completedLock.current || reloadLock.current)
      return;
    if (!next) return;

    // Each selection starts a new preview, using the selected File directly
    // instead of waiting for React to update the file state.
    setPreview(null);
    const issue = fileError(next);
    setFile(issue ? null : next);
    setError(issue);
    if (issue) return;

    requestLock.current = true;
    setBusy("preview");
    try {
      const payload = await requestStockRemainingMaterialsFfImport(
        "import_preview",
        next,
      );
      const checked = readStockRemainingMaterialsFfImportPreview(
        payload,
        next.name,
      );
      setPreview(checked);
      setPreviewSession((previous) => previous + 1);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "ไม่สามารถตรวจสอบ Excel ได้",
      );
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
  }
  async function confirmImport() {
    if (
      !canConfirm ||
      !file ||
      !preview ||
      requestLock.current ||
      completedLock.current ||
      reloadLock.current
    )
      return;
    requestLock.current = true;
    setBusy("confirm");
    setError(null);
    let imported: StockRemainingMaterialsFfImportResult;
    try {
      const payload = await requestStockRemainingMaterialsFfImport(
        "import_confirm",
        file,
        preview,
      );
      imported = readStockRemainingMaterialsFfImportResult(payload, preview);
      completedLock.current = true;
      setResult(imported);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : UNCERTAIN_IMPORT;
      reloadLock.current = true;
      setReloadRequired(true);
      setError(message);
      onReloadRequired(message);
      return;
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
    // The parent must reload persisted rows, not use the preview as saved data.
    onImported(imported);
  }
  function close() {
    if (!requestLock.current) onOpenChange(false);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent
        variant={preview ? "preview" : "default"}
        className={
          preview
            ? "h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[92dvh] sm:max-w-6xl factory-itech-theme factory-stock-material-theme"
            : "flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden factory-itech-theme factory-stock-material-theme"
        }
        showCloseButton={busy === null}
        onEscapeKeyDown={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => event.preventDefault()}
      >
        <DialogHeader>
          <DialogTitle>นำเข้า Excel วัสดุคงเหลือ FF</DialogTitle>
          <DialogDescription>
            ตรวจสอบรายการวัสดุ ยอดสรุป รายวัน และหน่วยนับ
            ก่อนยืนยันแทนที่เฉพาะงวดที่มีข้อมูลในไฟล์
          </DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 min-w-0 flex-1 space-y-4 overflow-y-auto"
          aria-busy={busy !== null}
        >
          <div className="space-y-3 rounded-lg border p-3">
            <div className="flex min-w-0 items-center gap-3">
              <FileSpreadsheet
                className="size-6 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <div className="min-w-0">
                <p className="break-all text-sm font-medium">
                  {file?.name ?? "ยังไม่ได้เลือกไฟล์"}
                </p>
                <p className="text-xs text-muted-foreground">
                  .xlsx · ขนาดคำขอรวมไม่เกิน 4 MiB
                </p>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor={fileId}>เลือกไฟล์ Excel</Label>
              <Input
                id={fileId}
                type="file"
                accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                disabled={locked}
                onChange={(event) => {
                  const next = event.currentTarget.files?.[0] ?? null;
                  // Reset the native input so the same file can be selected again.
                  event.currentTarget.value = "";
                  void selectFile(next);
                }}
              />
              <p className="text-xs text-muted-foreground">
                เลือกไฟล์แล้วระบบจะแสดงตัวอย่างอัตโนมัติ โดยยังไม่บันทึกข้อมูล
              </p>
            </div>
            {busy === "preview" && (
              <div
                role="status"
                className="flex items-center gap-2 rounded-md border bg-muted/30 p-3 text-sm text-muted-foreground"
              >
                <Loader2
                  className="size-4 shrink-0 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
                กำลังตรวจสอบไฟล์ Excel และเตรียมข้อมูลตัวอย่าง...
              </div>
            )}
            {error && !locked && (
              <p className="text-xs text-muted-foreground">
                เลือกไฟล์ใหม่หรือเลือกไฟล์เดิมอีกครั้งเพื่อตรวจสอบใหม่
              </p>
            )}
          </div>
          {error && (
            <Alert variant="destructive" role="alert">
              <AlertCircle className="size-4" />
              <AlertTitle>ไม่สามารถดำเนินการได้</AlertTitle>
              <AlertDescription>
                {error}
                {reloadRequired && (
                  <p>
                    กรุณาปิดหน้าต่างและโหลดข้อมูลล่าสุดก่อนลองใหม่
                    ระบบจะไม่ยืนยันซ้ำโดยอัตโนมัติ
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}
          {result ? (
            <Alert role="status">
              <CheckCircle2 className="size-4" />
              <AlertTitle>นำเข้าสำเร็จ</AlertTitle>
              <AlertDescription>
                ปี พ.ศ. {result.report_year_be} · {formatCount(result.imported)}{" "}
                รายการ จาก {result.sheets.length} ชีต · สร้างหน่วยนับใหม่{" "}
                {result.created_units.length} หน่วย
              </AlertDescription>
            </Alert>
          ) : (
            preview && (
              <>
                <PreviewContent key={previewSession} preview={preview} />
                <Alert>
                  <AlertCircle className="size-4" />
                  <AlertTitle>ตรวจสอบก่อนแทนที่ข้อมูล</AlertTitle>
                  <AlertDescription>
                    การยืนยันจะแทนที่รายการเดิม{" "}
                    {formatCount(preview.existing_rows)} รายการ
                    รวมรายการที่เพิ่มเองในงวดที่มีข้อมูลใน Excel โดยเก็บ
                    Snapshot เดิมไว้เป็นประวัติ
                    ชีตที่ไม่อยู่ในไฟล์หรือชีตว่างจะไม่ถูกแทนที่
                  </AlertDescription>
                </Alert>
                {!preview.can_confirm && (
                  <p className="text-sm font-medium text-destructive">
                    ไม่สามารถยืนยันได้ กรุณาแก้ไขข้อผิดพลาดแล้วตรวจสอบไฟล์ใหม่
                  </p>
                )}
              </>
            )
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={close}
          >
            ปิดหน้าต่าง
          </Button>
          {preview?.can_confirm && !result && !reloadRequired && (
            <Button
              type="button"
              disabled={!canConfirm}
              onClick={() => {
                void confirmImport();
              }}
            >
              {busy === "confirm" && (
                <Loader2
                  className="size-4 animate-spin motion-reduce:animate-none"
                  aria-hidden="true"
                />
              )}
              {busy === "confirm" ? "กำลังบันทึก..." : "ยืนยันนำเข้า Excel"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StockRemainingMaterialsFfImportDialog(
  props: StockRemainingMaterialsFfImportDialogProps,
) {
  // Reopening the dialog starts a new session; no old file/token survives.
  return props.open ? <ImportDialogSession {...props} /> : null;
}
