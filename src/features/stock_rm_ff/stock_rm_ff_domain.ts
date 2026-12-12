/**
 * Stock RM FF: shared domain for persisted snapshots, editable drafts,
 * and Excel import. This module contains pure helpers only.
 * No API, database, browser storage, or automatic Excel recalculation.
 *
 * Source workbook: Stock RM FF 2569.xlsx
 * - ST.RM 68  (the Excel worksheet name has one trailing space)
 * - ST.RM 69
 * - Jan through Dec (B.E. 2569)
 * - สรุปยอดรับ FF 69 (separate received-material report)
 *
 * The Excel heading "ราคา" is represented as "value" (total monetary
 * value). "เฉลี่ย" is represented as "average_price". Neither is derived
 * automatically from weight.
 */

export const STOCK_RM_MONTHS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;

export type StockRmMonth = (typeof STOCK_RM_MONTHS)[number];

/** The default report stays on the original workbook year. */
export const STOCK_RM_LEGACY_REPORT_YEAR_BE = 2569;

export const STOCK_RM_MONTH_SHEETS = [
  { month: 1, sheet_name: "Jan", label: "มกราคม" },
  { month: 2, sheet_name: "Feb", label: "กุมภาพันธ์" },
  { month: 3, sheet_name: "Mar", label: "มีนาคม" },
  { month: 4, sheet_name: "Apr", label: "เมษายน" },
  { month: 5, sheet_name: "May", label: "พฤษภาคม" },
  { month: 6, sheet_name: "Jun", label: "มิถุนายน" },
  { month: 7, sheet_name: "Jul", label: "กรกฎาคม" },
  { month: 8, sheet_name: "Aug", label: "สิงหาคม" },
  { month: 9, sheet_name: "Sep", label: "กันยายน" },
  { month: 10, sheet_name: "Oct", label: "ตุลาคม" },
  { month: 11, sheet_name: "Nov", label: "พฤศจิกายน" },
  { month: 12, sheet_name: "Dec", label: "ธันวาคม" },
] as const satisfies readonly {
  month: StockRmMonth;
  sheet_name: string;
  label: string;
}[];

export type StockRmMonthSheetName =
  (typeof STOCK_RM_MONTH_SHEETS)[number]["sheet_name"];

/** A period identifies an independent saved snapshot, not a workbook index. */
export type StockRmAnnualPeriod = { view: "YEAR"; year_be: number };
export type StockRmMonthlyPeriod = {
  view: "MONTH";
  year_be: number;
  month: StockRmMonth;
};
export type StockRmPeriod = StockRmAnnualPeriod | StockRmMonthlyPeriod;

/** Four-digit Buddhist Era years keep the existing period key/ISO contract. */
export function isStockRmYear(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 1000 &&
    value <= 9999
  );
}

export function isStockRmMonth(value: unknown): value is StockRmMonth {
  return STOCK_RM_MONTHS.some((month) => month === value);
}

/** Convert only from an explicitly known calendar; never guess from a suffix. */
export function normalizeStockRmYear(
  value: unknown,
  calendar: "BE" | "AD",
): number | null {
  if (typeof value !== "number" || !Number.isSafeInteger(value)) return null;
  if (calendar !== "BE" && calendar !== "AD") return null;
  const yearBe = calendar === "AD" ? value + 543 : value;
  return isStockRmYear(yearBe) ? yearBe : null;
}

export function isStockRmPeriod(value: unknown): value is StockRmPeriod {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const period = value as Record<string, unknown>;
  if (!isStockRmYear(period.year_be)) return false;
  if (period.view === "YEAR") return period.month === undefined;
  return period.view === "MONTH" && isStockRmMonth(period.month);
}

/** First 15 numeric columns (C:Q), each source group has three metrics. */
export const STOCK_RM_MAIN_GROUPS = [
  { id: "opening", label: "ยกมา" },
  { id: "received", label: "รับเข้า" },
  { id: "combined", label: "รวม" },
  { id: "issued", label: "จ่าย" },
  { id: "closing", label: "คงเหลือ" },
] as const;

export const STOCK_RM_MAIN_METRICS = [
  { id: "weight", label: "น้ำหนัก" },
  { id: "average_price", label: "เฉลี่ย" },
  { id: "value", label: "ราคา" },
] as const;

export const STOCK_RM_MAIN_FIELDS = [
  "opening_weight",
  "opening_average_price",
  "opening_value",
  "received_weight",
  "received_average_price",
  "received_value",
  "combined_weight",
  "combined_average_price",
  "combined_value",
  "issued_weight",
  "issued_average_price",
  "issued_value",
  "closing_weight",
  "closing_average_price",
  "closing_value",
] as const;

export type StockRmMainField = (typeof STOCK_RM_MAIN_FIELDS)[number];

/**
 * U:Z (Sum) contains receipts and a breakdown of raw-material issues.
 * These are kept independently of the formulas in columns C:Q.
 */
export const STOCK_RM_TOTAL_FIELDS = [
  "total_received_weight",
  "total_received_value",
  "total_issued_for_production",
  "total_issued_adjustment",
  "total_issued_discarded",
  "total_issued_weight",
] as const;

export type StockRmTotalField = (typeof STOCK_RM_TOTAL_FIELDS)[number];

export const STOCK_RM_SUMMARY_FIELDS = [
  ...STOCK_RM_MAIN_FIELDS,
  ...STOCK_RM_TOTAL_FIELDS,
] as const;

export type StockRmSummaryField =
  (typeof STOCK_RM_SUMMARY_FIELDS)[number];

/** Five columns repeat for each calendar day and each annual month. */
export const STOCK_RM_MOVEMENT_FIELDS = [
  "received_weight",
  "received_value",
  "issued_for_production",
  "issued_adjustment",
  "issued_discarded",
] as const;

export type StockRmMovementField =
  (typeof STOCK_RM_MOVEMENT_FIELDS)[number];

export type StockRmSummaryValues = Record<StockRmSummaryField, string>;
export type StockRmMovementValues = Record<StockRmMovementField, string>;

/**
 * The source column "รายการ / New" contains a code, not a separate name.
 * Keep an optional name for a future verified mapping; do not invent one.
 * The workbook does not declare a universal weight unit in its headers.
 */
export interface StockRmItem {
  no: number;
  code_new: string;
  name: string | null;
}

export interface StockRmDailyEntry {
  date: string; // Gregorian YYYY-MM-DD
  values: StockRmMovementValues;
}

/** The annual sheets show the same five movement fields for Jan-Dec. */
export interface StockRmYearMonthEntry {
  month: StockRmMonth;
  values: StockRmMovementValues;
}

export interface StockRmRow {
  item: StockRmItem;
  summary: StockRmSummaryValues;
  remark: string; // Excel column R; empty string is an empty cell.
  daily: StockRmDailyEntry[]; // Monthly sheets only.
  year_months: StockRmYearMonthEntry[]; // Annual sheets only.
}

export interface StockRmSheet {
  id: string;
  period: StockRmPeriod;
  source_sheet_name: string;
  rows: StockRmRow[];
  created_at: string;
  updated_at: string;
}

/** Input for creating one RM item in a monthly draft. */
export interface StockRmCreateInput {
  code_new: string;
  remark: string;
  daily: StockRmDailyEntry[];
}

export interface StockRmFilters {
  period: StockRmPeriod;
  search: string;
}

export const DEFAULT_STOCK_RM_FILTERS: StockRmFilters = {
  period: { view: "MONTH", year_be: STOCK_RM_LEGACY_REPORT_YEAR_BE, month: 1 },
  search: "",
};

export type StockRmValidationErrors = Record<string, string>;

/** The 15th sheet is a separate report, not a thirteenth month. */
export const STOCK_RM_RECEIPT_REPORT_SHEET = "สรุปยอดรับ FF 69";

export interface StockRmReceiptValues {
  weight: string;
  value: string;
}

export interface StockRmReceiptMonth {
  month: StockRmMonth;
  values: StockRmReceiptValues;
}

export interface StockRmReceiptReportRow {
  item: StockRmItem;
  annual: StockRmReceiptValues;
  months: StockRmReceiptMonth[];
}

export interface StockRmReceiptReport {
  source_sheet_name: typeof STOCK_RM_RECEIPT_REPORT_SHEET;
  year_be: 2569;
  rows: StockRmReceiptReportRow[];
}

export function stockRmPeriodKey(period: StockRmPeriod): string {
  if (!isStockRmPeriod(period)) throw new Error("The Stock RM period is invalid.");
  return period.view === "YEAR"
    ? `year-${period.year_be}`
    : `month-${period.year_be}-${String(period.month).padStart(2, "0")}`;
}

/** Canonical stored name; preserve the legacy trailing space for 2568. */
export function stockRmSourceSheetName(period: StockRmPeriod): string {
  if (!isStockRmPeriod(period)) throw new Error("The Stock RM period is invalid.");
  if (period.view === "YEAR") {
    return period.year_be === 2568
      ? "ST.RM 68 "
      : `ST.RM ${String(period.year_be).slice(-2)}`;
  }
  return STOCK_RM_MONTH_SHEETS[period.month - 1].sheet_name;
}

/**
 * Candidate worksheet periods for the existing workbook layout: prior year,
 * current year, and twelve months of the explicitly supplied report year.
 * Candidates do not imply that a worksheet exists or should be imported.
 */
export function stockRmImportPeriodsForYear(
  reportYearBe: number,
): StockRmPeriod[] {
  if (!isStockRmYear(reportYearBe)) return [];
  const annual: StockRmAnnualPeriod[] = [];
  if (isStockRmYear(reportYearBe - 1)) {
    annual.push({ view: "YEAR", year_be: reportYearBe - 1 });
  }
  annual.push({ view: "YEAR", year_be: reportYearBe });
  return [
    ...annual,
    ...STOCK_RM_MONTHS.map(
      (month): StockRmMonthlyPeriod => ({
        view: "MONTH",
        year_be: reportYearBe,
        month,
      }),
    ),
  ];
}

/**
 * Resolve a stock worksheet only within an independently verified full BE year.
 * A two-digit annual sheet name alone is never sufficient evidence of its year.
 * Outer whitespace is tolerated on the Excel name, while stored names remain
 * canonical. The separate receipt report is not a StockRmPeriod.
 */
export function resolveStockRmImportPeriod(
  reportYearBe: unknown,
  sheetName: unknown,
): StockRmPeriod | null {
  if (!isStockRmYear(reportYearBe) || typeof sheetName !== "string") return null;
  return (
    stockRmImportPeriodsForYear(reportYearBe).find(
      (period) => stockRmSourceSheetName(period).trim() === sheetName.trim(),
    ) ?? null
  );
}

/* ---------------- Excel layout (one-based columns) ---------------- */

export const STOCK_RM_EXCEL_COLUMNS = {
  header_rows: 4,
  first_data_row: 5,
  no: 1, // A
  code_new: 2, // B
  main_start: 3, // C:Q (15 fields)
  remark: 18, // R
  total_start: 21, // U:Z (6 fields)
  movement_start: 28, // AB
  movement_width: 5,
  annual_slots: 12, // AB:CI
  daily_slots: 31, // AB:FZ, including dates outside a shorter month
} as const;

export function stockRmExcelSummaryColumn(field: StockRmSummaryField): number {
  const mainIndex = STOCK_RM_MAIN_FIELDS.findIndex((key) => key === field);
  if (mainIndex >= 0) return STOCK_RM_EXCEL_COLUMNS.main_start + mainIndex;
  const totalIndex = STOCK_RM_TOTAL_FIELDS.findIndex((key) => key === field);
  if (totalIndex >= 0) return STOCK_RM_EXCEL_COLUMNS.total_start + totalIndex;
  throw new Error("The Stock RM Excel summary field is invalid.");
}

/**
 * Physical Excel slot, not a validated calendar day. The parser must inspect
 * slots 29-31 even for short months to detect non-zero out-of-calendar cells.
 * For YEAR, slot is the month number; for MONTH, slot is the column's day.
 */
export function stockRmExcelMovementColumn(
  period: StockRmPeriod,
  slot: number,
  field: StockRmMovementField,
): number {
  if (!isStockRmPeriod(period)) throw new Error("The Stock RM period is invalid.");
  const slots =
    period.view === "YEAR"
      ? STOCK_RM_EXCEL_COLUMNS.annual_slots
      : STOCK_RM_EXCEL_COLUMNS.daily_slots;
  const index = STOCK_RM_MOVEMENT_FIELDS.findIndex((key) => key === field);
  if (!Number.isInteger(slot) || slot < 1 || slot > slots || index < 0) {
    throw new Error("The Stock RM Excel movement column is invalid.");
  }
  return (
    STOCK_RM_EXCEL_COLUMNS.movement_start +
    (slot - 1) * STOCK_RM_EXCEL_COLUMNS.movement_width +
    index
  );
}

export function blankStockRmSummary(): StockRmSummaryValues {
  return Object.fromEntries(
    STOCK_RM_SUMMARY_FIELDS.map((field) => [field, ""]),
  ) as StockRmSummaryValues;
}

export function blankStockRmMovement(): StockRmMovementValues {
  return {
    received_weight: "",
    received_value: "",
    issued_for_production: "",
    issued_adjustment: "",
    issued_discarded: "",
  };
}

export function blankStockRmCreateInput(): StockRmCreateInput {
  return {
    code_new: "",
    remark: "",
    daily: [],
  };
}

export function blankStockRmSheet(
  period: StockRmPeriod,
  items: readonly StockRmItem[] = [],
): StockRmSheet {
  return {
    id: stockRmPeriodKey(period),
    period: { ...period },
    source_sheet_name: stockRmSourceSheetName(period),
    rows: items.map((item) => ({
      item: { ...item },
      summary: blankStockRmSummary(),
      remark: "",
      daily: [],
      year_months: [],
    })),
    created_at: "",
    updated_at: "",
  };
}

/** Actual Gregorian days only; annual/invalid periods have no daily slots. */
export function stockRmDaysInMonth(period: StockRmPeriod): number[] {
  if (!isStockRmPeriod(period) || period.view !== "MONTH") return [];
  const lastDay = new Date(
    Date.UTC(period.year_be - 543, period.month, 0),
  ).getUTCDate();
  return Array.from({ length: lastDay }, (_, index) => index + 1);
}

/** Convert a real calendar day to Gregorian ISO; never roll into next month. */
export function stockRmDateForDay(
  period: StockRmPeriod,
  day: number,
): string | null {
  if (
    !isStockRmPeriod(period) ||
    period.view !== "MONTH" ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > new Date(Date.UTC(period.year_be - 543, period.month, 0)).getUTCDate()
  ) {
    return null;
  }
  const year = String(period.year_be - 543).padStart(4, "0");
  const month = String(period.month).padStart(2, "0");
  return `${year}-${month}-${String(day).padStart(2, "0")}`;
}

/** Reject non-existent dates and dates outside the selected month. */
export function isStockRmDateInMonth(
  date: string,
  period: StockRmPeriod,
): boolean {
  if (typeof date !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }
  return stockRmDateForDay(period, Number(date.slice(-2))) === date;
}

/**
 * Empty source cells are not zero. This validates number syntax only.
 * Signed decimals are accepted because no restriction on adjustments or
 * negative balances has been agreed; no calculations are performed here.
 */
export function isValidStockRmNumber(value: string): boolean {
  const text = value.trim();
  return text === "" || /^-?(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text);
}

function patchStockRmRow(
  sheet: StockRmSheet,
  codeNew: string,
  update: (row: StockRmRow) => StockRmRow,
): StockRmSheet {
  if (!sheet.rows.some((row) => row.item.code_new === codeNew)) {
    throw new Error(`Unknown Stock RM FF item: ${codeNew}`);
  }

  return {
    ...sheet,
    rows: sheet.rows.map((row) =>
      row.item.code_new === codeNew ? update(row) : row,
    ),
  };
}

/** Pure state update: does not save the sheet or change other fields. */
export function updateStockRmSummary(
  sheet: StockRmSheet,
  codeNew: string,
  field: StockRmSummaryField,
  value: string,
): StockRmSheet {
  return patchStockRmRow(sheet, codeNew, (row) => ({
    ...row,
    summary: { ...row.summary, [field]: value },
  }));
}

export function updateStockRmRemark(
  sheet: StockRmSheet,
  codeNew: string,
  value: string,
): StockRmSheet {
  return patchStockRmRow(sheet, codeNew, (row) => ({
    ...row,
    remark: value,
  }));
}

/** For monthly sheets only; insert a missing date in chronological order. */
export function updateStockRmDaily(
  sheet: StockRmSheet,
  codeNew: string,
  date: string,
  field: StockRmMovementField,
  value: string,
): StockRmSheet {
  if (!isStockRmDateInMonth(date, sheet.period)) {
    throw new Error("The daily date is outside the selected RM month.");
  }

  return patchStockRmRow(sheet, codeNew, (row) => {
    const existing = row.daily.find((entry) => entry.date === date);
    const nextEntry: StockRmDailyEntry = {
      date,
      values: {
        ...(existing?.values ?? blankStockRmMovement()),
        [field]: value,
      },
    };

    return {
      ...row,
      daily: existing
        ? row.daily.map((entry) => (entry.date === date ? nextEntry : entry))
        : [...row.daily, nextEntry].sort((left, right) =>
            left.date.localeCompare(right.date),
          ),
    };
  });
}

/** Annual sheets contain a five-field summary for each month. */
export function updateStockRmYearMonth(
  sheet: StockRmSheet,
  codeNew: string,
  month: StockRmMonth,
  field: StockRmMovementField,
  value: string,
): StockRmSheet {
  if (sheet.period.view !== "YEAR") {
    throw new Error("Monthly sheets do not contain annual month summaries.");
  }
  if (!STOCK_RM_MONTHS.includes(month)) {
    throw new Error("The annual RM month is invalid.");
  }

  return patchStockRmRow(sheet, codeNew, (row) => {
    const existing = row.year_months.find((entry) => entry.month === month);
    const nextEntry: StockRmYearMonthEntry = {
      month,
      values: {
        ...(existing?.values ?? blankStockRmMovement()),
        [field]: value,
      },
    };

    return {
      ...row,
      year_months: existing
        ? row.year_months.map((entry) =>
            entry.month === month ? nextEntry : entry,
          )
        : [...row.year_months, nextEntry].sort(
            (left, right) => left.month - right.month,
          ),
    };
  });
}

/**
 * Validation checks structure and numeric syntax only. It does not infer
 * missing values, recalculate cost averages, or reconcile daily/monthly/
 * yearly totals. The Excel source contains formulas, not business rules
 * approved for live recalculation.
 */
export function validateStockRmSheet(
  sheet: StockRmSheet,
): StockRmValidationErrors {
  const errors: StockRmValidationErrors = {};

  if (!isStockRmPeriod(sheet.period)) {
    errors.period = "The Stock RM period is invalid.";
    return errors;
  }
  if (sheet.id !== stockRmPeriodKey(sheet.period)) {
    errors.id = "Sheet id does not match its period.";
  }
  if (sheet.source_sheet_name !== stockRmSourceSheetName(sheet.period)) {
    errors.source_sheet_name = "Source Excel sheet does not match its period.";
  }

  const itemCodes = new Set<string>();

  for (const row of sheet.rows) {
    const code = row.item.code_new;
    const trimmedCode = code.trim();
    // Match the existing API: Code New is unique within a single period.
    // The display ordinal may restart for a new material group.
    if (!trimmedCode || itemCodes.has(trimmedCode)) {
      errors[`item.${code || "blank"}`] = "The RM item code is missing or duplicated.";
    }
    itemCodes.add(trimmedCode);

    if (!Number.isInteger(row.item.no) || row.item.no < 1) {
      errors[`${code}.item.no`] = "The item number must be a positive integer.";
    }
    if (row.item.name !== null && typeof row.item.name !== "string") {
      errors[`${code}.item.name`] = "The item name must be text or null.";
    }
    if (typeof row.remark !== "string") {
      errors[`${code}.remark`] = "The remark must be text.";
    }

    for (const field of STOCK_RM_SUMMARY_FIELDS) {
      const value = row.summary[field];
      if (typeof value !== "string" || !isValidStockRmNumber(value)) {
        errors[`${code}.summary.${field}`] =
          "Enter a valid number or leave the cell empty.";
      }
    }

    if (sheet.period.view === "YEAR" && row.daily.length > 0) {
      errors[`${code}.daily`] = "Annual sheets cannot contain daily entries.";
    }
    if (sheet.period.view === "MONTH" && row.year_months.length > 0) {
      errors[`${code}.year_months`] =
        "Monthly sheets cannot contain annual month entries.";
    }

    const dates = new Set<string>();
    for (const entry of row.daily) {
      if (!isStockRmDateInMonth(entry.date, sheet.period)) {
        errors[`${code}.daily.${entry.date}`] =
          "Daily date is outside the selected month.";
      }
      if (dates.has(entry.date)) {
        errors[`${code}.daily.duplicate.${entry.date}`] =
          "The daily date occurs more than once.";
      }
      dates.add(entry.date);

      for (const field of STOCK_RM_MOVEMENT_FIELDS) {
        const value = entry.values[field];
        if (typeof value !== "string" || !isValidStockRmNumber(value)) {
          errors[`${code}.daily.${entry.date}.${field}`] =
            "Enter a valid number or leave the cell empty.";
        }
      }
    }

    const months = new Set<number>();
    for (const entry of row.year_months) {
      if (!STOCK_RM_MONTHS.some((month) => month === entry.month)) {
        errors[`${code}.year_months.${entry.month}`] =
          "The annual summary month is invalid.";
      }
      if (months.has(entry.month)) {
        errors[`${code}.year_months.duplicate.${entry.month}`] =
          "The annual summary month occurs more than once.";
      }
      months.add(entry.month);

      for (const field of STOCK_RM_MOVEMENT_FIELDS) {
        const value = entry.values[field];
        if (typeof value !== "string" || !isValidStockRmNumber(value)) {
          errors[`${code}.year_months.${entry.month}.${field}`] =
            "Enter a valid number or leave the cell empty.";
        }
      }
    }
  }

  return errors;
}

/** Add one item to the selected monthly draft without changing other rows. */
export function addStockRmRow(
  sheet: StockRmSheet,
  input: StockRmCreateInput,
): StockRmSheet {
  if (sheet.period.view !== "MONTH") {
    throw new Error("Stock RM FF creation requires a monthly sheet.");
  }

  const codeNew = input.code_new.trim();
  if (!codeNew) {
    throw new Error("The RM item code is required.");
  }
  if (sheet.rows.some((row) => row.item.code_new.trim() === codeNew)) {
    throw new Error("The RM item code already exists in the selected month.");
  }

  const nextNo =
    sheet.rows.reduce((highest, row) => Math.max(highest, row.item.no), 0) +
    1;
  const row: StockRmRow = {
    item: {
      no: nextNo,
      code_new: codeNew,
      name: null,
    },
    summary: blankStockRmSummary(),
    remark: input.remark,
    daily: input.daily
      .map((entry) => ({
        date: entry.date,
        values: { ...entry.values },
      }))
      .sort((left, right) => left.date.localeCompare(right.date)),
    year_months: [],
  };

  // Reuse existing structural and numeric validation for the new row.
  const errors = validateStockRmSheet({ ...sheet, rows: [row] });
  const firstError = Object.values(errors)[0];
  if (firstError) {
    throw new Error(firstError);
  }

  return { ...sheet, rows: [...sheet.rows, row] };
}

/** Immutable in-memory upsert. A browser refresh resets all mock edits. */
export function saveStockRmSheet(
  sheets: readonly StockRmSheet[],
  draft: StockRmSheet,
  nowIso: string,
): StockRmSheet[] {
  const errors = validateStockRmSheet(draft);
  if (Object.keys(errors).length > 0) {
    throw new Error("Stock RM FF contains invalid fields and cannot be saved.");
  }
  if (!Number.isFinite(Date.parse(nowIso))) {
    throw new Error("The save timestamp is invalid.");
  }

  const previous = sheets.find((sheet) => sheet.id === draft.id);
  const saved: StockRmSheet = {
    ...draft,
    period: { ...draft.period },
    rows: draft.rows.map((row) => ({
      ...row,
      item: { ...row.item },
      summary: { ...row.summary },
      daily: row.daily.map((entry) => ({
        date: entry.date,
        values: { ...entry.values },
      })),
      year_months: row.year_months.map((entry) => ({
        month: entry.month,
        values: { ...entry.values },
      })),
    })),
    created_at: previous?.created_at || draft.created_at || nowIso,
    updated_at: nowIso,
  };

  return previous
    ? sheets.map((sheet) => (sheet.id === saved.id ? saved : sheet))
    : [...sheets, saved];
}

/* ---------------- Read-only report aggregates ---------------- */

/** Business rules approved for Stock RM FF report totals (option B). */
export const STOCK_RM_IQ_EXCLUDED_CODES = [
  "1101",
  "1904",
  "1905",
  "2211",
] as const;

export const STOCK_RM_AI_CO_CODES = ["1101", "2211"] as const;

export type StockRmAggregateKind = "ST" | "GT" | "IQ" | "AI-CO";

/**
 * Display-only row: deliberately has no item, ordinal, or remark.
 * It must never be appended to StockRmSheet.rows or sent to the save API.
 * A null group_key on an ST row means the code has no leading ASCII digit.
 * A blank aggregate cell means at least one source value is invalid.
 */
export interface StockRmAggregateRow {
  readonly kind: StockRmAggregateKind;
  readonly group_key: string | null;
  readonly row_count: number;
  readonly summary: Readonly<StockRmSummaryValues>;
  readonly daily: readonly StockRmDailyEntry[];
  readonly year_months: readonly StockRmYearMonthEntry[];
}

export interface StockRmAggregates {
  readonly subtotals: readonly StockRmAggregateRow[];
  readonly grand_total: StockRmAggregateRow;
  readonly iq: StockRmAggregateRow;
  readonly ai_co: StockRmAggregateRow;
}

/** Return the first digit only; never guess a category for other codes. */
export function stockRmGroupKey(codeNew: string): string | null {
  return /^[0-9]/.exec(codeNew.trim())?.[0] ?? null;
}

export function isStockRmIqCode(codeNew: string): boolean {
  const code = codeNew.trim();
  return !STOCK_RM_IQ_EXCLUDED_CODES.some((excluded) => excluded === code);
}

export function isStockRmAiCoCode(codeNew: string): boolean {
  const code = codeNew.trim();
  return STOCK_RM_AI_CO_CODES.some((included) => included === code);
}

/**
 * SUM decimal strings without floating-point rounding (e.g. 0.1 + 0.2).
 * Empty source cells are ignored, as with Excel SUM. All-empty inputs sum to
 * zero. Invalid editable values make the aggregate unavailable instead of
 * silently producing a partial total. When summing ST values for GT, a blank
 * ST is also unavailable and must propagate to GT.
 */
export function sumStockRmCells(
  values: readonly string[],
  fromAggregates: boolean,
): string {
  const zero = BigInt(0);
  const ten = BigInt(10);
  let total = zero;
  let scale = 0;

  for (const value of values) {
    const text = value.trim();
    if (text === "") {
      if (fromAggregates) return "";
      continue;
    }
    if (!isValidStockRmNumber(text)) return "";

    const [whole, fraction = ""] = text.split(".");
    const coefficient = BigInt(`${whole}${fraction}`);
    const nextScale = fraction.length;

    if (nextScale > scale) {
      total *= ten ** BigInt(nextScale - scale);
      scale = nextScale;
    }
    total += coefficient * ten ** BigInt(scale - nextScale);
  }

  if (total === zero) return "0";
  if (scale === 0) return total.toString();

  const negative = total < zero;
  const digits = (negative ? -total : total)
    .toString()
    .padStart(scale + 1, "0");
  const whole = digits.slice(0, -scale);
  const fraction = digits.slice(-scale).replace(/0+$/, "");
  const sign = negative ? "-" : "";
  return fraction ? `${sign}${whole}.${fraction}` : `${sign}${whole}`;
}

function sumStockRmFields<Field extends string>(
  fields: readonly Field[],
  values: readonly (Readonly<Record<Field, string>> | undefined)[],
  fromAggregates: boolean,
): Record<Field, string> {
  return Object.fromEntries(
    fields.map((field) => [
      field,
      sumStockRmCells(
        values.map((entry) => entry?.[field] ?? ""),
        fromAggregates,
      ),
    ]),
  ) as Record<Field, string>;
}

type StockRmAggregateSource = {
  readonly summary: Readonly<StockRmSummaryValues>;
  readonly daily: readonly StockRmDailyEntry[];
  readonly year_months: readonly StockRmYearMonthEntry[];
};

type StockRmAggregateValues = Pick<
  StockRmAggregateRow,
  "summary" | "daily" | "year_months"
>;

/** Sum each stored column independently; never derive another source field. */
function aggregateStockRmValues(
  period: StockRmPeriod,
  sources: readonly StockRmAggregateSource[],
  fromAggregates = false,
): StockRmAggregateValues {
  const summary = sumStockRmFields(
    STOCK_RM_SUMMARY_FIELDS,
    sources.map((source) => source.summary),
    fromAggregates,
  );

  if (period.view === "MONTH") {
    const byDate = sources.map(
      (source) =>
        new Map(source.daily.map((entry) => [entry.date, entry.values])),
    );
    const daily = stockRmDaysInMonth(period).flatMap((day) => {
      const date = stockRmDateForDay(period, day);
      if (date === null) return [];
      return [
        {
          date,
          values: sumStockRmFields(
            STOCK_RM_MOVEMENT_FIELDS,
            byDate.map((entries) => entries.get(date)),
            fromAggregates,
          ),
        },
      ];
    });
    return { summary, daily, year_months: [] };
  }

  const byMonth = sources.map(
    (source) =>
      new Map(source.year_months.map((entry) => [entry.month, entry.values])),
  );
  const year_months = STOCK_RM_MONTHS.map((month) => ({
    month,
    values: sumStockRmFields(
      STOCK_RM_MOVEMENT_FIELDS,
      byMonth.map((entries) => entries.get(month)),
      fromAggregates,
    ),
  }));
  return { summary, daily: [], year_months };
}

function createStockRmAggregateRow(
  period: StockRmPeriod,
  kind: StockRmAggregateKind,
  groupKey: string | null,
  rows: readonly StockRmRow[],
): StockRmAggregateRow {
  return {
    kind,
    group_key: groupKey,
    row_count: rows.length,
    ...aggregateStockRmValues(period, rows),
  };
}

/**
 * Calculate display totals from the complete draft for exactly one period.
 * Pass the full sheet, not a search-filtered row list. The source rows are
 * not sorted, mutated, recalculated, or persisted by this helper.
 */
export function stockRmAggregateSheet(sheet: StockRmSheet): StockRmAggregates {
  if (!isStockRmPeriod(sheet.period)) {
    throw new Error("The Stock RM period is invalid.");
  }

  const groups = new Map<string | null, StockRmRow[]>();
  const iqRows: StockRmRow[] = [];
  const aiCoRows: StockRmRow[] = [];

  for (const row of sheet.rows) {
    const code = row.item.code_new;
    const groupKey = stockRmGroupKey(code);
    const group = groups.get(groupKey);
    if (group) group.push(row);
    else groups.set(groupKey, [row]);

    if (isStockRmIqCode(code)) iqRows.push(row);
    if (isStockRmAiCoCode(code)) aiCoRows.push(row);
  }

  // Numeric groups appear in ascending order. Unclassified codes are kept
  // in a separate ST bucket so that no saved material is omitted from GT.
  const groupKeys = [...groups.keys()].sort((left, right) => {
    if (left === right) return 0;
    if (left === null) return 1;
    if (right === null) return -1;
    return Number(left) - Number(right);
  });

  const subtotals = groupKeys.map((groupKey) =>
    createStockRmAggregateRow(
      sheet.period,
      "ST",
      groupKey,
      groups.get(groupKey) ?? [],
    ),
  );

  const grand_total: StockRmAggregateRow = {
    kind: "GT",
    group_key: null,
    row_count: subtotals.reduce((count, row) => count + row.row_count, 0),
    ...aggregateStockRmValues(sheet.period, subtotals, true),
  };

  return {
    subtotals,
    grand_total,
    iq: createStockRmAggregateRow(sheet.period, "IQ", null, iqRows),
    ai_co: createStockRmAggregateRow(sheet.period, "AI-CO", null, aiCoRows),
  };
}
