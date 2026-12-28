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
  STOCK_WIP_MONTH_SHEETS,
  STOCK_WIP_MONTHLY_YEAR,
  STOCK_WIP_MOVEMENT_FIELDS,
  STOCK_WIP_SUMMARY_FIELDS,
  blankStockWipSheet,
  isStockWipDateInMonth,
  isValidStockWipQuantity,
  resolveStockWipImportPeriod,
  stockWipPeriodKey,
  stockWipSourceSheetName,
  stockWipSupportsBioTransfer,
  validateStockWipImportSheet,
  type StockWipImportRow,
  type StockWipMovementField,
  type StockWipPeriod,
  type StockWipSummaryField,
} from "../stock_wip_ff_domain";

const IMPORT_API = "/api/stock/wip-ff";
const CSRF_COOKIE = "ionflow_factory_csrf";
const MAX_REQUEST_BYTES = 4 * 1024 * 1024;
const MAX_PREVIEW_ROWS = 50;
const MAX_ROWS = 10_000;
const PAGE_SIZE = 15;
const ISSUE_PAGE_SIZE = 10;
const INVALID_PREVIEW =
  "ข้อมูลตัวอย่างจาก API ไม่ถูกต้อง กรุณาตรวจสอบระบบแล้วลอง Preview ใหม่";
const UNCERTAIN_IMPORT =
  "ไม่สามารถยืนยันผลการนำเข้าได้ กรุณาโหลดข้อมูลล่าสุดและตรวจสอบก่อนนำเข้าใหม่";

const FIELD_LABELS: Record<StockWipSummaryField, string> = {
  opening_balance: "ยอดยกมา",
  received: "รับเข้า",
  used_for_production: "ใช้ผลิต",
  used_for_packaging: "ใช้บรรจุ",
  other_issues: "จ่ายอื่น ๆ",
  transfer_kan_1: "โอน กาญ 1",
  transfer_kan_3: "โอน กาญ 3",
  transfer_ico: "โอน ICO",
  transfer_bio: "โอน BIO",
  closing_balance: "คงเหลือ",
};

const COUNT_FIELDS = [
  "row_count",
  "inserted",
  "updated",
  "unchanged",
  "conflicts",
  "preserved",
  "daily_count",
  "year_month_count",
] as const;
type CountField = (typeof COUNT_FIELDS)[number];
type ImportCounts = Record<CountField, number>;
type ImportTotals = ImportCounts & { sheet_count: number };
type ImportAction = "import_preview" | "import_confirm";
type RowAction = "insert" | "update" | "unchanged" | "conflict";

type ImportIssue = {
  severity: "warning" | "error";
  code: string;
  message: string;
  sheet_name: string;
  source_row?: number;
  cell?: string;
};
type PreviewRow = StockWipImportRow & { source_row: number; action: RowAction };
type PreviewSheet = ImportCounts & {
  period: StockWipPeriod;
  source_sheet_name: string;
  excel_sheet_name: string;
  report_caption: string;
  period_caption: string;
  supports_bio_transfer: boolean;
  skipped_group_rows: number;
  skipped_total_rows: number;
  skipped_outside_month_zero_cells: number;
  skipped_unmapped_cells: number;
  preview_row_count: number;
  rows: PreviewRow[];
};
type ImportPreview = {
  file_name: string;
  report_year_be: typeof STOCK_WIP_MONTHLY_YEAR;
  import_mode: "upsert_preserve_existing";
  totals: ImportTotals;
  sheets: PreviewSheet[];
  issues: ImportIssue[];
  can_confirm: boolean;
  preview_token: string | null;
};

export type StockWipFfImportPeriodResult = ImportCounts & {
  period: StockWipPeriod;
  source_sheet_name: string;
  revision: string;
};
export type StockWipFfImportResult = {
  report_year_be: typeof STOCK_WIP_MONTHLY_YEAR;
  totals: ImportTotals;
  periods: StockWipFfImportPeriodResult[];
  issues: ImportIssue[];
};
export type StockWipFfImportDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onImported: (result: StockWipFfImportResult) => void;
  // The workspace must invalidate the loaded snapshot and reload from GET.
  onReloadRequired: (message: string) => void;
};

/* ---------------- Client-side API contract ---------------- */

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isCount(value: unknown): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

function isPositive(value: unknown): value is number {
  return isCount(value) && value > 0;
}

function isToken(value: unknown): value is string {
  return typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
}

function isText(value: unknown): value is string {
  return typeof value === "string" && !value.includes("\0");
}

function isNonemptyText(value: unknown): value is string {
  return isText(value) && Boolean(value.trim());
}

function isPeriod(value: unknown, expected: StockWipPeriod): boolean {
  if (
    !isRecord(value) ||
    value.view !== expected.view ||
    value.year_be !== expected.year_be
  )
    return false;
  return expected.view === "YEAR"
    ? !Object.hasOwn(value, "month")
    : value.month === expected.month;
}

function isCounts(
  value: unknown,
): value is Record<string, unknown> & ImportCounts {
  if (!isRecord(value) || !COUNT_FIELDS.every((field) => isCount(value[field])))
    return false;
  const counts = value as ImportCounts;
  return (
    counts.row_count <= MAX_ROWS &&
    counts.row_count ===
      counts.inserted + counts.updated + counts.unchanged + counts.conflicts
  );
}

function isTotals(
  value: unknown,
): value is Record<string, unknown> & ImportTotals {
  return (
    isCounts(value) &&
    isRecord(value) &&
    isPositive(value.sheet_count) &&
    value.sheet_count <= 14
  );
}

function sameCounts(left: ImportCounts, right: ImportCounts): boolean {
  return COUNT_FIELDS.every((field) => left[field] === right[field]);
}

function totalsMatch(
  totals: ImportTotals,
  sheets: readonly ImportCounts[],
): boolean {
  return (
    totals.sheet_count === sheets.length &&
    COUNT_FIELDS.every(
      (field) =>
        totals[field] === sheets.reduce((sum, sheet) => sum + sheet[field], 0),
    )
  );
}

function isIssue(value: unknown): value is ImportIssue {
  return (
    isRecord(value) &&
    (value.severity === "warning" || value.severity === "error") &&
    isNonemptyText(value.code) &&
    isNonemptyText(value.message) &&
    isNonemptyText(value.sheet_name) &&
    (value.source_row === undefined || isPositive(value.source_row)) &&
    (value.cell === undefined || isNonemptyText(value.cell))
  );
}

function hasQuantityFields(
  value: unknown,
  fields: readonly StockWipSummaryField[],
  supportsBio: boolean,
): boolean {
  return (
    isRecord(value) &&
    Object.keys(value).length === fields.length &&
    fields.every((field) => {
      const quantity = value[field];
      return field === "transfer_bio" && !supportsBio
        ? quantity === null
        : typeof quantity === "string" && isValidStockWipQuantity(quantity);
    })
  );
}

function isPreviewRow(
  value: unknown,
  period: StockWipPeriod,
): value is PreviewRow {
  if (
    !isRecord(value) ||
    !isRecord(value.item) ||
    !isPositive(value.source_row)
  )
    return false;
  const { item } = value;
  const supportsBio = stockWipSupportsBioTransfer(period);
  return (
    isPositive(item.no) &&
    isNonemptyText(item.code_new) &&
    (item.code_old === null || isNonemptyText(item.code_old)) &&
    isNonemptyText(item.name) &&
    (value.action === "insert" ||
      value.action === "update" ||
      value.action === "unchanged" ||
      value.action === "conflict") &&
    hasQuantityFields(value.summary, STOCK_WIP_SUMMARY_FIELDS, supportsBio) &&
    Array.isArray(value.daily) &&
    value.daily.length <= 31 &&
    value.daily.every(
      (entry: unknown) =>
        isRecord(entry) &&
        typeof entry.date === "string" &&
        isStockWipDateInMonth(entry.date, period) &&
        hasQuantityFields(entry.values, STOCK_WIP_MOVEMENT_FIELDS, supportsBio),
    ) &&
    Array.isArray(value.year_months) &&
    value.year_months.length === (period.view === "YEAR" ? 12 : 0) &&
    value.year_months.every(
      (entry: unknown) =>
        isRecord(entry) &&
        isPositive(entry.month) &&
        entry.month <= 12 &&
        hasQuantityFields(entry.values, STOCK_WIP_MOVEMENT_FIELDS, true),
    )
  );
}

function isPreviewSheet(value: unknown): value is PreviewSheet {
  if (
    !isRecord(value) ||
    !isCounts(value) ||
    !isPositive(value.row_count) ||
    !isNonemptyText(value.source_sheet_name) ||
    !isNonemptyText(value.excel_sheet_name)
  )
    return false;
  const period = resolveStockWipImportPeriod(value.source_sheet_name);
  const excelPeriod = resolveStockWipImportPeriod(value.excel_sheet_name);
  if (
    !period ||
    !excelPeriod ||
    !isPeriod(value.period, period) ||
    value.source_sheet_name !== stockWipSourceSheetName(period) ||
    stockWipPeriodKey(period) !== stockWipPeriodKey(excelPeriod) ||
    value.supports_bio_transfer !== stockWipSupportsBioTransfer(period) ||
    !isText(value.report_caption) ||
    !isText(value.period_caption) ||
    !isCount(value.skipped_group_rows) ||
    !isCount(value.skipped_total_rows) ||
    !isCount(value.skipped_outside_month_zero_cells) ||
    !isCount(value.skipped_unmapped_cells) ||
    !Array.isArray(value.rows) ||
    value.preview_row_count !== value.rows.length ||
    value.rows.length !== Math.min(value.row_count, MAX_PREVIEW_ROWS) ||
    !value.rows.every((row: unknown) => isPreviewRow(row, period))
  )
    return false;
  const rows: PreviewRow[] = value.rows;
  if (
    new Set(rows.map((row) => row.source_row)).size !== rows.length ||
    Object.keys(
      validateStockWipImportSheet({ ...blankStockWipSheet(period), rows }),
    ).length > 0
  )
    return false;
  const sampleCounts = {
    inserted: rows.filter((row) => row.action === "insert").length,
    updated: rows.filter((row) => row.action === "update").length,
    unchanged: rows.filter((row) => row.action === "unchanged").length,
    conflicts: rows.filter((row) => row.action === "conflict").length,
    daily_count: rows.reduce((sum, row) => sum + row.daily.length, 0),
    year_month_count: rows.reduce(
      (sum, row) => sum + row.year_months.length,
      0,
    ),
  };
  const sampleFields = Object.keys(
    sampleCounts,
  ) as (keyof typeof sampleCounts)[];
  return (
    sampleFields.every((field) =>
      rows.length === value.row_count
        ? sampleCounts[field] === value[field]
        : sampleCounts[field] <= value[field],
    ) &&
    (period.view === "YEAR"
      ? value.daily_count === 0 &&
        value.year_month_count === value.row_count * 12
      : value.year_month_count === 0 &&
        value.daily_count <= value.row_count * 31)
  );
}

export function readStockWipFfImportPreview(
  payload: unknown,
  fileName: string,
): ImportPreview {
  if (!isRecord(payload) || payload.ok !== true || !isRecord(payload.preview))
    throw new Error(INVALID_PREVIEW);
  const preview = payload.preview;
  if (
    preview.file_name !== fileName ||
    preview.report_year_be !== STOCK_WIP_MONTHLY_YEAR ||
    preview.import_mode !== "upsert_preserve_existing" ||
    !isTotals(preview.totals) ||
    !Array.isArray(preview.sheets) ||
    !preview.sheets.every(isPreviewSheet) ||
    !totalsMatch(preview.totals, preview.sheets) ||
    new Set(preview.sheets.map((sheet) => stockWipPeriodKey(sheet.period)))
      .size !== preview.sheets.length ||
    !Array.isArray(preview.issues) ||
    !preview.issues.every(isIssue) ||
    typeof preview.can_confirm !== "boolean" ||
    preview.can_confirm !==
      (preview.totals.conflicts === 0 &&
        !preview.issues.some((issue) => issue.severity === "error")) ||
    (preview.can_confirm
      ? !isToken(preview.preview_token)
      : preview.preview_token !== null)
  )
    throw new Error(INVALID_PREVIEW);
  return preview as ImportPreview;
}

function isPeriodResult(value: unknown): value is StockWipFfImportPeriodResult {
  if (
    !isRecord(value) ||
    !isCounts(value) ||
    !isNonemptyText(value.source_sheet_name) ||
    !isToken(value.revision)
  )
    return false;
  const period = resolveStockWipImportPeriod(value.source_sheet_name);
  return period !== null && isPeriod(value.period, period);
}

export function readStockWipFfImportResult(
  payload: unknown,
  preview: ImportPreview,
): StockWipFfImportResult {
  if (
    !isRecord(payload) ||
    payload.ok !== true ||
    payload.report_year_be !== preview.report_year_be ||
    !isTotals(payload.totals) ||
    !sameCounts(payload.totals, preview.totals) ||
    payload.totals.sheet_count !== preview.totals.sheet_count ||
    payload.totals.conflicts !== 0 ||
    !Array.isArray(payload.periods) ||
    !payload.periods.every(isPeriodResult) ||
    !totalsMatch(payload.totals, payload.periods) ||
    new Set(payload.periods.map((period) => stockWipPeriodKey(period.period)))
      .size !== payload.periods.length ||
    !payload.periods.every((period) =>
      preview.sheets.some(
        (sheet) =>
          stockWipPeriodKey(sheet.period) ===
            stockWipPeriodKey(period.period) &&
          sheet.source_sheet_name === period.source_sheet_name &&
          sameCounts(sheet, period),
      ),
    ) ||
    !Array.isArray(payload.issues) ||
    !payload.issues.every(isIssue) ||
    payload.issues.some((issue) => issue.severity === "error")
  )
    throw new ImportRequestError(UNCERTAIN_IMPORT, true);
  return {
    report_year_be: preview.report_year_be,
    totals: payload.totals,
    periods: payload.periods,
    issues: payload.issues,
  };
}

/* ---------------- HTTP and file handling ---------------- */

class ImportRequestError extends Error {
  constructor(
    message: string,
    readonly reloadRequired = false,
  ) {
    super(message);
    this.name = "StockWipFfImportRequestError";
  }
}

function getCsrfToken(): string {
  const cookie = document.cookie
    .split(";")
    .map((entry) => entry.trim())
    .find((entry) => entry.startsWith(`${CSRF_COOKIE}=`));
  if (!cookie)
    throw new ImportRequestError(
      "ไม่พบข้อมูลยืนยันความปลอดภัย กรุณาเข้าสู่ระบบใหม่",
    );
  try {
    const token = decodeURIComponent(cookie.slice(CSRF_COOKIE.length + 1));
    if (token) return token;
  } catch {
    throw new ImportRequestError(
      "ข้อมูลยืนยันความปลอดภัยไม่ถูกต้อง กรุณาเข้าสู่ระบบใหม่",
    );
  }
  throw new ImportRequestError(
    "ไม่พบข้อมูลยืนยันความปลอดภัย กรุณาเข้าสู่ระบบใหม่",
  );
}

function issueLocation(issue: {
  sheet_name?: string;
  cell?: string;
  source_row?: number;
}): string {
  return [
    issue.sheet_name,
    issue.cell ?? (issue.source_row ? `แถว ${issue.source_row}` : ""),
  ]
    .filter(Boolean)
    .join(" · ");
}

function responseMessage(
  payload: Record<string, unknown>,
  fallback: string,
): string {
  if (!isNonemptyText(payload.message)) return fallback;
  const location = issueLocation({
    sheet_name: isText(payload.sheet_name) ? payload.sheet_name : undefined,
    cell: isText(payload.cell) ? payload.cell : undefined,
    source_row: isPositive(payload.source_row) ? payload.source_row : undefined,
  });
  return location ? `${payload.message} (${location})` : payload.message;
}

function validateFile(file: File): string | null {
  if (!file.name.toLowerCase().endsWith(".xlsx"))
    return "กรุณาเลือกไฟล์ .xlsx เท่านั้น";
  if (!file.size || file.size >= MAX_REQUEST_BYTES)
    return "ไฟล์ต้องมีข้อมูลและมีขนาดน้อยกว่า 4 MiB";
  if (file.name.length > 255 || file.name.includes("\0"))
    return "ชื่อไฟล์ไม่ถูกต้อง";
  return null;
}

export async function requestStockWipFfImport(
  action: ImportAction,
  file: File,
  previewToken?: string,
): Promise<unknown> {
  const confirming = action === "import_confirm";
  if (confirming && !isToken(previewToken))
    throw new ImportRequestError(INVALID_PREVIEW);
  const fileError = validateFile(file);
  if (fileError) throw new ImportRequestError(fileError);
  const csrfToken = getCsrfToken();
  const form = new FormData();
  form.set("action", action);
  form.set("file", file);
  if (confirming && previewToken) form.set("preview_token", previewToken);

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
    throw new ImportRequestError(
      confirming
        ? UNCERTAIN_IMPORT
        : "ไม่สามารถเชื่อมต่อ API เพื่อตรวจสอบ Excel ได้",
      confirming,
    );
  }
  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new ImportRequestError(
      confirming
        ? UNCERTAIN_IMPORT
        : "API ส่งข้อมูลที่ไม่ใช่ JSON กรุณาตรวจสอบระบบ",
      confirming,
    );
  }
  if (!response.ok || !isRecord(payload) || payload.ok !== true) {
    const rejected =
      isRecord(payload) &&
      payload.ok === false &&
      [400, 401, 403, 409, 413].includes(response.status) &&
      payload.code !== "STOCK_WIP_FF_WRITE_UNCERTAIN";
    if (confirming && !rejected)
      throw new ImportRequestError(UNCERTAIN_IMPORT, true);
    throw new ImportRequestError(
      isRecord(payload)
        ? responseMessage(payload, "ไม่สามารถนำเข้า Excel ได้")
        : "ไม่สามารถตรวจสอบ Excel ได้",
    );
  }
  return payload;
}

/* ---------------- Preview UI ---------------- */

function periodLabel(period: StockWipPeriod): string {
  if (period.view === "YEAR") return `รายปี พ.ศ. ${period.year_be}`;
  const label = STOCK_WIP_MONTH_SHEETS.find(
    (entry) => entry.month === period.month,
  )?.label;
  return `${label ?? period.month} ${period.year_be}`;
}

function quantityLabel(value: string | null): string {
  if (value === null) return "ไม่มีคอลัมน์";
  if (value === "") return "ว่าง";
  // Keep decimal text from Excel, without rounding or converting to Number.
  return value;
}

function ImportStats({ totals }: { totals: ImportTotals }) {
  const entries = [
    ["ชีต", totals.sheet_count],
    ["รายการ", totals.row_count],
    ["เพิ่มใหม่", totals.inserted],
    ["อัปเดต", totals.updated],
    ["เหมือนเดิม", totals.unchanged],
    ["ขัดแย้ง", totals.conflicts],
    ["คงข้อมูลเดิม", totals.preserved],
    ["รายละเอียดรายวัน", totals.daily_count],
    ["รายละเอียดเดือนในชีตรายปี", totals.year_month_count],
  ] as const;
  return (
    <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
      {entries.map(([label, value]) => (
        <div key={label} className="min-w-0 rounded-lg border bg-card p-3">
          <dt className="text-xs text-muted-foreground">{label}</dt>
          <dd
            className={`mt-1 text-xl font-semibold tabular-nums ${label === "ขัดแย้ง" && value > 0 ? "text-destructive" : ""}`}
          >
            {value.toLocaleString("th-TH")}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function Pagination({
  page,
  total,
  size,
  onChange,
}: {
  page: number;
  total: number;
  size: number;
  onChange: (page: number) => void;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  if (pages === 1) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
      <span>
        หน้า {page + 1} / {pages}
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

function IssuePanel({ issues }: { issues: ImportIssue[] }) {
  const [page, setPage] = useState(0);
  if (!issues.length) return null;
  return (
    <section
      className="space-y-3 rounded-lg border p-3"
      aria-label="ผลการตรวจสอบ Excel"
    >
      <h3 className="text-sm font-semibold">
        ผลการตรวจสอบ ({issues.length.toLocaleString("th-TH")})
      </h3>
      <ul className="divide-y rounded-md border">
        {issues
          .slice(page * ISSUE_PAGE_SIZE, (page + 1) * ISSUE_PAGE_SIZE)
          .map((issue, index) => (
            <li
              key={`${page}-${index}-${issue.code}`}
              className="flex items-start gap-2 p-3 text-sm"
            >
              <AlertCircle
                aria-hidden="true"
                className={`mt-0.5 size-4 shrink-0 ${issue.severity === "error" ? "text-destructive" : "text-amber-600 dark:text-amber-400"}`}
              />
              <div className="min-w-0 space-y-1 wrap-break-word">
                <p className="font-medium">
                  {issue.severity === "error" ? "ข้อผิดพลาด" : "คำเตือน"} ·{" "}
                  {issueLocation(issue)}
                </p>
                <p>{issue.message}</p>
              </div>
            </li>
          ))}
      </ul>
      <Pagination
        page={page}
        total={issues.length}
        size={ISSUE_PAGE_SIZE}
        onChange={setPage}
      />
    </section>
  );
}

function RowDetails({ row, sheet }: { row: PreviewRow; sheet: PreviewSheet }) {
  const fields = STOCK_WIP_MOVEMENT_FIELDS.filter(
    (field) => field !== "transfer_bio" || sheet.supports_bio_transfer,
  );
  const entries =
    sheet.period.view === "YEAR"
      ? row.year_months.map((entry) => ({
          key: String(entry.month),
          label:
            STOCK_WIP_MONTH_SHEETS.find((month) => month.month === entry.month)
              ?.label ?? String(entry.month),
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
          {sheet.period.view === "YEAR"
            ? "รายละเอียดรับ-จ่ายรายเดือน"
            : "รายละเอียดรับ-จ่ายรายวัน"}
        </DialogTitle>
        <DialogDescription className="wrap-break-word">
          {row.item.code_new} · {row.item.name} · {periodLabel(sheet.period)}
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        {entries.length ? (
          <Table
            className="min-w-max"
            containerProps={{ className: "rounded-md border" }}
          >
            <TableHeader className="bg-muted/50">
              <TableRow>
                <TableHead>
                  {sheet.period.view === "YEAR" ? "เดือน" : "วันที่ (ค.ศ.)"}
                </TableHead>
                {fields.map((field) => (
                  <TableHead key={field} className="text-right">
                    {FIELD_LABELS[field]}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {entries.map((entry) => (
                <TableRow key={entry.key}>
                  <TableCell>{entry.label}</TableCell>
                  {fields.map((field: StockWipMovementField) => (
                    <TableCell key={field} className="text-right tabular-nums">
                      {quantityLabel(entry.values[field])}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">
            ไม่มีรายละเอียดรายวันใน Excel แต่ยอดสรุปของงวดนี้ยังถูกนำเข้า
          </p>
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
  sheet: PreviewSheet;
  disabled: boolean;
}) {
  const searchId = useId();
  const [query, setQuery] = useState("");
  const [page, setPage] = useState(0);
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  const normalized = query.trim().toLocaleLowerCase("th-TH");
  const rows = sheet.rows.filter((row) =>
    [row.item.code_new, row.item.code_old ?? "", row.item.name].some((value) =>
      value.toLocaleLowerCase("th-TH").includes(normalized),
    ),
  );
  const fields = STOCK_WIP_SUMMARY_FIELDS.filter(
    (field) => field !== "transfer_bio" || sheet.supports_bio_transfer,
  );
  return (
    <section className="space-y-3 rounded-lg border p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="space-y-1">
          <h3 className="text-sm font-semibold">
            {sheet.excel_sheet_name} · {periodLabel(sheet.period)}
          </h3>
          <p className="text-xs text-muted-foreground">
            {sheet.preview_row_count} / {sheet.row_count} รายการในตัวอย่าง ·{" "}
            {sheet.supports_bio_transfer ? "มีคอลัมน์ BIO" : "ไม่มีคอลัมน์ BIO"}
          </p>
        </div>
        <div className="w-full space-y-1 sm:max-w-xs">
          <Label htmlFor={searchId}>ค้นหาในตัวอย่าง</Label>
          <Input
            id={searchId}
            value={query}
            disabled={disabled}
            onChange={(event) => {
              setQuery(event.target.value);
              setPage(0);
              setSelectedCode(null);
            }}
            placeholder="รหัสหรือชื่อสินค้า"
          />
        </div>
      </div>
      <p className="text-xs text-muted-foreground">
        ข้ามหัวกลุ่ม {sheet.skipped_group_rows} แถว · แถวรวม{" "}
        {sheet.skipped_total_rows} แถว · ศูนย์ในวันที่ไม่มีจริง{" "}
        {sheet.skipped_outside_month_zero_cells} ช่อง · นอกโครงสร้าง{" "}
        {sheet.skipped_unmapped_cells} ช่อง
      </p>
      <Table
        className="min-w-max"
        containerProps={{ className: "rounded-md border" }}
      >
        <TableHeader className="bg-muted/50">
          <TableRow>
            <TableHead>แถว Excel</TableHead>
            <TableHead>ลำดับ</TableHead>
            <TableHead>Code New</TableHead>
            <TableHead>Code Old</TableHead>
            <TableHead>ชื่อสินค้า</TableHead>
            {fields.map((field) => (
              <TableHead key={field} className="text-right">
                {FIELD_LABELS[field]}
              </TableHead>
            ))}
            <TableHead>รายละเอียด</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE).map((row) => (
            <TableRow key={row.item.code_new}>
              <TableCell className="tabular-nums">{row.source_row}</TableCell>
              <TableCell className="tabular-nums">{row.item.no}</TableCell>
              <TableCell className="font-medium">{row.item.code_new}</TableCell>
              <TableCell>{row.item.code_old ?? "ว่าง"}</TableCell>
              <TableCell>{row.item.name}</TableCell>
              {fields.map((field) => (
                <TableCell key={field} className="text-right tabular-nums">
                  {quantityLabel(row.summary[field])}
                </TableCell>
              ))}
              <TableCell>
                <Dialog
                  open={selectedCode === row.item.code_new}
                  onOpenChange={(open) => {
                    if (open && disabled) return;
                    setSelectedCode((current) =>
                      open
                        ? row.item.code_new
                        : current === row.item.code_new
                          ? null
                          : current,
                    );
                  }}
                >
                  <DialogTrigger asChild>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={disabled}
                    >
                      {sheet.period.view === "YEAR"
                        ? `ดูรายเดือน (${row.year_months.length})`
                        : `ดูรายวัน (${row.daily.length})`}
                    </Button>
                  </DialogTrigger>
                  {selectedCode === row.item.code_new && (
                    <RowDetails row={row} sheet={sheet} />
                  )}
                </Dialog>
              </TableCell>
            </TableRow>
          ))}
          {!rows.length && (
            <TableRow>
              <TableCell
                colSpan={fields.length + 6}
                className="h-20 text-center text-muted-foreground"
              >
                ไม่พบรายการในตัวอย่าง
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      <Pagination
        page={page}
        total={rows.length}
        size={PAGE_SIZE}
        onChange={(next) => {
          setPage(next);
          setSelectedCode(null);
        }}
      />
    </section>
  );
}

function SheetDetail({
  sheet,
  disabled,
}: {
  sheet: PreviewSheet;
  disabled: boolean;
}) {
  return (
    <DialogContent
      variant="preview"
      className="h-auto max-h-[calc(100dvh-1rem)] sm:h-auto sm:max-h-[92dvh] sm:max-w-6xl"
    >
      <DialogHeader className="pr-8">
        <DialogTitle>ดูรายการ Excel · {sheet.excel_sheet_name}</DialogTitle>
        <DialogDescription>
          {periodLabel(sheet.period)} ·{" "}
          {sheet.preview_row_count.toLocaleString("th-TH")} /{" "}
          {sheet.row_count.toLocaleString("th-TH")} รายการ
        </DialogDescription>
      </DialogHeader>
      <div className="min-h-0 min-w-0 flex-1 overflow-y-auto">
        <SheetRows
          key={sheet.source_sheet_name}
          sheet={sheet}
          disabled={disabled}
        />
      </div>
      <DialogFooter>
        <DialogClose asChild>
          <Button type="button" variant="outline">
            ปิดรายการ
          </Button>
        </DialogClose>
      </DialogFooter>
    </DialogContent>
  );
}

function PreviewPanel({
  preview,
  disabled,
}: {
  preview: ImportPreview;
  disabled: boolean;
}) {
  const [selectedSheet, setSelectedSheet] = useState<string | null>(null);
  return (
    <div className="space-y-4">
      <ImportStats totals={preview.totals} />
      {!preview.can_confirm && (
        <Alert variant="destructive">
          <AlertCircle aria-hidden="true" />
          <AlertTitle>ยังไม่สามารถยืนยันนำเข้าได้</AlertTitle>
          <AlertDescription>
            กรุณาตรวจสอบรายการขัดแย้งก่อน แล้วเลือกไฟล์หรือ Preview ใหม่
          </AlertDescription>
        </Alert>
      )}
      <IssuePanel issues={preview.issues} />
      <section className="space-y-3" aria-label="ชีตที่พบใน Excel">
        <h3 className="text-sm font-semibold">งวดที่พบในไฟล์</h3>
        <Table
          containerProps={{ className: "rounded-md border" }}
          className="min-w-max"
        >
          <TableHeader className="bg-muted/50">
            <TableRow>
              <TableHead>ชีต / งวด</TableHead>
              {[
                "รายการ",
                "เพิ่ม",
                "อัปเดต",
                "เหมือนเดิม",
                "ขัดแย้ง",
                "คงเดิม",
                "รายวัน",
                "รายเดือน",
              ].map((label) => (
                <TableHead key={label} className="text-right">
                  {label}
                </TableHead>
              ))}
              <TableHead>ตัวอย่าง</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {preview.sheets.map((entry) => (
              <TableRow
                key={entry.source_sheet_name}
                data-state={
                  selectedSheet === entry.source_sheet_name
                    ? "selected"
                    : undefined
                }
              >
                <TableCell>
                  <p className="font-medium">{entry.excel_sheet_name}</p>
                  <p className="text-xs text-muted-foreground">
                    {periodLabel(entry.period)}
                  </p>
                </TableCell>
                {COUNT_FIELDS.map((field) => (
                  <TableCell
                    key={field}
                    className={`text-right tabular-nums ${field === "conflicts" && entry[field] > 0 ? "font-semibold text-destructive" : ""}`}
                  >
                    {entry[field]}
                  </TableCell>
                ))}
                <TableCell>
                  <Dialog
                    open={selectedSheet === entry.source_sheet_name}
                    onOpenChange={(open) => {
                      if (open && disabled) return;
                      setSelectedSheet((current) =>
                        open
                          ? entry.source_sheet_name
                          : current === entry.source_sheet_name
                            ? null
                            : current,
                      );
                    }}
                  >
                    <DialogTrigger asChild>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={disabled}
                      >
                        ดูรายการ
                      </Button>
                    </DialogTrigger>
                    {selectedSheet === entry.source_sheet_name && (
                      <SheetDetail sheet={entry} disabled={disabled} />
                    )}
                  </Dialog>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </section>
      <p className="text-xs text-muted-foreground">
        แสดงตัวอย่างสูงสุด 50 รายการต่อชีต ระบบบันทึกทุกรายการที่ผ่านการตรวจสอบ
        ไม่จำกัดเฉพาะรายการที่แสดง
      </p>
    </div>
  );
}

/* ---------------- Dialog lifecycle ---------------- */

function ImportDialogSession({
  onOpenChange,
  onImported,
  onReloadRequired,
}: StockWipFfImportDialogProps) {
  const fileId = useId();
  const requestLock = useRef(false);
  const reloadLock = useRef(false);
  const completedLock = useRef(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [previewVersion, setPreviewVersion] = useState(0);
  const [result, setResult] = useState<StockWipFfImportResult | null>(null);
  const [busy, setBusy] = useState<ImportAction | null>(null);
  const [error, setError] = useState("");
  const [reloadRequired, setReloadRequired] = useState(false);
  const disabled = busy !== null || reloadRequired || result !== null;
  const canConfirm = Boolean(
    file && preview?.can_confirm && preview.preview_token && !disabled,
  );

  async function selectFile(next: File | null) {
    if (
      !next ||
      requestLock.current ||
      reloadLock.current ||
      completedLock.current
    ) {
      return;
    }
    setPreview(null);
    setError("");
    const problem = validateFile(next);
    setFile(problem ? null : next);
    if (problem) {
      setError(problem);
      return;
    }

    requestLock.current = true;
    setBusy("import_preview");
    try {
      const payload = await requestStockWipFfImport("import_preview", next);
      const checked = readStockWipFfImportPreview(payload, next.name);
      setPreviewVersion((version) => version + 1);
      setPreview(checked);
    } catch (failure) {
      setError(
        failure instanceof Error
          ? failure.message
          : "ไม่สามารถตรวจสอบ Excel ได้",
      );
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
  }

  async function confirmImport() {
    if (
      !file ||
      !preview?.can_confirm ||
      !preview.preview_token ||
      requestLock.current ||
      reloadLock.current ||
      completedLock.current
    )
      return;
    requestLock.current = true;
    setBusy("import_confirm");
    setError("");
    let saved: StockWipFfImportResult | null = null;
    let uncertainMessage: string | null = null;
    try {
      const payload = await requestStockWipFfImport(
        "import_confirm",
        file,
        preview.preview_token,
      );
      saved = readStockWipFfImportResult(payload, preview);
      completedLock.current = true;
      setResult(saved);
    } catch (failure) {
      const uncertain =
        !(failure instanceof ImportRequestError) || failure.reloadRequired;
      const message = uncertain ? UNCERTAIN_IMPORT : failure.message;
      setError(message);
      setPreview(null);
      if (uncertain) {
        reloadLock.current = true;
        setReloadRequired(true);
        uncertainMessage = message;
      }
    } finally {
      requestLock.current = false;
      setBusy(null);
    }
    if (uncertainMessage) onReloadRequired(uncertainMessage);
    // Notify the workspace after confirmation, never from a preview response.
    if (saved) onImported(saved);
  }

  function close() {
    if (!requestLock.current) onOpenChange(false);
  }

  return (
    <Dialog
      open
      onOpenChange={(next) => {
        if (!next) close();
      }}
    >
      <DialogContent
        variant="preview"
        showCloseButton={busy === null}
        onEscapeKeyDown={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
        onPointerDownOutside={(event) => {
          if (requestLock.current) event.preventDefault();
        }}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet
              aria-hidden="true"
              className="size-5 text-primary"
            />
            นำเข้า Excel สต็อก WIP FF
          </DialogTitle>
          <DialogDescription>
            อ่านข้อมูลรายปีและรายเดือนจากไฟล์ Excel โดยไม่คำนวณยอดใหม่
            ตรวจสอบตัวอย่างก่อนยืนยันบันทึกจริง
          </DialogDescription>
        </DialogHeader>
        <div
          className="min-h-0 flex-1 space-y-4 overflow-y-auto p-1"
          aria-busy={busy !== null}
        >
          <section className="space-y-3 rounded-lg border p-3">
            <Label htmlFor={fileId}>ไฟล์ Excel (.xlsx)</Label>
            <Input
              id={fileId}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              disabled={disabled}
              onChange={(event) => {
                const next = event.currentTarget.files?.[0] ?? null;
                event.currentTarget.value = "";
                void selectFile(next);
              }}
            />
            <p className="text-xs text-muted-foreground">
              เลือกไฟล์แล้วระบบจะแสดงตัวอย่างอัตโนมัติ โดยยังไม่บันทึกข้อมูล
            </p>
            <p className="text-xs text-muted-foreground">
              รองรับ Data-WIP 68, 69 และ Data-WIP 1–12 ตามโครงสร้างปัจจุบัน
              ขนาดคำขอรวมไม่เกิน 4 MiB
            </p>
            {file && (
              <p className="break-all text-sm font-medium">
                {file.name} ·{" "}
                {(file.size / 1024).toLocaleString("th-TH", {
                  maximumFractionDigits: 1,
                })}{" "}
                KiB
              </p>
            )}
          </section>
          <Alert>
            <AlertCircle aria-hidden="true" />
            <AlertTitle>รูปแบบการนำเข้า</AlertTitle>
            <AlertDescription>
              เพิ่มรายการใหม่และอัปเดตเฉพาะทะเบียนที่ตรงกันในงวดเดียวกัน
              ไม่ลบรายการเดิมที่ไม่มีใน Excel
              และจะไม่แก้ทะเบียนที่ขัดแย้งโดยอัตโนมัติ
            </AlertDescription>
          </Alert>
          {error && (
            <Alert variant="destructive">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                {reloadRequired
                  ? "ต้องโหลดข้อมูลล่าสุด"
                  : "ไม่สามารถดำเนินการได้"}
              </AlertTitle>
              <AlertDescription>{error}</AlertDescription>
            </Alert>
          )}
          {busy && (
            <p
              role="status"
              className="flex items-center gap-2 text-sm text-muted-foreground"
            >
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              {busy === "import_preview"
                ? "กำลังอ่านและตรวจสอบ Excel"
                : "กำลังบันทึกทุกงวด กรุณาอย่าปิดหน้าต่าง"}
            </p>
          )}
          {result ? (
            <div className="space-y-3">
              <Alert role="status">
                <CheckCircle2
                  aria-hidden="true"
                  className="text-emerald-600 dark:text-emerald-400"
                />
                <AlertTitle>นำเข้า Excel สำเร็จ</AlertTitle>
                <AlertDescription>
                  บันทึก {result.totals.sheet_count} ชีต · เพิ่ม{" "}
                  {result.totals.inserted} รายการ · อัปเดต{" "}
                  {result.totals.updated} รายการ · เหมือนเดิม{" "}
                  {result.totals.unchanged} รายการ
                </AlertDescription>
              </Alert>
              <ImportStats totals={result.totals} />
              <IssuePanel issues={result.issues} />
            </div>
          ) : (
            preview && (
              <PreviewPanel
                key={previewVersion}
                preview={preview}
                disabled={disabled}
              />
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
            {result || reloadRequired ? "ปิด" : "ยกเลิก"}
          </Button>
          {!result && !reloadRequired && (
            <Button
              type="button"
              disabled={!canConfirm}
              onClick={() => {
                void confirmImport();
              }}
            >
              {busy === "import_confirm" && (
                <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              )}
              {busy === "import_confirm"
                ? "กำลังนำเข้า..."
                : "ยืนยันนำเข้า Excel"}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function StockWipFfImportDialog(props: StockWipFfImportDialogProps) {
  // Reopening starts a new session; no preview/token from another file survives.
  return props.open ? <ImportDialogSession {...props} /> : null;
}
