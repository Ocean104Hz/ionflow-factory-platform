"use client";

import { useId, useMemo, useRef, useState, type ReactNode } from "react";
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  FileSpreadsheet,
  Loader2,
  Search,
} from "lucide-react";

import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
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

import {
  CUSTOMER_MATERIALS_DAILY_FIELDS,
  CUSTOMER_MATERIALS_DAILY_LABELS,
  CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
  CUSTOMER_MATERIALS_SHEET_NAMES,
  CUSTOMER_MATERIALS_SO_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_FIELDS,
  CUSTOMER_MATERIALS_SUMMARY_LABELS,
  customerMaterialsCarryoverSheetName,
  customerMaterialsReportDaysInPeriod,
  customerMaterialsReportRowKey,
  isCustomerMaterialsCanonicalSoSheetName,
  isCustomerMaterialsReportYear,
  isCustomerMaterialsRow,
  resolveCustomerMaterialsReportPeriod,
  resolveCustomerMaterialsSoSheetName,
  type CustomerMaterialsDailyValues,
  type CustomerMaterialsRow,
  type CustomerMaterialsReportPeriodRef,
  type CustomerMaterialsReportSheetName,
  type CustomerMaterialsSheetName,
  type CustomerMaterialsSoFilter,
} from "../stock_customer_materials_domain";

// The workbook import shares the existing customer-materials route.
const IMPORT_API = "/api/stock/customer-materials";
const IMPORT_SCOPE = "replace_report_year_workbook_sheets";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_IMPORT_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_FILE_NAME_LENGTH = 255;
const ROW_PAGE_SIZE = 25;
const ISSUE_PAGE_SIZE = 10;

/* ---------------- Import contracts ---------------- */

type CustomerMaterialsImportIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  source_row?: number;
  sheet_name?: string;
  cell?: string;
};

type CustomerMaterialsImportSummary = {
  sheet_count: number;
  total_rows: number;
  valid_rows: number;
  invalid_rows: number;
  warning_count: number;
  error_count: number;
};

type CustomerMaterialsReportImportRow = Omit<
  CustomerMaterialsRow,
  "sheet_name"
> &
  CustomerMaterialsReportPeriodRef;

type CustomerMaterialsImportSheet = CustomerMaterialsReportPeriodRef & {
  report_caption: string;
  period_caption: string;
  existing_rows: number;
  rows: CustomerMaterialsReportImportRow[];
};

// Wire contracts from the customer-materials API. Do not import the server-only
// master resolver into this client component.
type ImportUnitIdentity = {
  id: string;
  code: string;
  name: string;
};

type ImportUnitPlanEntry = Pick<ImportUnitIdentity, "code" | "name"> & {
  key: string;
  source_units: string[];
} & (
    | { action: "reuse"; master_id: string; version: string }
    | { action: "create"; master_id: null; version: null }
  );

type CustomerMaterialsImportPreview = {
  import_scope: typeof IMPORT_SCOPE;
  report_year_be: number;
  source: {
    report_year_be: number;
    file_name: string;
    sheet_names: CustomerMaterialsReportSheetName[];
  };
  summary: CustomerMaterialsImportSummary;
  existing_rows: number;
  sheets: CustomerMaterialsImportSheet[];
  issues: CustomerMaterialsImportIssue[];
  unit_plan: ImportUnitPlanEntry[];
} & (
  | { can_confirm: true; preview_token: string }
  | { can_confirm: false; preview_token: null }
);

export type CustomerMaterialsImportSheetResult = {
  sheet_name: CustomerMaterialsSheetName;
  imported: number;
};

export type CustomerMaterialsReportImportSheetResult =
  CustomerMaterialsReportPeriodRef & { imported: number };

type CustomerMaterialsImportResult = {
  report_year_be: number;
  imported: number;
  sheets: CustomerMaterialsReportImportSheetResult[];
  created_units: ImportUnitIdentity[];
};

type ImportAction = "import_preview" | "import_confirm";
type BusyAction = "preview" | "confirm" | null;

type ImportDialogCommonProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onReloadRequired: (message: string) => void;
};

// A legacy workspace cannot safely navigate to a different report year or
// to NOV/DEC. It may preview them, but cannot confirm their replacement.
// The year-aware workspace opts in explicitly and receives the verified year.
export type StockCustomerMaterialsImportDialogProps = ImportDialogCommonProps &
  (
    | {
        reportYearBe?: undefined;
        sheetName: CustomerMaterialsSheetName;
        onImported: (
          imported: number,
          sheets: readonly CustomerMaterialsImportSheetResult[],
        ) => void;
      }
    | {
        reportYearBe: number;
        sheetName: CustomerMaterialsReportSheetName;
        onImported: (
          imported: number,
          sheets: readonly CustomerMaterialsReportImportSheetResult[],
          reportYearBe: number,
        ) => void;
      }
  );

function showCell(value: string | null | undefined): string {
  return value === null || value === undefined || value === "" ? "–" : value;
}

function issueLocation(issue: CustomerMaterialsImportIssue): string {
  return [
    issue.sheet_name ? `ชีต ${issue.sheet_name}` : "",
    issue.cell ? `เซลล์ ${issue.cell}` : "",
    issue.source_row === undefined ? "" : `แถว ${issue.source_row}`,
  ]
    .filter(Boolean)
    .join(" · ");
}

/* ---------------- Structural validation ---------------- */

const INVALID_PREVIEW =
  "ข้อมูล Preview ไม่ตรงกับไฟล์ ปี รายการชีต หรือแผนหน่วยนับ กรุณาตรวจสอบ API และเลือกไฟล์ใหม่";
const UNCERTAIN_IMPORT =
  "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณาโหลดข้อมูลล่าสุดและตรวจสอบก่อนนำเข้าใหม่";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

// The API groups literal unit cells by trim + Thai lowercase, not by guessed
// aliases or unit conversions. Every source spelling must be accounted for.
function normalizeImportUnit(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}

function isImportUnitName(value: unknown): value is string {
  if (
    typeof value !== "string" ||
    value.trim().length === 0 ||
    value.trim().length > 100
  ) {
    return false;
  }
  for (const character of value) {
    const point = character.codePointAt(0) ?? 0;
    if (
      point <= 0x1f ||
      point === 0x7f ||
      (point >= 0xd800 && point <= 0xdfff)
    ) {
      return false;
    }
  }
  return true;
}

function isImportUnitId(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
}

function isImportUnitCode(value: unknown): value is string {
  return typeof value === "string" && /^[A-Z0-9_-]{1,30}$/i.test(value);
}

function isImportUnitIdentity(value: unknown): value is ImportUnitIdentity {
  return (
    isRecord(value) &&
    isImportUnitId(value.id) &&
    isImportUnitCode(value.code) &&
    isImportUnitName(value.name)
  );
}

function isImportUnitPlanEntry(value: unknown): value is ImportUnitPlanEntry {
  if (
    !isRecord(value) ||
    !isImportUnitName(value.name) ||
    !isImportUnitCode(value.code) ||
    typeof value.key !== "string" ||
    !Array.isArray(value.source_units) ||
    value.source_units.length === 0
  ) {
    return false;
  }
  const sourceUnits: unknown[] = value.source_units;
  if (
    !sourceUnits.every(isImportUnitName) ||
    new Set(sourceUnits).size !== sourceUnits.length ||
    !sourceUnits.every((source) => normalizeImportUnit(source) === value.key)
  ) {
    return false;
  }
  if (value.action === "create") {
    return (
      value.master_id === null &&
      value.version === null &&
      sourceUnits.some((source) => source.trim() === value.name)
    );
  }
  return (
    value.action === "reuse" &&
    isImportUnitId(value.master_id) &&
    typeof value.version === "string" &&
    /^[1-9]\d*$/.test(value.version)
  );
}

function isImportUnitPlan(
  value: unknown,
  sheets: readonly CustomerMaterialsImportSheet[],
): value is ImportUnitPlanEntry[] {
  if (!Array.isArray(value) || value.length === 0) return false;
  const entries: unknown[] = value;
  if (!entries.every(isImportUnitPlanEntry)) return false;

  const expected = new Set<string>();
  for (const sheet of sheets) {
    for (const row of sheet.rows) {
      if (!isImportUnitName(row.item.unit)) return false;
      expected.add(row.item.unit);
    }
  }

  const keys = new Set<string>();
  const covered = new Set<string>();
  const codes = new Map<string, string>();
  const reused = new Map<
    string,
    Extract<ImportUnitPlanEntry, { action: "reuse" }>
  >();
  for (const entry of entries) {
    if (keys.has(entry.key)) return false;
    keys.add(entry.key);
    for (const source of entry.source_units) {
      if (!expected.has(source) || covered.has(source)) return false;
      covered.add(source);
    }
    const owner =
      entry.action === "create"
        ? `create:${entry.key}`
        : `reuse:${entry.master_id}`;
    const normalizedCode = normalizeImportUnit(entry.code);
    const previousOwner = codes.get(normalizedCode);
    if (previousOwner !== undefined && previousOwner !== owner) return false;
    codes.set(normalizedCode, owner);
    if (entry.action === "reuse") {
      const previous = reused.get(entry.master_id);
      // Distinct aliases may point to the same master; its identity must agree.
      if (
        previous &&
        (previous.code !== entry.code ||
          previous.name !== entry.name ||
          previous.version !== entry.version)
      ) {
        return false;
      }
      reused.set(entry.master_id, entry);
    }
  }
  return covered.size === expected.size;
}

function matchesCreatedUnits(
  value: unknown,
  plan: readonly ImportUnitPlanEntry[],
): value is ImportUnitIdentity[] {
  if (!Array.isArray(value)) return false;
  const rows: unknown[] = value;
  if (!rows.every(isImportUnitIdentity)) return false;
  const expected = plan.filter((entry) => entry.action === "create");
  const byCode = new Map(expected.map((entry) => [entry.code, entry]));
  const existingIds = new Set(
    plan.flatMap((entry) =>
      entry.action === "reuse" ? [entry.master_id] : [],
    ),
  );
  const createdIds = new Set<string>();
  if (rows.length !== expected.length) return false;
  for (const row of rows) {
    const entry = byCode.get(row.code);
    if (
      !entry ||
      row.name !== entry.name ||
      existingIds.has(row.id) ||
      createdIds.has(row.id)
    ) {
      return false;
    }
    createdIds.add(row.id);
    byCode.delete(row.code);
  }
  return byCode.size === 0;
}

function isCustomerMaterialsImportIssue(
  value: unknown,
): value is CustomerMaterialsImportIssue {
  return (
    isRecord(value) &&
    (value.severity === "error" || value.severity === "warning") &&
    typeof value.code === "string" &&
    value.code.trim().length > 0 &&
    typeof value.message === "string" &&
    value.message.trim().length > 0 &&
    (value.source_row === undefined ||
      (isCount(value.source_row) && value.source_row > 0)) &&
    (value.sheet_name === undefined || typeof value.sheet_name === "string") &&
    (value.cell === undefined || typeof value.cell === "string")
  );
}

function isImportSummary(
  value: unknown,
): value is CustomerMaterialsImportSummary {
  return (
    isRecord(value) &&
    isCount(value.sheet_count) &&
    value.sheet_count > 0 &&
    isCount(value.total_rows) &&
    isCount(value.valid_rows) &&
    isCount(value.invalid_rows) &&
    isCount(value.warning_count) &&
    isCount(value.error_count) &&
    value.valid_rows + value.invalid_rows === value.total_rows
  );
}

/**
 * Excel rows retain their original sheet and source-row identity.
 * Local IDs belong to manually created rows, not Excel source rows.
 * Use structural validation, not CREATE/EDIT form validation: the source
 * may have literal text quantities, an absent added date or no SO group.
 * New imports accept canonical SO codes only; legacy stored rows are validated
 * separately by the shared domain and are not Excel preview rows.
 */
function isCustomerMaterialsImportRow(
  value: unknown,
  period: CustomerMaterialsReportPeriodRef,
): value is CustomerMaterialsReportImportRow {
  if (
    !isRecord(value) ||
    value.report_year_be !== period.report_year_be ||
    value.sheet_name !== period.sheet_name
  ) {
    return false;
  }
  // The legacy validator only knows the old sheet-name union. Check the
  // actual year/name first; reuse it solely for common row fields.
  const common = { ...value, sheet_name: "JAN" };
  return (
    isCustomerMaterialsRow(common) &&
    common.item.id === undefined &&
    common.item.unit_ref === undefined &&
    (common.item.so_sheet === null ||
      common.item.so_sheet === undefined ||
      isCustomerMaterialsCanonicalSoSheetName(common.item.so_sheet)) &&
    Number.isSafeInteger(common.item.source_row) &&
    common.item.source_row >= 6
  );
}

function isLegacySheetName(
  value: unknown,
): value is CustomerMaterialsSheetName {
  return CUSTOMER_MATERIALS_SHEET_NAMES.some((name) => name === value);
}

function isReportSheetName(
  value: unknown,
  reportYearBe: number,
): value is CustomerMaterialsReportSheetName {
  return resolveCustomerMaterialsReportPeriod(reportYearBe, value) !== null;
}

function importRowKey(row: CustomerMaterialsReportImportRow): string {
  return customerMaterialsReportRowKey(row, row.item);
}

function importPeriod(period: CustomerMaterialsReportPeriodRef) {
  const resolved = resolveCustomerMaterialsReportPeriod(
    period.report_year_be,
    period.sheet_name,
  );
  if (!resolved) throw new Error(INVALID_PREVIEW);
  return resolved;
}

function isPreviewToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isCustomerMaterialsImportSheet(
  value: unknown,
  reportYearBe: number,
): value is CustomerMaterialsImportSheet {
  if (
    !isRecord(value) ||
    value.report_year_be !== reportYearBe ||
    !isReportSheetName(value.sheet_name, reportYearBe) ||
    typeof value.report_caption !== "string" ||
    typeof value.period_caption !== "string" ||
    !isCount(value.existing_rows) ||
    !Array.isArray(value.rows) ||
    value.rows.length === 0
  ) {
    return false;
  }

  const period: CustomerMaterialsReportPeriodRef = {
    sheet_name: value.sheet_name,
    report_year_be: reportYearBe,
  };
  const rows: unknown[] = value.rows;
  if (!rows.every((row) => isCustomerMaterialsImportRow(row, period))) {
    return false;
  }
  return new Set(rows.map(importRowKey)).size === rows.length;
}

/** Check the entire workbook and all totals before enabling replacement. */
function isCustomerMaterialsImportPreview(
  value: unknown,
  expectedFileName: string,
): value is CustomerMaterialsImportPreview {
  if (
    !isRecord(value) ||
    value.import_scope !== IMPORT_SCOPE ||
    !isCustomerMaterialsReportYear(value.report_year_be) ||
    !isRecord(value.source) ||
    value.source.report_year_be !== value.report_year_be ||
    expectedFileName.trim() === "" ||
    value.source.file_name !== expectedFileName ||
    !Array.isArray(value.source.sheet_names) ||
    !isImportSummary(value.summary) ||
    !isCount(value.existing_rows) ||
    !Array.isArray(value.sheets) ||
    !Array.isArray(value.issues)
  ) {
    return false;
  }

  const reportYearBe = value.report_year_be;
  const sheetNames: unknown[] = value.source.sheet_names;
  const sheets: unknown[] = value.sheets;
  const issues: unknown[] = value.issues;
  if (
    !sheetNames.every((name): name is CustomerMaterialsReportSheetName =>
      isReportSheetName(name, reportYearBe),
    ) ||
    !sheets.every((sheet): sheet is CustomerMaterialsImportSheet =>
      isCustomerMaterialsImportSheet(sheet, reportYearBe),
    ) ||
    !issues.every(isCustomerMaterialsImportIssue) ||
    sheetNames.length === 0 ||
    sheetNames.length > 13 ||
    sheetNames.length !== sheets.length ||
    new Set(sheetNames).size !== sheetNames.length ||
    !sheets.every((sheet, index) => sheet.sheet_name === sheetNames[index]) ||
    !isImportUnitPlan(value.unit_plan, sheets)
  ) {
    return false;
  }

  const summary = value.summary;
  const totalRows = sheets.reduce(
    (total, sheet) => total + sheet.rows.length,
    0,
  );
  const existingRows = sheets.reduce(
    (total, sheet) => total + sheet.existing_rows,
    0,
  );
  const warningCount = issues.filter(
    (issue) => issue.severity === "warning",
  ).length;
  const errorCount = issues.filter(
    (issue) => issue.severity === "error",
  ).length;

  if (
    summary.sheet_count !== sheets.length ||
    summary.total_rows !== totalRows ||
    summary.valid_rows !== totalRows ||
    summary.invalid_rows !== 0 ||
    value.existing_rows !== existingRows ||
    summary.warning_count !== warningCount ||
    summary.error_count !== errorCount
  ) {
    return false;
  }

  if (value.can_confirm === false) {
    return value.preview_token === null;
  }

  return (
    value.can_confirm === true &&
    isPreviewToken(value.preview_token) &&
    totalRows > 0 &&
    errorCount === 0
  );
}

function readCustomerMaterialsImportPreview(
  value: unknown,
  expectedFileName: string,
): CustomerMaterialsImportPreview {
  if (!isCustomerMaterialsImportPreview(value, expectedFileName)) {
    throw new Error(INVALID_PREVIEW);
  }
  return value;
}

function canConfirmCustomerMaterialsImportPreview(
  preview: CustomerMaterialsImportPreview,
): preview is CustomerMaterialsImportPreview & {
  can_confirm: true;
  preview_token: string;
} {
  return (
    preview.can_confirm &&
    isCustomerMaterialsImportPreview(preview, preview.source.file_name)
  );
}

function isCustomerMaterialsImportSheetResult(
  value: unknown,
  reportYearBe: number,
): value is CustomerMaterialsReportImportSheetResult {
  return (
    isRecord(value) &&
    value.report_year_be === reportYearBe &&
    isReportSheetName(value.sheet_name, reportYearBe) &&
    isCount(value.imported)
  );
}

function canImportInWorkspace(
  preview: CustomerMaterialsImportPreview,
  workspaceYearBe: number | undefined,
): boolean {
  if (workspaceYearBe !== undefined) {
    return isCustomerMaterialsReportYear(workspaceYearBe);
  }
  return (
    preview.report_year_be === CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE &&
    preview.sheets.every((sheet) => isLegacySheetName(sheet.sheet_name))
  );
}

/** Confirm success only when every returned sheet and row count matches. */
function readCustomerMaterialsImportResult(
  value: unknown,
  preview: CustomerMaterialsImportPreview,
): CustomerMaterialsImportResult {
  if (
    !canConfirmCustomerMaterialsImportPreview(preview) ||
    !isRecord(value) ||
    value.ok !== true ||
    value.action !== "confirm" ||
    value.import_scope !== IMPORT_SCOPE ||
    value.report_year_be !== preview.report_year_be ||
    !isCount(value.imported) ||
    value.imported !== preview.summary.valid_rows ||
    !matchesCreatedUnits(value.created_units, preview.unit_plan) ||
    !Array.isArray(value.sheets)
  ) {
    throw new Error(UNCERTAIN_IMPORT);
  }

  const sheets: unknown[] = value.sheets;
  if (
    !sheets.every((sheet): sheet is CustomerMaterialsReportImportSheetResult =>
      isCustomerMaterialsImportSheetResult(sheet, preview.report_year_be),
    ) ||
    sheets.length !== preview.sheets.length ||
    new Set(sheets.map((sheet) => sheet.sheet_name)).size !== sheets.length ||
    !preview.sheets.every((expected) =>
      sheets.some(
        (sheet) =>
          sheet.sheet_name === expected.sheet_name &&
          sheet.imported === expected.rows.length,
      ),
    ) ||
    sheets.reduce((total, sheet) => total + sheet.imported, 0) !==
      value.imported
  ) {
    throw new Error(UNCERTAIN_IMPORT);
  }
  return {
    report_year_be: preview.report_year_be,
    imported: value.imported,
    sheets,
    created_units: value.created_units,
  };
}

function legacyImportResult(
  result: CustomerMaterialsImportResult,
): CustomerMaterialsImportSheetResult[] {
  if (result.report_year_be !== CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE) {
    throw new Error(UNCERTAIN_IMPORT);
  }
  return result.sheets.map(({ sheet_name, imported }) => {
    if (!isLegacySheetName(sheet_name)) throw new Error(UNCERTAIN_IMPORT);
    return { sheet_name, imported };
  });
}

/* ---------------- Import API ---------------- */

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
    // Do not send a request without the CSRF cookie.
  }
  throw new Error("กรุณาเข้าสู่ระบบใหม่ ไม่พบ CSRF Token");
}

async function requestImport(
  action: ImportAction,
  file: File,
  confirmation?: {
    preview_token: string;
    report_year_be: number;
  },
): Promise<Record<string, unknown>> {
  const confirming = action === "import_confirm";
  const csrfToken = getCsrfToken();
  if (
    confirming &&
    (!confirmation ||
      !isPreviewToken(confirmation.preview_token) ||
      !isCustomerMaterialsReportYear(confirmation.report_year_be))
  ) {
    throw new Error(INVALID_PREVIEW);
  }

  const form = new FormData();
  form.set("action", action);
  form.set("import_scope", IMPORT_SCOPE);
  form.set("file", file);
  if (confirming && confirmation) {
    form.set("preview_token", confirmation.preview_token);
    form.set("report_year_be", String(confirmation.report_year_be));
  }

  let response: Response;
  try {
    response = await fetch(IMPORT_API, {
      method: "POST",
      headers: { "x-csrf-token": csrfToken },
      credentials: "same-origin",
      cache: "no-store",
      body: form,
    });
  } catch {
    throw new Error(
      confirming
        ? UNCERTAIN_IMPORT
        : "ไม่สามารถตรวจสอบไฟล์ Excel ได้ กรุณาลองใหม่",
    );
  }

  // Let the browser set Content-Type and the multipart boundary.
  const payload: unknown = await response.json().catch(() => null);
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    if (!confirming && response.status === 404) {
      throw new Error(
        "ยังไม่พบ API นำเข้า Excel กรุณาตรวจสอบการเชื่อมต่อระบบหลังบ้าน",
      );
    }
    if (response.status === 401 || response.status === 403) {
      throw new Error("กรุณาตรวจสอบการเข้าสู่ระบบและสิทธิ์นำเข้า Excel");
    }
    const fallback = confirming
      ? UNCERTAIN_IMPORT
      : "ไม่สามารถตรวจสอบไฟล์ Excel ได้";
    if (
      isRecord(payload) &&
      typeof payload.message === "string" &&
      payload.message.trim()
    ) {
      const issue = Array.isArray(payload.issues)
        ? payload.issues.find(isCustomerMaterialsImportIssue)
        : undefined;
      const location = issue ? issueLocation(issue) : "";
      throw new Error(
        location ? `${payload.message} (${location})` : payload.message,
      );
    }
    throw new Error(fallback);
  }
  return payload;
}

/* The selected period on the workspace never controls workbook replacement. */
function matchesPreview(
  preview: CustomerMaterialsImportPreview,
  fileName: string,
): boolean {
  return preview.source.file_name === fileName;
}

function Pager({
  page,
  total,
  pageSize,
  onPageChange,
}: {
  page: number;
  total: number;
  pageSize: number;
  onPageChange: (page: number) => void;
}) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 border-t px-3 py-2">
      <p className="text-xs text-muted-foreground">
        แสดง {first.toLocaleString("th-TH")}-{last.toLocaleString("th-TH")} จาก{" "}
        {total.toLocaleString("th-TH")} รายการ · หน้า{" "}
        {page.toLocaleString("th-TH")} / {pageCount.toLocaleString("th-TH")}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          ก่อนหน้า
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          ถัดไป
        </Button>
      </div>
    </div>
  );
}

function PreviewDetails({
  title,
  description,
  children,
}: {
  title: string;
  description: string;
  children: ReactNode;
}) {
  return (
    <details className="group min-w-0 rounded-lg border">
      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 rounded-lg px-3 py-3 text-sm font-medium hover:bg-muted/40 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring [&::-webkit-details-marker]:hidden">
        <span className="min-w-0">{title}</span>
        <span className="flex shrink-0 items-center gap-2 text-xs font-normal text-muted-foreground">
          {description}
          <ChevronDown
            aria-hidden="true"
            className="size-4 shrink-0 transition-transform group-open:rotate-180 motion-reduce:transition-none"
          />
        </span>
      </summary>
      <div className="min-w-0 border-t p-2 sm:p-3">{children}</div>
    </details>
  );
}

function Stat({
  label,
  value,
  detail,
}: {
  label: string;
  value: number;
  detail: string;
}) {
  return (
    <div className="min-w-0 rounded-lg border bg-card p-3">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        {value.toLocaleString("th-TH")}
        <span className="ml-1 text-xs font-normal text-muted-foreground">
          รายการ
        </span>
      </p>
      <p className="mt-1 text-xs text-muted-foreground">{detail}</p>
    </div>
  );
}

/* ---------------- Read-only quantity summaries ---------------- */

type PreviewQuantityTotal = {
  total: number;
  numericCount: number;
  textCount: number;
};

type PreviewDailyRow = {
  row: CustomerMaterialsReportImportRow;
  values: CustomerMaterialsDailyValues;
};

const PREVIEW_QUANTITY_FORMAT = new Intl.NumberFormat("th-TH", {
  maximumFractionDigits: 10,
});

/** Sum only complete numeric cells. Never reinterpret historical text. */
function sumPreviewQuantity(values: Iterable<string>): PreviewQuantityTotal {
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

function formatPreviewQuantity(value: PreviewQuantityTotal): string {
  if (value.numericCount === 0) return "–";
  if (!Number.isFinite(value.total)) return "ไม่สามารถรวมยอด";
  return PREVIEW_QUANTITY_FORMAT.format(value.total === 0 ? 0 : value.total);
}

function buildPreviewSheetSummary(sheet: CustomerMaterialsImportSheet) {
  const summary = CUSTOMER_MATERIALS_SUMMARY_FIELDS.map((field) => ({
    field,
    quantity: sumPreviewQuantity(sheet.rows.map((row) => row.summary[field])),
  }));
  const allowedDays = new Set(customerMaterialsReportDaysInPeriod(sheet));
  const entriesByDay = new Map<number, PreviewDailyRow[]>();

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
        quantity: sumPreviewQuantity(
          entries.map(({ values }) => values[field]),
        ),
      })),
    };
  });
  const dailyTotals = CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => ({
    field,
    quantity: sumPreviewQuantity(
      days.flatMap(({ entries }) => entries.map(({ values }) => values[field])),
    ),
  }));

  return { summary, days, dailyTotals };
}

function PreviewQuantity({ quantity }: { quantity: PreviewQuantityTotal }) {
  return (
    <>
      <span className="tabular-nums">{formatPreviewQuantity(quantity)}</span>
      {quantity.textCount > 0 && (
        <span className="block text-xs font-normal text-amber-700 dark:text-amber-400">
          ไม่รวมข้อความ/ค่าที่อ่านเป็นตัวเลขไม่ได้{" "}
          {quantity.textCount.toLocaleString("th-TH")} ช่อง
        </span>
      )}
    </>
  );
}

function SheetQuantityPreview({
  sheet,
  totals,
  children,
}: {
  sheet: CustomerMaterialsImportSheet;
  totals: ReturnType<typeof buildPreviewSheetSummary>;
  children: ReactNode;
}) {
  const [selectedDay, setSelectedDay] = useState<number | null>(null);
  const [dayPage, setDayPage] = useState(1);
  const { summary, days, dailyTotals } = totals;
  const activeDay = days.find(({ day }) => day === selectedDay);
  const dayRows =
    activeDay?.entries.slice(
      (dayPage - 1) * ROW_PAGE_SIZE,
      dayPage * ROW_PAGE_SIZE,
    ) ?? [];
  const period = importPeriod(sheet);

  return (
    <section
      className="min-w-0 space-y-3 rounded-lg border p-3"
      aria-label="สรุปยอดวัสดุตามชีต"
    >
      <div className="space-y-1">
        <p className="text-sm font-semibold">สรุปยอด · {period.label}</p>
        <p className="text-xs text-muted-foreground">
          รวมตัวเลขจากทุกแถวในชีตนี้ (อาจมีหลายหน่วยนับ) ไม่รวมยอดของเดือนอื่น
          และไม่เปลี่ยนแปลงค่าต้นฉบับใน Excel
        </p>
        <p className="text-xs text-muted-foreground">
          ขีด (–) หมายถึงไม่มีค่าตัวเลขให้รวม ไม่ใช่ศูนย์ · ค่าทศนิยมแสดงไม่เกิน
          10 ตำแหน่ง
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {summary.map(({ field, quantity }) => (
          <div key={field} className="min-w-0 rounded-lg border bg-card p-3">
            <p className="text-xs font-medium text-muted-foreground">
              {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
            </p>
            <p className="mt-1 wrap-break-word text-xl font-semibold tabular-nums">
              <PreviewQuantity quantity={quantity} />
            </p>
          </div>
        ))}
      </div>
      {children}
      <PreviewDetails
        title="สรุปยอดรับ-จ่ายรายวัน"
        description={`${days.length.toLocaleString("th-TH")} วัน/ช่อง`}
      >
        <div className="min-w-0 space-y-3">
          <p className="text-xs text-muted-foreground">
            {period.month === null
              ? "วันที่ 1–31 เป็นช่องรายวันของชีตยอดยกมา ไม่ระบุเดือนเพิ่มเติม"
              : "แสดงวันของเดือนที่เลือก หาก Excel มีข้อมูลในช่องนอกเดือนจะแสดงแยกไว้ตามต้นฉบับ"}
            {" · "}กดวันที่เพื่อดูรายการวัสดุของวันนั้น
          </p>
          <div className="min-w-0 overflow-hidden rounded-lg border">
            <Table
              className="min-w-140 text-xs sm:text-sm"
              containerProps={{
                className: "max-h-[36dvh] overflow-auto",
                tabIndex: 0,
                role: "region",
                "aria-label": "ตารางสรุปรับจ่ายรายวัน",
              }}
            >
              <TableHeader className="sticky top-0 z-10 bg-background">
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
                        variant={selectedDay === day ? "default" : "outline"}
                        size="sm"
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
                        <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                          ช่องนอกเดือน
                        </p>
                      )}
                    </TableCell>
                    {quantities.map(({ field, quantity }) => (
                      <TableCell
                        key={field}
                        className="text-right tabular-nums"
                      >
                        <PreviewQuantity quantity={quantity} />
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
                <TableRow className="bg-muted/40 font-semibold">
                  <TableCell>รวมช่องรายวัน</TableCell>
                  {dailyTotals.map(({ field, quantity }) => (
                    <TableCell key={field} className="text-right tabular-nums">
                      <PreviewQuantity quantity={quantity} />
                    </TableCell>
                  ))}
                </TableRow>
              </TableBody>
            </Table>
          </div>
          <p className="text-xs text-muted-foreground">
            ยอดรวมช่องรายวันคำนวณเพื่อดูข้อมูลเท่านั้น
            ยอดสรุปด้านบนยังเป็นค่าจากคอลัมน์ G–N ของ Excel
          </p>
          {activeDay && (
            <section
              className="min-w-0 overflow-hidden rounded-lg border"
              aria-label={`รายการวัสดุวันที่ ${activeDay.day}`}
            >
              <div className="space-y-1 border-b px-3 py-2">
                <p className="text-sm font-semibold">
                  รายการวัสดุวันที่ {activeDay.day} ·{" "}
                  {activeDay.entries.length.toLocaleString("th-TH")} รายการ
                </p>
                {activeDay.outsidePeriod && (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    แสดงช่องนอกเดือนตามข้อมูลต้นฉบับ
                  </p>
                )}
              </div>
              <Table
                className="min-w-212.5 text-xs"
                containerProps={{
                  className: "max-h-[36dvh] overflow-auto",
                  tabIndex: 0,
                  role: "region",
                  "aria-label": "รายละเอียดวัสดุรายวัน",
                }}
              >
                <TableHeader className="sticky top-0 z-10 bg-background">
                  <TableRow>
                    <TableHead>แถว Excel</TableHead>
                    <TableHead>รหัสสินค้า</TableHead>
                    <TableHead className="min-w-64">รายละเอียด</TableHead>
                    <TableHead>หน่วยนับ</TableHead>
                    {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                      <TableHead key={field} className="text-right">
                        {CUSTOMER_MATERIALS_DAILY_LABELS[field]}
                      </TableHead>
                    ))}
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
                    <TableRow key={importRowKey(row)}>
                      <TableCell className="tabular-nums">
                        {row.item.source_row}
                      </TableCell>
                      <TableCell>{showCell(row.item.code)}</TableCell>
                      <TableCell className="whitespace-normal wrap-break-word">
                        {showCell(row.item.description)}
                      </TableCell>
                      <TableCell>{showCell(row.item.unit)}</TableCell>
                      {CUSTOMER_MATERIALS_DAILY_FIELDS.map((field) => (
                        <TableCell
                          key={field}
                          className="text-right tabular-nums"
                        >
                          {showCell(values[field])}
                        </TableCell>
                      ))}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <Pager
                page={dayPage}
                total={activeDay.entries.length}
                pageSize={ROW_PAGE_SIZE}
                onPageChange={setDayPage}
              />
            </section>
          )}
        </div>
      </PreviewDetails>
    </section>
  );
}

function ImportUnitPlanPanel({
  entries,
}: {
  entries: readonly ImportUnitPlanEntry[];
}) {
  const createdCount = entries.filter(
    (entry) => entry.action === "create",
  ).length;
  const reusedCount = new Set(
    entries.flatMap((entry) =>
      entry.action === "reuse" ? [entry.master_id] : [],
    ),
  ).size;

  return (
    <section
      aria-label="ตรวจสอบ Master หน่วยนับ"
      className="min-w-0 overflow-hidden rounded-lg border"
    >
      <div className="space-y-2 border-b px-3 py-3">
        <p className="text-sm font-semibold">ตรวจสอบ Master หน่วยนับ</p>
        <p className="text-xs text-muted-foreground">
          ตรวจสอบหน่วยนับจากคอลัมน์ F ของทุกชีตในไฟล์กับข้อมูลตั้งค่าส่วนกลาง
        </p>
        <div className="grid grid-cols-2 gap-2">
          <div className="rounded-md border bg-card p-3">
            <p className="text-xs text-muted-foreground">ใช้ Master เดิม</p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {reusedCount.toLocaleString("th-TH")} หน่วย
            </p>
          </div>
          <div className="rounded-md border bg-card p-3">
            <p className="text-xs text-muted-foreground">
              เตรียมสร้าง Master ใหม่
            </p>
            <p className="mt-1 text-xl font-semibold tabular-nums">
              {createdCount.toLocaleString("th-TH")} หน่วย
            </p>
          </div>
        </div>
      </div>
      <Table
        className="min-w-140 text-xs sm:text-sm"
        containerProps={{
          className: "max-h-[32dvh] overflow-auto",
          tabIndex: 0,
          role: "region",
          "aria-label": "รายการตรวจสอบหน่วยนับจาก Excel",
        }}
      >
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>
            <TableHead>หน่วยนับจาก Excel</TableHead>
            <TableHead>ชื่อใน Master</TableHead>
            <TableHead>รหัส</TableHead>
            <TableHead>การดำเนินการ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.map((entry) => (
            <TableRow key={entry.key}>
              <TableCell className="max-w-56 whitespace-normal wrap-break-word">
                {entry.source_units.join(" / ")}
              </TableCell>
              <TableCell className="max-w-56 whitespace-normal wrap-break-word">
                {entry.name}
              </TableCell>
              <TableCell className="font-mono text-xs">{entry.code}</TableCell>
              <TableCell>
                <span
                  className={
                    entry.action === "reuse"
                      ? "font-medium text-emerald-700 dark:text-emerald-400"
                      : "font-medium text-amber-700 dark:text-amber-400"
                  }
                >
                  {entry.action === "reuse"
                    ? "ใช้ข้อมูลเดิม"
                    : "สร้างใหม่เมื่อยืนยัน"}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <div className="space-y-1 border-t px-3 py-3 text-xs text-muted-foreground">
        <p>ขั้นตอน Preview ยังไม่บันทึก Master หรือวัสดุลงฐานข้อมูล</p>
        {createdCount > 0 && (
          <p>
            เมื่อผู้มีสิทธิ์ factory_admin ยืนยันนำเข้า
            ระบบจะสร้างหน่วยใหม่พร้อมกับบันทึกวัสดุ
            หากบันทึกไม่สำเร็จจะย้อนกลับทั้งสองส่วน
          </p>
        )}
        <p>หน่วยนับในตารางวัสดุด้านล่างยังเป็นข้อความจาก Excel ต้นฉบับ</p>
      </div>
    </section>
  );
}

/* ---------------- SO preview filters and warnings ---------------- */

const SO_GROUP_ISSUE_CODES = new Set([
  "UNKNOWN_SO_GROUP",
  "AMBIGUOUS_SO_GROUP",
  "UNASSIGNED_SO_GROUP",
  "AMBIGUOUS_SO_SEPARATOR",
]);

function filterImportPreviewRows(
  rows: readonly CustomerMaterialsReportImportRow[],
  search: string,
  selectedSo: CustomerMaterialsSoFilter,
): CustomerMaterialsReportImportRow[] {
  const query = search.trim().toLocaleLowerCase("th-TH");
  // A confirmed alias may find the entire canonical group, even when the
  // literal Excel customer cell on an individual material row is blank.
  // Searching never assigns or changes a row's group.
  const searchGroup = resolveCustomerMaterialsSoSheetName(search);

  return rows.filter((row) => {
    const group = row.item.so_sheet ?? "UNASSIGNED";
    if (selectedSo !== "ALL" && selectedSo !== group) return false;
    return (
      (searchGroup !== null && group === searchGroup) ||
      [
        row.item.sales_customer,
        row.item.material_type,
        row.item.code,
        row.item.no,
        row.item.description,
        row.item.unit,
        row.item.so_sheet,
      ].some((value) =>
        (value ?? "").toLocaleLowerCase("th-TH").includes(query),
      )
    );
  });
}

function buildImportPreviewGroups(
  rows: readonly CustomerMaterialsReportImportRow[],
) {
  const counts = new Map<CustomerMaterialsSoFilter, number>();
  for (const row of rows) {
    const group = row.item.so_sheet ?? "UNASSIGNED";
    counts.set(group, (counts.get(group) ?? 0) + 1);
  }
  const names: CustomerMaterialsSoFilter[] = [
    "ALL",
    ...CUSTOMER_MATERIALS_SO_SHEET_NAMES,
    "UNASSIGNED",
  ];
  return names.map((name) => ({
    name,
    count: name === "ALL" ? rows.length : (counts.get(name) ?? 0),
  }));
}

function countImportPreviewGroupIssues(
  issues: readonly CustomerMaterialsImportIssue[],
  selectedSheet: CustomerMaterialsReportSheetName | "ALL",
): number {
  return issues.filter(
    (issue) =>
      SO_GROUP_ISSUE_CODES.has(issue.code) &&
      (selectedSheet === "ALL" ||
        issue.sheet_name === undefined ||
        issue.sheet_name === selectedSheet),
  ).length;
}

function ImportPreviewPanel({
  preview,
}: {
  preview: CustomerMaterialsImportPreview;
}) {
  const searchId = useId();
  const [search, setSearch] = useState("");
  const [selectedSo, setSelectedSo] =
    useState<CustomerMaterialsSoFilter>("ALL");
  const [selectedSheet, setSelectedSheet] = useState<
    CustomerMaterialsReportSheetName | "ALL"
  >(
    preview.sheets.find(
      (sheet) =>
        sheet.sheet_name ===
        customerMaterialsCarryoverSheetName(preview.report_year_be),
    )?.sheet_name ??
      preview.sheets[0]?.sheet_name ??
      "ALL",
  );
  const [rowPage, setRowPage] = useState(1);
  const [issuePage, setIssuePage] = useState(1);

  const activeSheet = preview.sheets.find(
    (sheet) => sheet.sheet_name === selectedSheet,
  );

  const sheetTotals = useMemo(
    () => (activeSheet ? buildPreviewSheetSummary(activeSheet) : null),
    [activeSheet],
  );

  const visibleSheetRows = useMemo(
    () =>
      preview.sheets
        .filter(
          (sheet) =>
            selectedSheet === "ALL" || sheet.sheet_name === selectedSheet,
        )
        .flatMap((sheet) => sheet.rows),
    [preview.sheets, selectedSheet],
  );

  const matchingRows = useMemo(
    () => filterImportPreviewRows(visibleSheetRows, search, selectedSo),
    [visibleSheetRows, search, selectedSo],
  );

  const groups = useMemo(
    () => buildImportPreviewGroups(visibleSheetRows),
    [visibleSheetRows],
  );
  const unassignedCount =
    groups.find(({ name }) => name === "UNASSIGNED")?.count ?? 0;
  const groupIssueCount = countImportPreviewGroupIssues(
    preview.issues,
    selectedSheet,
  );

  const rows = matchingRows.slice(
    (rowPage - 1) * ROW_PAGE_SIZE,
    rowPage * ROW_PAGE_SIZE,
  );
  const orderedIssues = [
    ...preview.issues.filter((issue) => issue.severity === "error"),
    ...preview.issues.filter((issue) => issue.severity === "warning"),
  ];
  const issues = orderedIssues.slice(
    (issuePage - 1) * ISSUE_PAGE_SIZE,
    issuePage * ISSUE_PAGE_SIZE,
  );
  const canConfirm = canConfirmCustomerMaterialsImportPreview(preview);

  const materialTable = (
    <section
      className="min-w-0 overflow-hidden rounded-lg border"
      aria-label="รายการวัสดุจาก Excel"
    >
      <div className="space-y-1 border-b px-3 py-3">
        <p className="text-sm font-semibold">
          รายการวัสดุคงเหลือลูกค้า (
          {visibleSheetRows.length.toLocaleString("th-TH")})
        </p>
        <p className="wrap-break-word text-xs text-muted-foreground">
          {activeSheet
            ? `ชีต: ${activeSheet.sheet_name} · ปี ${preview.report_year_be}`
            : `แสดงทุกชีตที่พบ · ปี ${preview.report_year_be}`}
          {" · "}ขีด (–) คือช่องว่าง ไม่ใช่ 0
        </p>
        <p className="text-xs text-muted-foreground">
          แสดงค่าจาก Excel ต้นฉบับ ไม่คำนวณยอดใหม่หรืออนุมานกลุ่ม SO
          {" · "}กลุ่ม SO แสดงตามผลการจัดหมวดจากระบบนำเข้า ส่วนฝ่ายขาย /
          ลูกค้าเป็นข้อความต้นฉบับ
        </p>
      </div>
      <div className="space-y-3 border-b p-3">
        <PreviewDetails
          title="ตัวกรองกลุ่ม SO"
          description={
            selectedSo === "ALL"
              ? "ทั้งหมด"
              : selectedSo === "UNASSIGNED"
                ? "ยังไม่ระบุ SO"
                : selectedSo
          }
        >
          <div
            className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6"
            role="group"
            aria-label="เลือกกลุ่ม SO ของวัสดุ"
          >
            {groups.map(({ name, count }) => (
              <Button
                key={name}
                type="button"
                variant={selectedSo === name ? "default" : "outline"}
                size="sm"
                aria-pressed={selectedSo === name}
                onClick={() => {
                  setSelectedSo(name);
                  setRowPage(1);
                }}
                className="h-auto min-w-0 justify-between gap-1 px-2 py-2 whitespace-normal"
              >
                <span className="min-w-0 wrap-break-word">
                  {name === "ALL"
                    ? "ทั้งหมด"
                    : name === "UNASSIGNED"
                      ? "ยังไม่ระบุ SO"
                      : name}
                </span>
                <span className="shrink-0 tabular-nums">
                  {count.toLocaleString("th-TH")}
                </span>
              </Button>
            ))}
          </div>
        </PreviewDetails>
        {(unassignedCount > 0 || groupIssueCount > 0) && (
          <div
            role="status"
            className="space-y-1 text-xs text-amber-700 dark:text-amber-400"
          >
            {unassignedCount > 0 && (
              <p>
                ยังไม่ระบุ SO {unassignedCount.toLocaleString("th-TH")} รายการ ·
                เลือกตัวกรองยังไม่ระบุ SO เพื่อดูรายการที่ต้องตรวจสอบ
              </p>
            )}
            {groupIssueCount > 0 && (
              <p>
                พบคำเตือนหรือข้อผิดพลาดเกี่ยวกับกลุ่ม SO{" "}
                {groupIssueCount.toLocaleString("th-TH")} รายการ ·
                ตรวจสอบชื่อชีตและตำแหน่งแถวในหัวข้อผลการตรวจสอบด้านล่าง
              </p>
            )}
          </div>
        )}
        <div className="space-y-2">
          <Label htmlFor={searchId}>ค้นหารายการวัสดุ</Label>
          <div className="relative max-w-xl">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              id={searchId}
              type="search"
              value={search}
              onChange={(event) => {
                setSearch(event.currentTarget.value);
                setRowPage(1);
              }}
              className="pl-9"
              placeholder="ค้นหา SO ลูกค้า รหัสสินค้า รายละเอียด หรือประเภท"
            />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          พบ {matchingRows.length.toLocaleString("th-TH")} จาก{" "}
          {visibleSheetRows.length.toLocaleString("th-TH")} รายการ
        </p>
      </div>
      <Table
        className="min-w-[1800px] text-xs"
        containerProps={{
          className: "max-h-[48dvh] overflow-auto",
          tabIndex: 0,
          role: "region",
          "aria-label": "ตารางรายการวัสดุจาก Excel",
        }}
      >
        <TableHeader className="sticky top-0 z-10 bg-background">
          <TableRow>
            <TableHead className="min-w-64">รายละเอียด</TableHead>
            <TableHead>หน่วยนับ</TableHead>
            {CUSTOMER_MATERIALS_SUMMARY_FIELDS.map((field) => (
              <TableHead key={field} className="min-w-20 text-right">
                {CUSTOMER_MATERIALS_SUMMARY_LABELS[field]}
              </TableHead>
            ))}
            <TableHead>แถว Excel</TableHead>
            <TableHead>ชีต</TableHead>
            <TableHead>No.</TableHead>
            <TableHead>ฝ่ายขาย / ลูกค้า</TableHead>
            <TableHead>ประเภทวัสดุ</TableHead>
            <TableHead>รหัสสินค้า</TableHead>
            <TableHead>กลุ่ม SO</TableHead>
            <TableHead className="text-right">วันที่มีรายการ</TableHead>
            <TableHead className="min-w-36">หมายเหตุ</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.length === 0 && (
            <TableRow>
              <TableCell
                colSpan={11 + CUSTOMER_MATERIALS_SUMMARY_FIELDS.length}
                className="py-8 text-center text-sm text-muted-foreground"
              >
                ไม่พบรายการวัสดุที่ตรงกับการค้นหา
              </TableCell>
            </TableRow>
          )}
          {rows.map((row) => (
            <TableRow key={importRowKey(row)}>
              <TableCell className="max-w-80 whitespace-normal wrap-break-word">
                {showCell(row.item.description)}
              </TableCell>
              <TableCell>{showCell(row.item.unit)}</TableCell>
              {CUSTOMER_MATERIALS_SUMMARY_FIELDS.map((field) => (
                <TableCell key={field} className="text-right tabular-nums">
                  {showCell(row.summary[field])}
                </TableCell>
              ))}
              <TableCell className="tabular-nums">
                {row.item.source_row}
              </TableCell>
              <TableCell>{row.sheet_name}</TableCell>
              <TableCell>{showCell(row.item.no)}</TableCell>
              <TableCell>{showCell(row.item.sales_customer)}</TableCell>
              <TableCell>{showCell(row.item.material_type)}</TableCell>
              <TableCell>{showCell(row.item.code)}</TableCell>
              <TableCell>{showCell(row.item.so_sheet)}</TableCell>
              <TableCell className="text-right tabular-nums">
                {row.daily.length}
              </TableCell>
              <TableCell className="whitespace-normal wrap-break-word">
                {showCell(row.remark)}
              </TableCell>
            </TableRow>
          ))}
          {sheetTotals && (
            <TableRow className="bg-muted/40 font-semibold">
              <TableCell colSpan={2} className="whitespace-normal">
                รวมทั้งชีต ({visibleSheetRows.length.toLocaleString("th-TH")}{" "}
                รายการ)
              </TableCell>
              {sheetTotals.summary.map(({ field, quantity }) => (
                <TableCell key={field} className="text-right tabular-nums">
                  <PreviewQuantity quantity={quantity} />
                </TableCell>
              ))}
              <TableCell
                colSpan={9}
                className="text-xs font-normal text-muted-foreground"
              >
                รวมทุกแถว ไม่จำกัดตามตัวกรองหรือหน้าที่แสดง
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <Pager
        page={rowPage}
        total={matchingRows.length}
        pageSize={ROW_PAGE_SIZE}
        onPageChange={setRowPage}
      />
    </section>
  );

  return (
    <div className="min-w-0 space-y-3">
      <div className="grid grid-cols-2 gap-2">
        <Stat
          label="วัสดุทั้งไฟล์"
          value={preview.summary.total_rows}
          detail={`เดิม ${preview.existing_rows.toLocaleString("th-TH")} รายการ`}
        />
        <Stat
          label="ข้อมูลที่ตรวจสอบผ่าน"
          value={preview.summary.valid_rows}
          detail={`ไม่ผ่าน ${preview.summary.invalid_rows.toLocaleString("th-TH")} รายการ`}
        />
      </div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
        <span
          className={
            canConfirm
              ? "font-medium text-emerald-700 dark:text-emerald-400"
              : "font-medium text-destructive"
          }
        >
          {canConfirm ? "ตรวจสอบไฟล์ผ่าน" : "ยังไม่สามารถนำเข้าได้"}
        </span>
        <span
          className={
            preview.summary.warning_count > 0
              ? "text-amber-700 dark:text-amber-400"
              : "text-muted-foreground"
          }
        >
          คำเตือน {preview.summary.warning_count.toLocaleString("th-TH")}
        </span>
        <span
          className={
            preview.summary.error_count > 0
              ? "text-destructive"
              : "text-muted-foreground"
          }
        >
          ข้อผิดพลาด {preview.summary.error_count.toLocaleString("th-TH")}
        </span>
      </div>
      {!canConfirm && (
        <div
          role="alert"
          className="rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
        >
          {orderedIssues.find((issue) => issue.severity === "error")?.message ??
            "ไม่สามารถนำเข้าได้ กรุณาตรวจสอบข้อมูลในไฟล์"}
        </div>
      )}

      <ImportUnitPlanPanel entries={preview.unit_plan} />

      <div className="space-y-2">
        <p className="text-sm font-medium">
          เลือกงวดเพื่อดูสรุปและรายละเอียด (เฉพาะ Preview)
        </p>
        <div
          className="flex flex-wrap gap-2"
          role="group"
          aria-label="เลือกชีตเพื่อแสดงข้อมูล"
        >
          <Button
            type="button"
            size="sm"
            variant={selectedSheet === "ALL" ? "default" : "outline"}
            aria-pressed={selectedSheet === "ALL"}
            onClick={() => {
              setSelectedSheet("ALL");
              setSelectedSo("ALL");
              setRowPage(1);
            }}
          >
            รายการทุกชีต ({preview.summary.total_rows.toLocaleString("th-TH")})
          </Button>
          {preview.sheets.map((sheet) => (
            <Button
              key={sheet.sheet_name}
              type="button"
              size="sm"
              variant={
                selectedSheet === sheet.sheet_name ? "default" : "outline"
              }
              aria-pressed={selectedSheet === sheet.sheet_name}
              onClick={() => {
                setSelectedSheet(sheet.sheet_name);
                setSelectedSo("ALL");
                setRowPage(1);
              }}
            >
              {sheet.sheet_name} ({sheet.rows.length.toLocaleString("th-TH")})
            </Button>
          ))}
        </div>
      </div>
      {activeSheet && sheetTotals ? (
        <SheetQuantityPreview
          key={`${activeSheet.report_year_be}:${activeSheet.sheet_name}`}
          sheet={activeSheet}
          totals={sheetTotals}
        >
          {materialTable}
        </SheetQuantityPreview>
      ) : (
        <>
          <p className="rounded-lg border p-3 text-xs text-muted-foreground">
            เลือกชีตด้านบนเพื่อดูยอดสรุปและรายวันของงวดนั้น
            ระบบไม่บวกยอดยกมาหรือยอดคงเหลือข้ามเดือนซ้ำกัน
          </p>
          {materialTable}
        </>
      )}
      {preview.issues.length > 0 && (
        <PreviewDetails
          title="ผลการตรวจสอบ"
          description={`${preview.issues.length.toLocaleString("th-TH")} รายการ`}
        >
          <section
            className="min-w-0 overflow-hidden rounded-lg border"
            aria-label="ผลการตรวจสอบ"
          >
            <div className="divide-y">
              {issues.map((issue, index) => (
                <div
                  key={`${issue.code}:${issue.source_row ?? ""}:${(issuePage - 1) * ISSUE_PAGE_SIZE + index}`}
                  className="flex items-start gap-2 px-3 py-2 text-sm"
                >
                  <AlertCircle
                    aria-hidden="true"
                    className={`mt-0.5 size-4 shrink-0 ${issue.severity === "error" ? "text-destructive" : "text-amber-600 dark:text-amber-400"}`}
                  />
                  <div className="min-w-0 wrap-break-word">
                    <p>{issue.message}</p>
                    {issueLocation(issue) && (
                      <p className="text-xs text-muted-foreground">
                        {issueLocation(issue)}
                      </p>
                    )}
                  </div>
                </div>
              ))}
            </div>
            <Pager
              page={issuePage}
              total={orderedIssues.length}
              pageSize={ISSUE_PAGE_SIZE}
              onPageChange={setIssuePage}
            />
          </section>
        </PreviewDetails>
      )}
    </div>
  );
}

function ImportDialogSession(props: StockCustomerMaterialsImportDialogProps) {
  const { onOpenChange, onReloadRequired, reportYearBe } = props;
  const fileId = useId();
  const requestLock = useRef(false);
  const reloadLock = useRef(false);
  const completedLock = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<CustomerMaterialsImportPreview | null>(
    null,
  );
  const [busy, setBusy] = useState<BusyAction>(null);
  const [error, setError] = useState("");
  const [reloadRequired, setReloadRequired] = useState(false);
  const [result, setResult] = useState<CustomerMaterialsImportResult | null>(
    null,
  );

  const newUnitCount =
    preview?.unit_plan.filter((entry) => entry.action === "create").length ?? 0;
  const disabled = busy !== null || reloadRequired || result !== null;
  const workspaceCompatible =
    preview !== null && canImportInWorkspace(preview, reportYearBe);
  const canConfirm = Boolean(
    file &&
    preview &&
    !disabled &&
    workspaceCompatible &&
    canConfirmCustomerMaterialsImportPreview(preview) &&
    matchesPreview(preview, file.name),
  );

  async function selectFile(next: File) {
    if (requestLock.current || reloadLock.current || completedLock.current)
      return;
    setPreview(null);
    setFile(null);
    setError("");

    if (!next.name.toLowerCase().endsWith(".xlsx")) {
      setError("กรุณาเลือกไฟล์ Excel นามสกุล .xlsx เท่านั้น");
      return;
    }
    if (next.size === 0 || next.size >= MAX_IMPORT_REQUEST_BYTES) {
      setError("ไฟล์ต้องไม่ว่าง และขนาดคำขอรวมต้องไม่เกิน 4 MiB");
      return;
    }
    if (next.name.length > MAX_FILE_NAME_LENGTH) {
      setError("ชื่อไฟล์ Excel ต้องไม่เกิน 255 ตัวอักษร");
      return;
    }

    requestLock.current = true;
    setFile(next);
    setBusy("preview");
    try {
      const payload = await requestImport("import_preview", next);
      if (payload.action !== "preview") {
        throw new Error(INVALID_PREVIEW);
      }
      const checked = readCustomerMaterialsImportPreview(
        payload.preview,
        next.name,
      );
      setPreview(checked);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "ตรวจสอบ Excel ไม่สำเร็จ",
      );
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
  }

  async function confirmImport() {
    if (
      requestLock.current ||
      reloadLock.current ||
      completedLock.current ||
      !file ||
      !preview ||
      !canConfirmCustomerMaterialsImportPreview(preview) ||
      !canImportInWorkspace(preview, reportYearBe) ||
      !matchesPreview(preview, file.name)
    ) {
      return;
    }

    requestLock.current = true;
    setError("");
    setBusy("confirm");
    let imported: CustomerMaterialsImportResult;
    try {
      const saved = await requestImport("import_confirm", file, {
        preview_token: preview.preview_token,
        report_year_be: preview.report_year_be,
      });
      imported = readCustomerMaterialsImportResult(saved, preview);
      if (props.reportYearBe === undefined) {
        // The result must still be expressible in the old workspace contract.
        legacyImportResult(imported);
      }
      completedLock.current = true;
      setResult(imported);
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : UNCERTAIN_IMPORT;
      setError(message);
      // Without a confirmed result, prevent another potentially duplicate write.
      reloadLock.current = true;
      setReloadRequired(true);
      onReloadRequired(message);
      return;
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
    if (props.reportYearBe === undefined) {
      props.onImported(imported.imported, legacyImportResult(imported));
    } else {
      props.onImported(
        imported.imported,
        imported.sheets,
        imported.report_year_be,
      );
    }
  }

  function selectFiles(files: FileList | null) {
    if (requestLock.current || reloadLock.current || completedLock.current)
      return;
    if (!files || files.length === 0) return;
    if (files.length !== 1) {
      setPreview(null);
      setFile(null);
      setError("กรุณาเลือกไฟล์ Excel ครั้งละ 1 ไฟล์");
      return;
    }
    const next = files[0];
    if (next) void selectFile(next);
  }

  function close() {
    if (!requestLock.current) onOpenChange(false);
  }

  const filePicker = (
    <div
      className="space-y-2 rounded-lg border border-dashed p-4"
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = disabled ? "none" : "copy";
      }}
      onDrop={(event) => {
        event.preventDefault();
        selectFiles(event.dataTransfer.files);
      }}
    >
      <Label htmlFor={fileId}>เลือกหรือลากไฟล์ Excel (.xlsx)</Label>
      <Input
        id={fileId}
        type="file"
        accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        disabled={disabled}
        onChange={(event) => {
          selectFiles(event.currentTarget.files);
          event.currentTarget.value = "";
        }}
      />
      <p className="text-xs text-muted-foreground">
        ตรวจสอบก่อนยืนยันนำเข้า · ขนาดคำขอรวมไม่เกิน 4 MiB
      </p>
    </div>
  );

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
            : undefined
        }
        showCloseButton={busy === null}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => event.preventDefault()}
        onEscapeKeyDown={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
      >
        <DialogHeader className="pr-8">
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet
              aria-hidden="true"
              className="size-5 text-emerald-600 dark:text-emerald-400"
            />
            นำเข้า Excel
          </DialogTitle>
        </DialogHeader>
        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto pr-1">
          {file && (
            <div className="flex min-w-0 items-start gap-2 text-xs">
              <FileSpreadsheet
                aria-hidden="true"
                className="size-4 shrink-0 text-muted-foreground"
              />
              <p className="min-w-0 wrap-break-word font-medium">
                {file.name} · {(file.size / (1024 * 1024)).toFixed(2)} MiB
              </p>
            </div>
          )}
          {result === null &&
            busy === null &&
            !reloadRequired &&
            (preview ? (
              <PreviewDetails title="เปลี่ยนไฟล์ Excel" description=".xlsx">
                {filePicker}
              </PreviewDetails>
            ) : (
              filePicker
            ))}
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm text-destructive"
            >
              <AlertCircle
                aria-hidden="true"
                className="mt-0.5 size-4 shrink-0"
              />
              <div className="min-w-0 wrap-break-word">
                <p>{error}</p>
                {reloadRequired && (
                  <p className="mt-1">
                    ปิดหน้าต่างแล้วโหลดข้อมูลล่าสุดก่อนลองนำเข้าอีกครั้ง
                  </p>
                )}
              </div>
            </div>
          )}
          {busy !== null && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-3 rounded-lg border bg-muted/25 p-3"
            >
              <Loader2
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0 animate-spin text-primary motion-reduce:animate-none"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">
                  {busy === "preview"
                    ? "กำลังตรวจสอบไฟล์ Excel..."
                    : "กำลังนำเข้าข้อมูลวัสดุ..."}
                </p>
                <p className="text-xs text-muted-foreground">
                  กรุณาอย่าปิดหน้าต่างหรือรีเฟรชหน้าจนกว่าการดำเนินการจะเสร็จสิ้น
                </p>
              </div>
            </div>
          )}
          {result !== null && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300"
            >
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 size-5 shrink-0"
              />
              <div className="min-w-0 space-y-1">
                <p className="text-sm font-semibold">
                  นำเข้าข้อมูลวัสดุปี พ.ศ. {result.report_year_be} สำเร็จ
                </p>
                <p className="text-sm tabular-nums">
                  {result.imported.toLocaleString("th-TH")} รายการ ·{" "}
                  {result.sheets.length.toLocaleString("th-TH")} ชีต
                </p>
                <ul className="space-y-1 text-xs tabular-nums">
                  {result.sheets.map((sheet) => (
                    <li key={sheet.sheet_name}>
                      {sheet.sheet_name}:{" "}
                      {sheet.imported.toLocaleString("th-TH")} รายการ
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          )}
          {preview && result === null && (
            <ImportPreviewPanel
              key={`${preview.report_year_be}:${preview.source.file_name}`}
              preview={preview}
            />
          )}
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            disabled={busy !== null}
            onClick={close}
          >
            {busy === null ? "ปิดหน้าต่าง" : "กำลังดำเนินการ..."}
          </Button>
          {preview?.can_confirm && result === null && !reloadRequired && (
            <Button
              type="button"
              disabled={!canConfirm}
              className="h-auto min-h-9 whitespace-normal text-center"
              onClick={() => {
                void confirmImport();
              }}
            >
              {busy === "confirm" ? (
                <Loader2
                  aria-hidden="true"
                  className="size-4 animate-spin motion-reduce:animate-none"
                />
              ) : (
                <CheckCircle2 aria-hidden="true" className="size-4" />
              )}
              {busy === "confirm"
                ? "กำลังนำเข้า..."
                : `ยืนยันแทนที่ทุกชีต ปี ${preview.report_year_be}${
                    newUnitCount > 0
                      ? ` และสร้างหน่วยนับ ${newUnitCount.toLocaleString("th-TH")} หน่วย`
                      : ""
                  }`}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StockCustomerMaterialsImportDialog(
  props: StockCustomerMaterialsImportDialogProps,
) {
  // A new open session or selected period must never reuse an old preview.
  return props.open ? (
    <ImportDialogSession
      key={`${props.reportYearBe ?? CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE}:${props.sheetName}`}
      {...props}
    />
  ) : null;
}
