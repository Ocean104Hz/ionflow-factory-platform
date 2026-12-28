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
  STOCK_RM_EXCEL_COLUMNS,
  STOCK_RM_MONTH_SHEETS,
  STOCK_RM_MOVEMENT_FIELDS,
  STOCK_RM_SUMMARY_FIELDS,
  isStockRmDateInMonth,
  isStockRmMonth,
  isStockRmPeriod,
  isStockRmYear,
  isValidStockRmNumber,
  resolveStockRmImportPeriod,
  stockRmPeriodKey,
  stockRmSourceSheetName,
  validateStockRmSheet,
  type StockRmMovementField,
  type StockRmPeriod,
  type StockRmRow,
  type StockRmSheet,
  type StockRmSummaryField,
} from "../stock_rm_ff_domain";

const IMPORT_API = "/api/stock/rm-ff";
const IMPORT_SCOPE = "replace_report_year_workbook_sheets";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_ROWS = 10_000;
const ROW_PAGE_SIZE = 25;
const ISSUE_PAGE_SIZE = 10;
const INVALID_PREVIEW =
  "ข้อมูล Preview ไม่ตรงกับไฟล์หรืองวดรายงาน กรุณาตรวจสอบ API แล้วเลือกไฟล์ใหม่";
const UNCERTAIN_IMPORT =
  "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณาโหลดข้อมูลล่าสุดและตรวจสอบก่อนนำเข้าใหม่";

const SUMMARY_LABELS: Record<StockRmSummaryField, string> = {
  opening_weight: "ยกมา น้ำหนัก (C)",
  opening_average_price: "ยกมา เฉลี่ย (D)",
  opening_value: "ยกมา ราคา (E)",
  received_weight: "รับเข้า น้ำหนัก (F)",
  received_average_price: "รับเข้า เฉลี่ย (G)",
  received_value: "รับเข้า ราคา (H)",
  combined_weight: "รวม น้ำหนัก (I)",
  combined_average_price: "รวม เฉลี่ย (J)",
  combined_value: "รวม ราคา (K)",
  issued_weight: "จ่าย น้ำหนัก (L)",
  issued_average_price: "จ่าย เฉลี่ย (M)",
  issued_value: "จ่าย ราคา (N)",
  closing_weight: "คงเหลือ น้ำหนัก (O)",
  closing_average_price: "คงเหลือ เฉลี่ย (P)",
  closing_value: "คงเหลือ ราคา (Q)",
  total_received_weight: "รวมรับ น้ำหนัก (U)",
  total_received_value: "รวมรับ ราคา (V)",
  total_issued_for_production: "จ่ายผลิต (W)",
  total_issued_adjustment: "ปรับค่า (X)",
  total_issued_discarded: "ทิ้ง (Y)",
  total_issued_weight: "รวมจ่าย (Z)",
};
const MOVEMENT_LABELS: Record<StockRmMovementField, string> = {
  received_weight: "รับเข้า น้ำหนัก",
  received_value: "รับเข้า ราคา / มูลค่า",
  issued_for_production: "จ่ายผลิต",
  issued_adjustment: "ปรับค่า",
  issued_discarded: "ทิ้ง",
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
type ImportSheet = StockRmSheet & {
  excel_sheet_name: string;
  sheet_name: string;
  report_year_be: number;
  report_caption: string;
  period_caption: string;
  source_rows: number[];
  skipped_total_rows: number;
  skipped_footer_rows: number;
  skipped_outside_month_zero_cells: number;
  skipped_unmapped_cells: number;
  existing_rows: number;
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
    sheet_names: string[];
  };
  summary: ImportSummary;
  existing_rows: number;
  sheets: ImportSheet[];
  issues: ImportIssue[];
  can_confirm: boolean;
  preview_token: string | null;
};
export type StockRmFfImportSheetResult = {
  id: string;
  period: StockRmPeriod;
  sheet_name: string;
  imported: number;
  replaced: number;
};
export type StockRmFfImportResult = {
  report_year_be: number;
  imported: number;
  sheets: StockRmFfImportSheetResult[];
};
export type StockRmFfImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (result: StockRmFfImportResult) => void;
  // The workspace must invalidate its saved revision and reload from the API.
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
function isText(value: unknown): value is string {
  return (
    typeof value === "string" &&
    !value.includes("\0") &&
    !/[\uD800-\uDFFF]/u.test(value)
  );
}
function isNonemptyText(value: unknown): value is string {
  return isText(value) && value.trim() !== "";
}
function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}
function exactFields(
  value: Record<string, unknown>,
  fields: readonly string[],
): boolean {
  return (
    Object.keys(value).length === fields.length &&
    fields.every((field) => Object.hasOwn(value, field))
  );
}
function isNumericRecord(value: unknown, fields: readonly string[]): boolean {
  return (
    isRecord(value) &&
    exactFields(value, fields) &&
    fields.every((field) => {
      const cell = value[field];
      return isText(cell) && isValidStockRmNumber(cell);
    })
  );
}
function isExactPeriod(value: unknown): value is StockRmPeriod {
  return (
    isRecord(value) &&
    isStockRmPeriod(value) &&
    exactFields(
      value,
      value.view === "YEAR"
        ? ["view", "year_be"]
        : ["view", "year_be", "month"],
    )
  );
}
function isIssue(value: unknown): value is ImportIssue {
  return (
    isRecord(value) &&
    (value.severity === "error" || value.severity === "warning") &&
    isNonemptyText(value.code) &&
    isNonemptyText(value.message) &&
    (value.sheet_name === undefined || isNonemptyText(value.sheet_name)) &&
    (value.cell === undefined || isNonemptyText(value.cell)) &&
    (value.source_row === undefined ||
      (isCount(value.source_row) && value.source_row > 0))
  );
}
function isImportRow(
  value: unknown,
  period: StockRmPeriod,
): value is StockRmRow {
  if (
    !isRecord(value) ||
    !exactFields(value, [
      "item",
      "summary",
      "remark",
      "daily",
      "year_months",
    ]) ||
    !isRecord(value.item) ||
    !exactFields(value.item, ["no", "code_new", "name"]) ||
    !isCount(value.item.no) ||
    value.item.no === 0 ||
    !isNonemptyText(value.item.code_new) ||
    value.item.code_new.trim() !== value.item.code_new ||
    value.item.name !== null ||
    !isText(value.remark) ||
    !isNumericRecord(value.summary, STOCK_RM_SUMMARY_FIELDS) ||
    !Array.isArray(value.daily) ||
    value.daily.length > 31 ||
    !Array.isArray(value.year_months) ||
    value.year_months.length > 12
  )
    return false;
  if (
    period.view === "YEAR"
      ? value.daily.length !== 0
      : value.year_months.length !== 0
  )
    return false;
  const dates = new Set<string>();
  const months = new Set<number>();
  return (
    value.daily.every((entry: unknown) => {
      if (
        !isRecord(entry) ||
        !exactFields(entry, ["date", "values"]) ||
        !isText(entry.date) ||
        !isStockRmDateInMonth(entry.date, period) ||
        dates.has(entry.date) ||
        !isNumericRecord(entry.values, STOCK_RM_MOVEMENT_FIELDS)
      )
        return false;
      dates.add(entry.date);
      return true;
    }) &&
    value.year_months.every((entry: unknown) => {
      if (
        !isRecord(entry) ||
        !exactFields(entry, ["month", "values"]) ||
        !isStockRmMonth(entry.month) ||
        months.has(entry.month) ||
        !isNumericRecord(entry.values, STOCK_RM_MOVEMENT_FIELDS)
      )
        return false;
      months.add(entry.month);
      return true;
    })
  );
}
function isImportSheet(value: unknown, year: number): value is ImportSheet {
  if (
    !isRecord(value) ||
    !isExactPeriod(value.period) ||
    !isNonemptyText(value.excel_sheet_name)
  )
    return false;
  const period = resolveStockRmImportPeriod(year, value.excel_sheet_name);
  if (
    !period ||
    value.report_year_be !== year ||
    value.sheet_name !== value.excel_sheet_name ||
    value.id !== stockRmPeriodKey(period) ||
    stockRmPeriodKey(value.period) !== value.id ||
    value.source_sheet_name !== stockRmSourceSheetName(period) ||
    !isText(value.report_caption) ||
    !isText(value.period_caption) ||
    value.created_at !== "" ||
    value.updated_at !== "" ||
    !isCount(value.existing_rows) ||
    !isCount(value.skipped_total_rows) ||
    !isCount(value.skipped_footer_rows) ||
    !isCount(value.skipped_outside_month_zero_cells) ||
    !isCount(value.skipped_unmapped_cells) ||
    !Array.isArray(value.rows) ||
    !Array.isArray(value.source_rows) ||
    value.rows.length === 0 ||
    value.rows.length > MAX_ROWS ||
    value.source_rows.length !== value.rows.length
  )
    return false;
  let previous = STOCK_RM_EXCEL_COLUMNS.first_data_row - 1;
  if (
    !value.source_rows.every((sourceRow: unknown) => {
      if (!isCount(sourceRow) || sourceRow <= previous || sourceRow > MAX_ROWS)
        return false;
      previous = sourceRow;
      return true;
    })
  )
    return false;
  const rows: unknown[] = value.rows;
  if (
    !rows.every((row) => isImportRow(row, period)) ||
    new Set(rows.map((row) => row.item.code_new)).size !== rows.length
  )
    return false;
  const sheet: StockRmSheet = {
    id: stockRmPeriodKey(period),
    period,
    source_sheet_name: stockRmSourceSheetName(period),
    rows,
    created_at: "",
    updated_at: "",
  };
  return Object.keys(validateStockRmSheet(sheet)).length === 0;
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

/** A malformed preview must never enable confirmation. */
export function readStockRmFfImportPreview(
  payload: unknown,
  fileName: string,
  requestedYear?: number,
): ImportPreview {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.action !== "preview" ||
    !isRecord(payload.preview)
  ) {
    throw new Error(INVALID_PREVIEW);
  }
  const value = payload.preview;
  const year = value.report_year_be;
  if (
    value.import_scope !== IMPORT_SCOPE ||
    !isStockRmYear(year) ||
    (requestedYear !== undefined && year !== requestedYear) ||
    !isRecord(value.source) ||
    value.source.report_year_be !== year ||
    value.source.file_name !== fileName ||
    !Array.isArray(value.source.sheet_names) ||
    !isSummary(value.summary) ||
    !isCount(value.existing_rows) ||
    !Array.isArray(value.sheets) ||
    !Array.isArray(value.issues) ||
    typeof value.can_confirm !== "boolean"
  )
    throw new Error(INVALID_PREVIEW);
  const sheets: unknown[] = value.sheets;
  const issues: unknown[] = value.issues;
  if (
    sheets.length === 0 ||
    sheets.length > 14 ||
    !sheets.every((sheet) => isImportSheet(sheet, year)) ||
    !issues.every(isIssue)
  )
    throw new Error(INVALID_PREVIEW);
  const names = sheets.map((sheet) => sheet.excel_sheet_name);
  const total = sheets.reduce((sum, sheet) => sum + sheet.rows.length, 0);
  const existing = sheets.reduce((sum, sheet) => sum + sheet.existing_rows, 0);
  const errors = issues.filter((issue) => issue.severity === "error").length;
  if (
    new Set(sheets.map((sheet) => sheet.id)).size !== sheets.length ||
    new Set(names).size !== names.length ||
    JSON.stringify(value.source.sheet_names) !== JSON.stringify(names) ||
    total > MAX_ROWS ||
    !Number.isSafeInteger(existing) ||
    value.summary.sheet_count !== sheets.length ||
    value.summary.total_rows !== total ||
    value.summary.valid_rows !== total ||
    value.summary.invalid_rows !== 0 ||
    value.existing_rows !== existing ||
    value.summary.error_count !== errors ||
    value.summary.warning_count !== issues.length - errors ||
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
    can_confirm: value.can_confirm,
    preview_token: token,
  };
}
function isSheetResult(value: unknown): value is StockRmFfImportSheetResult {
  return (
    isRecord(value) &&
    isExactPeriod(value.period) &&
    value.id === stockRmPeriodKey(value.period) &&
    isNonemptyText(value.sheet_name) &&
    isCount(value.imported) &&
    isCount(value.replaced)
  );
}
export function readStockRmFfImportResult(
  payload: unknown,
  preview: ImportPreview,
): StockRmFfImportResult {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.action !== "confirm" ||
    payload.import_scope !== IMPORT_SCOPE ||
    payload.report_year_be !== preview.report_year_be ||
    payload.imported !== preview.summary.valid_rows ||
    !Array.isArray(payload.sheets)
  )
    throw new Error(UNCERTAIN_IMPORT);
  const sheets: unknown[] = payload.sheets;
  if (
    !sheets.every(isSheetResult) ||
    sheets.length !== preview.sheets.length ||
    new Set(sheets.map((sheet) => sheet.id)).size !== sheets.length ||
    !preview.sheets.every((expected) =>
      sheets.some(
        (sheet) =>
          sheet.id === expected.id &&
          sheet.sheet_name === expected.excel_sheet_name &&
          stockRmPeriodKey(sheet.period) ===
            stockRmPeriodKey(expected.period) &&
          sheet.imported === expected.rows.length &&
          sheet.replaced === expected.existing_rows,
      ),
    )
  )
    throw new Error(UNCERTAIN_IMPORT);
  return {
    report_year_be: preview.report_year_be,
    imported: preview.summary.valid_rows,
    sheets,
  };
}

/* ---------------- Import request ---------------- */

class StockRmImportError extends Error {
  constructor(
    message: string,
    readonly code = "",
    readonly issues: ImportIssue[] = [],
  ) {
    super(message);
    this.name = "StockRmImportError";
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
    if (/^[A-Za-z0-9_-]{43}$/.test(token)) return token;
  } catch {
    // Never send a request without a valid CSRF token.
  }
  throw new Error("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}
function fileError(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".xlsx"))
    return "รองรับไฟล์ .xlsx เท่านั้น";
  if (!isNonemptyText(file.name) || file.name.length > 255)
    return "ชื่อไฟล์ไม่ถูกต้องหรือยาวเกิน 255 ตัวอักษร";
  if (file.size === 0) return "ไฟล์ Excel ว่างเปล่า";
  if (file.size >= MAX_REQUEST_BYTES)
    return "ไฟล์และข้อมูลคำขอรวมต้องมีขนาดไม่เกิน 4 MiB";
  return null;
}
function apiImportError(
  payload: unknown,
  fallback: string,
): StockRmImportError {
  if (!isRecord(payload) || payload.ok !== false)
    return new StockRmImportError(fallback);
  const issues = Array.isArray(payload.issues)
    ? (payload.issues as unknown[]).filter(isIssue)
    : [];
  return new StockRmImportError(
    isNonemptyText(payload.message) ? payload.message : fallback,
    isNonemptyText(payload.code) ? payload.code : "",
    issues,
  );
}
export async function requestStockRmFfImport(
  action: ImportAction,
  file: File,
  preview?: ImportPreview,
  requestedYear?: number,
): Promise<unknown> {
  const confirming = action === "import_confirm";
  const invalidFile = fileError(file);
  if (invalidFile) throw new Error(invalidFile);
  if (requestedYear !== undefined && !isStockRmYear(requestedYear))
    throw new Error("กรุณาระบุปีรายงาน พ.ศ. แบบเต็ม 4 หลัก");
  if (
    confirming &&
    (!preview?.can_confirm ||
      !isToken(preview.preview_token) ||
      preview.source.file_name !== file.name ||
      !isStockRmYear(preview.report_year_be) ||
      requestedYear !== undefined)
  ) {
    throw new Error(INVALID_PREVIEW);
  }
  const form = new FormData();
  form.set("action", action);
  form.set("import_scope", IMPORT_SCOPE);
  form.set("file", file);
  if (confirming && preview?.preview_token) {
    form.set("preview_token", preview.preview_token);
    form.set("report_year_be", String(preview.report_year_be));
  } else if (requestedYear !== undefined) {
    form.set("report_year_be", String(requestedYear));
  }
  const csrf = getCsrfToken();
  let response: Response;
  try {
    response = await businessFetch(IMPORT_API, {
      method: "POST",
      credentials: "same-origin",
      cache: "no-store",
      headers: { "x-csrf-token": csrf },
      body: form,
    });
  } catch {
    throw new StockRmImportError(
      confirming
        ? UNCERTAIN_IMPORT
        : "ไม่สามารถตรวจสอบไฟล์ Excel ได้ กรุณาลองใหม่",
    );
  }
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    if (response.status === 401 || response.status === 403)
      throw new StockRmImportError(
        "กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์นำเข้า Excel",
      );
    throw apiImportError(
      payload,
      confirming ? UNCERTAIN_IMPORT : "ไม่สามารถตรวจสอบไฟล์ Excel ได้",
    );
  }
  return payload;
}

/* ---------------- Preview presentation ---------------- */

const formatCount = (count: number) => count.toLocaleString("th-TH");
const displayCell = (value: string | number | null) =>
  value === "" || value === null ? "—" : String(value);
function periodLabel(period: StockRmPeriod): string {
  return period.view === "YEAR"
    ? `สรุปรายปี พ.ศ. ${period.year_be}`
    : `${STOCK_RM_MONTH_SHEETS[period.month - 1].label} พ.ศ. ${period.year_be}`;
}
function issueTitle(issue: ImportIssue): string {
  switch (issue.code) {
    case "PERIOD_WILL_BE_REPLACED":
      return "พบข้อมูลเดิมในงวดรายงาน";
    case "IMPORT_SCOPE_INVALID":
      return "ข้อมูลเดิมไม่สามารถแทนที่ได้";
    case "OUTSIDE_MONTH_ZERO_SKIPPED":
      return "พบค่า 0 ในวันที่ไม่มีจริง";
    case "OUTSIDE_MONTH_VALUE":
      return "พบข้อมูลในวันที่ไม่มีจริง";
    case "UNMAPPED_CELL_SKIPPED":
      return "พบข้อมูลนอกคอลัมน์ที่รองรับ";
    case "EMPTY_SHEET_SKIPPED":
      return "ชีตไม่มีรายการวัตถุดิบ";
    case "RECEIPT_REPORT_SKIPPED":
      return "ชีตสรุปยอดรับแยกต่างหาก";
    case "REPORT_YEAR_REQUIRED":
      return "ต้องระบุปีรายงานเต็ม";
    case "REPORT_YEAR_MISMATCH":
      return "ปีรายงานไม่ตรงกัน";
    case "DUPLICATE_CODE":
      return "รหัสวัตถุดิบซ้ำในงวดเดียวกัน";
    case "FORMULA_VALUE_MISSING":
      return "สูตรไม่มีผลลัพธ์ที่บันทึกไว้";
    case "FORMULA_ERROR":
      return "สูตร Excel มีข้อผิดพลาด";
    case "PREVIEW_STALE":
      return "ไฟล์หรือข้อมูลเดิมมีการเปลี่ยนแปลง";
    default:
      return issue.severity === "error"
        ? "ข้อผิดพลาดจากการตรวจสอบ"
        : "คำเตือนจากการตรวจสอบ";
  }
}
function issueLocation(issue: ImportIssue): string {
  return [
    issue.sheet_name ? `ชีต ${issue.sheet_name}` : "",
    issue.cell ? `เซลล์ ${issue.cell}` : "",
    issue.source_row !== undefined ? `แถว ${issue.source_row}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
}
function issueAdvice(issue: ImportIssue): string {
  switch (issue.code) {
    case "PERIOD_WILL_BE_REPLACED":
      return "ตรวจสอบงวดและรายการเดิมก่อนยืนยันนำเข้า";
    case "OUTSIDE_MONTH_ZERO_SKIPPED":
      return "ระบบข้ามเฉพาะค่า 0 นอกปฏิทิน ไม่ย้ายข้อมูลไปวันอื่น";
    case "UNMAPPED_CELL_SKIPPED":
      return "ตรวจสอบข้อมูลช่องนี้ หากต้องเก็บข้อมูล ให้กำหนดตำแหน่งจัดเก็บก่อนนำเข้า";
    case "EMPTY_SHEET_SKIPPED":
      return "ชีตว่างจะไม่แทนที่ข้อมูลเดิม";
    case "RECEIPT_REPORT_SKIPPED":
      return "รายงานนี้ยังไม่ถูกบันทึกใน Stock RM FF";
    case "REPORT_YEAR_REQUIRED":
      return "ระบุปีรายงาน พ.ศ. แบบเต็ม 4 หลักด้านบน แล้วตรวจสอบไฟล์เดิมอีกครั้ง";
    default:
      return issue.severity === "error"
        ? "ตรวจสอบสาเหตุและแก้ไขก่อนยืนยันนำเข้า"
        : "ตรวจสอบรายละเอียดก่อนยืนยันนำเข้า";
  }
}
function Pager({
  page,
  count,
  size,
  onChange,
  disabled = false,
}: {
  page: number;
  count: number;
  size: number;
  onChange: (page: number) => void;
  disabled?: boolean;
}) {
  const pages = Math.max(1, Math.ceil(count / size));
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>
        หน้า {page + 1} / {pages} · {formatCount(count)} รายการ
      </span>
      {pages > 1 && (
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || page === 0}
            onClick={() => onChange(page - 1)}
          >
            ก่อนหน้า
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={disabled || page + 1 >= pages}
            onClick={() => onChange(page + 1)}
          >
            ถัดไป
          </Button>
        </div>
      )}
    </div>
  );
}
function PreviewIssues({ issues }: { issues: readonly ImportIssue[] }) {
  const [page, setPage] = useState(0);
  const sorted = [...issues].sort(
    (left, right) =>
      Number(right.severity === "error") - Number(left.severity === "error"),
  );
  return (
    <section
      className="space-y-3 rounded-lg border p-3"
      aria-label="ผลตรวจสอบ Excel"
    >
      <h3 className="text-sm font-semibold">ผลตรวจสอบและคำเตือน</h3>
      {issues.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          ไม่พบข้อผิดพลาดหรือคำเตือน
        </p>
      ) : (
        <>
          {sorted
            .slice(page * ISSUE_PAGE_SIZE, (page + 1) * ISSUE_PAGE_SIZE)
            .map((issue, index) => (
              <div
                key={`${page * ISSUE_PAGE_SIZE + index}:${issue.code}`}
                className="min-w-0 space-y-1 rounded-md border p-3 text-sm"
              >
                <p
                  className={
                    issue.severity === "error"
                      ? "font-medium text-destructive"
                      : "font-medium text-foreground"
                  }
                >
                  {issue.severity === "error" ? "ข้อผิดพลาด" : "คำเตือน"}:{" "}
                  {issueTitle(issue)}
                </p>
                {issueLocation(issue) && (
                  <p className="wrap-break-word text-xs text-muted-foreground">
                    {issueLocation(issue)}
                  </p>
                )}
                <p className="wrap-break-word">
                  <span className="font-medium">รายละเอียด: </span>
                  {issue.message}
                </p>
                <p className="text-xs text-muted-foreground">
                  <span className="font-medium">วิธีจัดการ: </span>
                  {issueAdvice(issue)}
                </p>
                <p className="wrap-break-word text-xs text-muted-foreground">
                  รหัสตรวจสอบ: {issue.code}
                </p>
              </div>
            ))}
          <Pager
            page={page}
            count={issues.length}
            size={ISSUE_PAGE_SIZE}
            onChange={setPage}
          />
        </>
      )}
    </section>
  );
}
function MovementDetail({
  row,
  period,
}: {
  row: StockRmRow;
  period: StockRmPeriod;
}) {
  const annual = period.view === "YEAR";
  const entries = annual
    ? row.year_months.map((entry) => ({
        key: String(entry.month),
        label: STOCK_RM_MONTH_SHEETS[entry.month - 1].label,
        values: entry.values,
      }))
    : row.daily.map((entry) => ({
        key: entry.date,
        label: entry.date,
        values: entry.values,
      }));
  return (
    <DialogContent
      variant="preview"
      className="h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[85dvh] sm:max-w-5xl"
    >
      <DialogHeader className="pr-8">
        <DialogTitle>
          {annual ? "รายละเอียดรับ-จ่ายรายเดือน" : "รายละเอียดรับ-จ่ายรายวัน"}
        </DialogTitle>
        <DialogDescription className="wrap-break-word">
          รหัส {row.item.code_new} · {periodLabel(period)}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {entries.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            {annual
              ? "ไม่มีข้อมูลแยกรายเดือนใน Excel"
              : "ไม่มีข้อมูลรายวันใน Excel"}
          </p>
        ) : (
          <Table className="min-w-max">
            <TableHeader>
              <TableRow>
                <TableHead>{annual ? "เดือน" : "วันที่ (ค.ศ.)"}</TableHead>
                {STOCK_RM_MOVEMENT_FIELDS.map((field) => (
                  <TableHead key={field} className="text-right">
                    {MOVEMENT_LABELS[field]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.key}>
                  <TableCell>{entry.label}</TableCell>
                  {STOCK_RM_MOVEMENT_FIELDS.map((field) => (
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
function SheetRows({
  sheet,
  disabled,
}: {
  sheet: ImportSheet;
  disabled: boolean;
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [detailRow, setDetailRow] = useState<number | null>(null);
  const search = query.trim().toLocaleLowerCase("th");
  // Keep the source row identity internally for stable keys and detail selection.
  const filtered = sheet.rows
    .map((row, index) => ({ row, sourceRow: sheet.source_rows[index] }))
    .filter(({ row }) =>
      [row.item.code_new, row.item.name ?? "", String(row.item.no)].some(
        (value) => value.toLocaleLowerCase("th").includes(search),
      ),
    );
  const visible = filtered.slice(
    page * ROW_PAGE_SIZE,
    (page + 1) * ROW_PAGE_SIZE,
  );
  const annual = sheet.period.view === "YEAR";
  const detailLabel = annual ? "ดูรายเดือน" : "ดูรายวัน";
  return (
    <section
      className="min-w-0 space-y-3"
      aria-label="รายการวัตถุดิบก่อนนำเข้า"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 space-y-1">
          <h3 className="text-sm font-semibold">
            {periodLabel(sheet.period)} · {sheet.excel_sheet_name}
          </h3>
          <p className="wrap-break-word text-xs text-muted-foreground">
            {sheet.report_caption} {sheet.period_caption}
          </p>
          <p className="text-xs text-muted-foreground">
            ข้อมูลใหม่ {formatCount(sheet.rows.length)} รายการ · เดิม{" "}
            {formatCount(sheet.existing_rows)} รายการ
          </p>
          <p className="text-xs text-muted-foreground">
            ข้ามแถวรวม {formatCount(sheet.skipped_total_rows)} แถว ·
            ข้ามส่วนท้าย {formatCount(sheet.skipped_footer_rows)} แถว ·
            ข้ามศูนย์นอกปฏิทิน{" "}
            {formatCount(sheet.skipped_outside_month_zero_cells)} ช่อง ·
            ข้ามช่องนอกโครงสร้าง {formatCount(sheet.skipped_unmapped_cells)}{" "}
            ช่อง
          </p>
        </div>
        <div className="w-full space-y-1 sm:max-w-xs">
          <Label htmlFor={searchId}>ค้นหาวัตถุดิบ</Label>
          <Input
            id={searchId}
            type="search"
            value={query}
            disabled={disabled}
            onChange={(event) => {
              setQuery(event.currentTarget.value);
              setPage(0);
              setDetailRow(null);
            }}
            placeholder="รหัส หรือลำดับ"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        แสดงค่าจาก Excel โดยไม่คำนวณใหม่ · เครื่องหมาย — คือช่องว่าง ไม่ใช่เลข 0
        · เลื่อนตารางแนวนอนเพื่อดูทุกคอลัมน์
      </p>
      <div className="min-w-0 rounded-lg border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>ลำดับ</TableHead>
              <TableHead>รหัสวัตถุดิบ (New)</TableHead>
              {STOCK_RM_SUMMARY_FIELDS.map((field) => (
                <TableHead key={field} className="text-right">
                  {SUMMARY_LABELS[field]}
                </TableHead>
              ))}
              <TableHead>หมายเหตุ</TableHead>
              <TableHead>รายละเอียด</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {visible.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={STOCK_RM_SUMMARY_FIELDS.length + 4}
                  className="py-6 text-center text-muted-foreground"
                >
                  ไม่พบรายการที่ค้นหา
                </TableCell>
              </TableRow>
            )}
            {visible.map(({ row, sourceRow }) => (
              <TableRow key={sourceRow}>
                <TableCell>{row.item.no}</TableCell>
                <TableCell>{row.item.code_new}</TableCell>
                {STOCK_RM_SUMMARY_FIELDS.map((field) => (
                  <TableCell key={field} className="text-right tabular-nums">
                    {displayCell(row.summary[field])}
                  </TableCell>
                ))}
                <TableCell className="min-w-32 whitespace-normal">
                  {displayCell(row.remark)}
                </TableCell>
                <TableCell>
                  <Dialog
                    open={detailRow === sourceRow}
                    onOpenChange={(open) => {
                      if (open && disabled) return;
                      setDetailRow((current) =>
                        open
                          ? sourceRow
                          : current === sourceRow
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
                        disabled={disabled}
                        aria-label={`${detailLabel} รหัส ${row.item.code_new}`}
                      >
                        {detailLabel} (
                        {annual ? row.year_months.length : row.daily.length})
                      </Button>
                    </DialogTrigger>
                    {detailRow === sourceRow && (
                      <MovementDetail row={row} period={sheet.period} />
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
        disabled={disabled}
        onChange={(next) => {
          setPage(next);
          setDetailRow(null);
        }}
      />
    </section>
  );
}
function PreviewContent({
  preview,
  disabled,
}: {
  preview: ImportPreview;
  disabled: boolean;
}) {
  const [sheetId, setSheetId] = useState(preview.sheets[0].id);
  const sheet =
    preview.sheets.find((candidate) => candidate.id === sheetId) ??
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
              disabled={disabled}
              variant={sheetId === entry.id ? "default" : "outline"}
              aria-pressed={sheetId === entry.id}
              onClick={() => setSheetId(entry.id)}
            >
              {entry.excel_sheet_name} ({formatCount(entry.rows.length)})
            </Button>
          ))}
        </div>
        <SheetRows key={sheet.id} sheet={sheet} disabled={disabled} />
      </section>
      <PreviewIssues issues={preview.issues} />
    </div>
  );
}

/* ---------------- Dialog session ---------------- */

function ImportDialogSession({
  onOpenChange,
  onImported,
  onReloadRequired,
}: StockRmFfImportDialogProps) {
  const fileId = useId();
  const yearId = useId();
  const requestLock = useRef(false);
  const completedLock = useRef(false);
  const reloadLock = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [result, setResult] = useState<StockRmFfImportResult | null>(null);
  const [error, setError] = useState<StockRmImportError | null>(null);
  const [busy, setBusy] = useState<BusyAction>(null);
  const [reloadRequired, setReloadRequired] = useState(false);
  const [previewSession, setPreviewSession] = useState(0);
  const [yearRequired, setYearRequired] = useState(false);
  const [yearText, setYearText] = useState("");
  const locked = busy !== null || reloadRequired || result !== null;
  const canConfirm =
    !locked &&
    file !== null &&
    preview?.can_confirm === true &&
    isToken(preview.preview_token);
  const validYear = /^\d{4}$/.test(yearText) && isStockRmYear(Number(yearText));

  async function selectFile(next: File | null, requestedYear?: number) {
    if (
      requestLock.current ||
      completedLock.current ||
      reloadLock.current ||
      !next
    )
      return;
    setPreview(null);
    setError(null);
    setYearRequired(false);
    if (requestedYear === undefined) setYearText("");
    const issue = fileError(next);
    setFile(issue ? null : next);
    if (issue) {
      setError(new StockRmImportError(issue));
      return;
    }
    requestLock.current = true;
    setBusy("preview");
    try {
      const payload = await requestStockRmFfImport(
        "import_preview",
        next,
        undefined,
        requestedYear,
      );
      setPreview(readStockRmFfImportPreview(payload, next.name, requestedYear));
      setPreviewSession((previous) => previous + 1);
    } catch (cause) {
      const failure =
        cause instanceof StockRmImportError
          ? cause
          : new StockRmImportError(
              cause instanceof Error
                ? cause.message
                : "ไม่สามารถตรวจสอบ Excel ได้",
            );
      setError(failure);
      setYearRequired(
        failure.code === "REPORT_YEAR_REQUIRED" ||
          (requestedYear !== undefined &&
            (failure.code === "REPORT_YEAR_MISMATCH" ||
              failure.code === "PERIOD_MISMATCH")),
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
    let imported: StockRmFfImportResult;
    try {
      const payload = await requestStockRmFfImport(
        "import_confirm",
        file,
        preview,
      );
      imported = readStockRmFfImportResult(payload, preview);
      completedLock.current = true;
      setResult(imported);
    } catch (cause) {
      const failure =
        cause instanceof StockRmImportError
          ? cause
          : new StockRmImportError(
              cause instanceof Error ? cause.message : UNCERTAIN_IMPORT,
            );
      reloadLock.current = true;
      setReloadRequired(true);
      setError(failure);
      onReloadRequired(failure.message);
      return;
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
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
            ? "h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[92dvh] sm:max-w-6xl"
            : "flex max-h-[calc(100dvh-1rem)] flex-col overflow-hidden"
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
        <DialogHeader className="pr-8">
          <DialogTitle>นำเข้า Excel Stock RM FF</DialogTitle>
          <DialogDescription>
            ตรวจสอบยอดสรุปและรายละเอียดรายปี รายเดือน และรายวัน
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
                  event.currentTarget.value = "";
                  void selectFile(next);
                }}
              />
              <p className="text-xs text-muted-foreground">
                เลือกไฟล์แล้วระบบจะแสดงตัวอย่างอัตโนมัติ โดยยังไม่บันทึกข้อมูล
              </p>
            </div>
            {yearRequired && file && !locked && (
              <div className="space-y-2 rounded-md border p-3">
                <Label htmlFor={yearId}>ปีรายงาน พ.ศ. (เต็ม 4 หลัก)</Label>
                <Input
                  id={yearId}
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={yearText}
                  placeholder="เช่น 2569"
                  onChange={(event) => setYearText(event.currentTarget.value)}
                />
                <p className="text-xs text-muted-foreground">
                  ใช้เฉพาะเมื่อไฟล์ไม่มีปีเต็มจากชีตรายเดือน
                  ระบบจะไม่เดาปีจากชื่อชีต ST.RM สองหลัก
                </p>
                <Button
                  type="button"
                  variant="outline"
                  disabled={!validYear}
                  onClick={() => {
                    if (validYear) void selectFile(file, Number(yearText));
                  }}
                >
                  ตรวจสอบด้วยปีที่ระบุ
                </Button>
              </div>
            )}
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
            {error && !locked && !yearRequired && (
              <p className="text-xs text-muted-foreground">
                เลือกไฟล์ใหม่หรือเลือกไฟล์เดิมอีกครั้งเพื่อตรวจสอบใหม่
              </p>
            )}
          </div>
          {error && (
            <>
              <Alert variant="destructive" role="alert">
                <AlertCircle className="size-4" />
                <AlertTitle>ไม่สามารถดำเนินการได้</AlertTitle>
                <AlertDescription>
                  {error.message}
                  {reloadRequired && (
                    <p>
                      กรุณาปิดหน้าต่างและโหลดข้อมูลล่าสุดก่อนลองใหม่
                      ระบบจะไม่ยืนยันซ้ำโดยอัตโนมัติ
                    </p>
                  )}
                </AlertDescription>
              </Alert>
              {error.issues.length > 0 && (
                <PreviewIssues
                  key={`error:${previewSession}:${error.code}`}
                  issues={error.issues}
                />
              )}
            </>
          )}
          {result ? (
            <Alert role="status">
              <CheckCircle2 className="size-4" />
              <AlertTitle>นำเข้าสำเร็จ</AlertTitle>
              <AlertDescription>
                ปีรายงาน พ.ศ. {result.report_year_be} ·{" "}
                {formatCount(result.imported)} รายการ จาก{" "}
                {formatCount(result.sheets.length)} ชีต
              </AlertDescription>
            </Alert>
          ) : (
            preview && (
              <>
                <PreviewContent
                  key={previewSession}
                  preview={preview}
                  disabled={locked}
                />
                <Alert>
                  <AlertCircle className="size-4" />
                  <AlertTitle>ตรวจสอบก่อนแทนที่ข้อมูล</AlertTitle>
                  <AlertDescription>
                    การยืนยันจะแทนที่รายการเดิม{" "}
                    {formatCount(preview.existing_rows)} รายการ
                    รวมรายการที่เพิ่มเองในงวดรายปีหรือรายเดือนที่แสดงใน Preview
                    โดยเก็บ Snapshot เดิมไว้เป็นประวัติ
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

export function StockRmFfImportDialog(props: StockRmFfImportDialogProps) {
  // Each open starts a new session. A previous file or token cannot survive.
  return props.open ? <ImportDialogSession {...props} /> : null;
}
