/**
 * Stock WIP FF 2569 domain for independent Excel snapshots.
 * Source: Stock WIP FF 2569.xlsx (two annual and twelve monthly sheets).
 * Pure types and helpers only; no API, database, or Excel recalculation.
 */

export const STOCK_WIP_MONTHS = [
  1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12,
] as const;

export type StockWipMonth = (typeof STOCK_WIP_MONTHS)[number];

export const STOCK_WIP_ANNUAL_YEARS = [2568, 2569] as const;
export const STOCK_WIP_MONTHLY_YEAR = 2569;

/** Annual snapshots exist for 2568/2569; monthly sheets for 2569 only. */
export type StockWipPeriod =
  | { view: "YEAR"; year_be: (typeof STOCK_WIP_ANNUAL_YEARS)[number] }
  | {
      view: "MONTH";
      year_be: typeof STOCK_WIP_MONTHLY_YEAR;
      month: StockWipMonth;
    };

export const STOCK_WIP_MONTH_SHEETS = [
  {
    month: 1,
    sheet_name: "Data-WIP 1",
    label: "มกราคม",
    excel_label: "มกราคม",
  },
  {
    month: 2,
    sheet_name: "Data-WIP 2",
    label: "กุมภาพันธ์",
    excel_label: "กุมภาพันธ์",
  },
  {
    month: 3,
    sheet_name: "Data-WIP 3",
    label: "มีนาคม",
    excel_label: "มีนาคม",
  },
  {
    month: 4,
    sheet_name: "Data-WIP 4",
    label: "เมษายน",
    excel_label: "เมษายน",
  },
  {
    month: 5,
    sheet_name: "Data-WIP 5",
    label: "พฤษภาคม",
    excel_label: "พฤษภาคม",
  },
  {
    month: 6,
    sheet_name: "Data-WIP 6",
    label: "มิถุนายน",
    excel_label: "มิถุนายน",
  },
  // The source workbook spells July this way in its captions and headers.
  {
    month: 7,
    sheet_name: "Data-WIP 7",
    label: "กรกฎาคม",
    excel_label: "กรกฏาคม",
  },
  {
    month: 8,
    sheet_name: "Data-WIP 8",
    label: "สิงหาคม",
    excel_label: "สิงหาคม",
  },
  {
    month: 9,
    sheet_name: "Data-WIP 9",
    label: "กันยายน",
    excel_label: "กันยายน",
  },
  {
    month: 10,
    sheet_name: "Data-WIP 10",
    label: "ตุลาคม",
    excel_label: "ตุลาคม",
  },
  {
    month: 11,
    sheet_name: "Data-WIP 11",
    label: "พฤศจิกายน",
    excel_label: "พฤศจิกายน",
  },
  {
    month: 12,
    sheet_name: "Data-WIP 12",
    label: "ธันวาคม",
    excel_label: "ธันวาคม",
  },
] as const;

const STOCK_WIP_BASE_MOVEMENT_FIELDS = [
  "received",
  "used_for_production",
  "used_for_packaging",
  "other_issues",
  "transfer_kan_1",
  "transfer_kan_3",
  "transfer_ico",
] as const;

export const STOCK_WIP_MOVEMENT_FIELDS = [
  ...STOCK_WIP_BASE_MOVEMENT_FIELDS,
  "transfer_bio",
] as const;

export type StockWipMovementField = (typeof STOCK_WIP_MOVEMENT_FIELDS)[number];

export const STOCK_WIP_SUMMARY_FIELDS = [
  "opening_balance",
  ...STOCK_WIP_MOVEMENT_FIELDS,
  "closing_balance",
] as const;

export type StockWipSummaryField = (typeof STOCK_WIP_SUMMARY_FIELDS)[number];

/** Physical Excel positions, using one-based row and column indices. */
export const STOCK_WIP_EXCEL_COLUMNS = {
  no: 1,
  code_new: 2,
  code_old: 3,
  name: 4,
  summary_start: 5,
  period_header_row: 4,
  group_header_row: 5,
  field_header_row: 6,
  header_rows: 6,
  first_group_row: 7,
  first_data_row: 8,
  annual_slots: 12,
  daily_slots: 31,
} as const;

/** Exact source labels; whitespace normalization belongs to the parser. */
export const STOCK_WIP_EXCEL_HEADERS = {
  title: "Stock Work In Proces (WIP)",
  no: "No.",
  code: "Code",
  code_new: "New",
  code_old: "Old",
  name: "รายการ",
  opening_balance: "ยอดยกมา",
  closing_balance: "ยอดคงเหลือ",
  received_group: "รับเข้า ( + )",
  issued_group: "จ่าย ( - )",
  transfer_group: "โอน ( - )",
  movement_fields: {
    received: "รับเข้า ( + )",
    used_for_production: "ใช้ผลิต",
    used_for_packaging: "บรรจุสินค้า",
    other_issues: "อิ่นๆ",
    transfer_kan_1: "โอน กาญ 1",
    transfer_kan_3: "โอน กาญ 3",
    transfer_ico: "โอน ICO",
    transfer_bio: "โอน BIO",
  },
} as const;

/** Known non-item rows in the supplied template, not material codes. */
export const STOCK_WIP_EXCEL_ROW_LABELS = {
  groups: ["Lliquid fertilizer  (L)", "Tablet (Pcs.)"],
  totals: ["ST"],
} as const;

export interface StockWipExcelLayout {
  supports_bio_transfer: boolean;
  summary_fields: readonly StockWipSummaryField[];
  movement_fields: readonly StockWipMovementField[];
  closing_column: number;
  movement_start: number;
  movement_width: number;
  slots: number;
  last_movement_column: number;
}

/**
 * Empty string: a source cell exists but has no value.
 * "0": an explicit numeric zero from Excel.
 * null: BIO is not a column in the source monthly sheet (Jan/Feb 2569).
 * Both annual sheets have a BIO column in every month, even if empty.
 */
export type StockWipMovementValues = Record<
  Exclude<StockWipMovementField, "transfer_bio">,
  string
> & { transfer_bio: string | null };

export type StockWipSummaryValues = StockWipMovementValues & {
  opening_balance: string;
  closing_balance: string;
};

export interface StockWipItem {
  no: number;
  code_new: string;
  code_old: string | null;
  name: string;
}

export interface StockWipDailyEntry {
  date: string; // Gregorian ISO date (YYYY-MM-DD).
  values: StockWipMovementValues;
}

/** One of the twelve month groups physically present in an annual sheet. */
export interface StockWipYearMonthEntry {
  month: StockWipMonth;
  values: StockWipMovementValues;
}

export interface StockWipRow {
  item: StockWipItem;
  summary: StockWipSummaryValues;
  daily: StockWipDailyEntry[]; // Monthly sheets only.
  /**
   * Annual sheets only. Optional during the staged API upgrade: old saved
   * rows do not contain this property, and the old API rejects new keys.
   * Do not synthesize missing annual data from independent monthly snapshots.
   */
  year_months?: StockWipYearMonthEntry[];
}

export interface StockWipSheet {
  id: string;
  period: StockWipPeriod;
  source_sheet_name: string;
  supports_bio_transfer: boolean;
  rows: StockWipRow[];
  created_at: string;
  updated_at: string;
}

/** New Excel imports must explicitly supply the annual-detail collection. */
export interface StockWipImportRow extends StockWipRow {
  year_months: StockWipYearMonthEntry[];
}

export interface StockWipImportSheet extends StockWipSheet {
  rows: StockWipImportRow[];
}

/** Input for creating one WIP item in a monthly draft. */
export interface StockWipCreateInput {
  code_new: string;
  code_old: string;
  name: string;
  daily: StockWipDailyEntry[];
}

export interface StockWipFilters {
  period: StockWipPeriod;
  search: string;
}

export const DEFAULT_STOCK_WIP_FILTERS: StockWipFilters = {
  period: { view: "MONTH", year_be: 2569, month: 1 },
  search: "",
};

export type StockWipValidationErrors = Record<string, string>;

export function stockWipPeriodKey(period: StockWipPeriod): string {
  return period.view === "YEAR"
    ? `year-${period.year_be}`
    : `month-${period.year_be}-${String(period.month).padStart(2, "0")}`;
}

export function stockWipSourceSheetName(period: StockWipPeriod): string {
  return period.view === "YEAR"
    ? `Data-WIP ${period.year_be - 2500}`
    : `Data-WIP ${period.month}`;
}

/** Return the 14 independent periods in the supported workbook. */
export function stockWipImportPeriods(): StockWipPeriod[] {
  const annual: StockWipPeriod[] = STOCK_WIP_ANNUAL_YEARS.map((year_be) => ({
    view: "YEAR",
    year_be,
  }));
  const monthly: StockWipPeriod[] = STOCK_WIP_MONTHS.map((month) => ({
    view: "MONTH",
    year_be: STOCK_WIP_MONTHLY_YEAR,
    month,
  }));

  return [...annual, ...monthly];
}

/** Resolve a known sheet name; verify its full year/caption in the parser. */
export function resolveStockWipImportPeriod(
  sheetName: string,
): StockWipPeriod | null {
  return (
    stockWipImportPeriods().find(
      (period) => stockWipSourceSheetName(period) === sheetName.trim(),
    ) ?? null
  );
}

export function stockWipSupportsBioTransfer(period: StockWipPeriod): boolean {
  // Both annual layouts have BIO, but monthly Jan/Feb 2569 do not.
  return period.view === "YEAR" || period.month >= 3;
}

/** Select the physical layout without shifting a missing BIO column. */
export function stockWipExcelLayout(
  period: StockWipPeriod,
): StockWipExcelLayout {
  const supportsBio = stockWipSupportsBioTransfer(period);
  const movementFields = supportsBio
    ? STOCK_WIP_MOVEMENT_FIELDS
    : STOCK_WIP_BASE_MOVEMENT_FIELDS;
  const summaryFields: readonly StockWipSummaryField[] = [
    "opening_balance",
    ...movementFields,
    "closing_balance",
  ];
  const closingColumn =
    STOCK_WIP_EXCEL_COLUMNS.summary_start + summaryFields.length - 1;
  // One blank separator between summary and movement columns.
  const movementStart = closingColumn + 2;
  const slots =
    period.view === "YEAR"
      ? STOCK_WIP_EXCEL_COLUMNS.annual_slots
      : STOCK_WIP_EXCEL_COLUMNS.daily_slots;

  return {
    supports_bio_transfer: supportsBio,
    summary_fields: summaryFields,
    movement_fields: movementFields,
    closing_column: closingColumn,
    movement_start: movementStart,
    movement_width: movementFields.length,
    slots,
    last_movement_column: movementStart + slots * movementFields.length - 1,
  };
}

/** One-based summary column; null means the field does not exist in Excel. */
export function stockWipExcelSummaryColumn(
  period: StockWipPeriod,
  field: StockWipSummaryField,
): number | null {
  const index = stockWipExcelLayout(period).summary_fields.indexOf(field);
  return index < 0 ? null : STOCK_WIP_EXCEL_COLUMNS.summary_start + index;
}

/**
 * A slot means a month (1-12) for YEAR or an Excel day (1-31) for MONTH.
 * Calendar validity is checked separately by stockWipDateForDay.
 */
export function stockWipExcelMovementColumn(
  period: StockWipPeriod,
  slot: number,
  field: StockWipMovementField,
): number | null {
  const layout = stockWipExcelLayout(period);
  if (!Number.isInteger(slot) || slot < 1 || slot > layout.slots) {
    throw new RangeError("The Stock WIP Excel movement slot is invalid.");
  }
  const index = layout.movement_fields.indexOf(field);
  return index < 0
    ? null
    : layout.movement_start + (slot - 1) * layout.movement_width + index;
}

export function blankStockWipMovement(
  supportsBioTransfer: boolean,
): StockWipMovementValues {
  return {
    received: "",
    used_for_production: "",
    used_for_packaging: "",
    other_issues: "",
    transfer_kan_1: "",
    transfer_kan_3: "",
    transfer_ico: "",
    transfer_bio: supportsBioTransfer ? "" : null,
  };
}

export function blankStockWipSummary(
  supportsBioTransfer: boolean,
): StockWipSummaryValues {
  return {
    opening_balance: "",
    ...blankStockWipMovement(supportsBioTransfer),
    closing_balance: "",
  };
}

export function blankStockWipCreateInput(): StockWipCreateInput {
  return {
    code_new: "",
    code_old: "",
    name: "",
    daily: [],
  };
}

/** Keep the original API-compatible shape until the API upgrade. */
export function blankStockWipSheet(
  period: StockWipPeriod,
  items: readonly StockWipItem[] = [],
): StockWipSheet {
  const supportsBio = stockWipSupportsBioTransfer(period);

  return {
    id: stockWipPeriodKey(period),
    period: { ...period },
    source_sheet_name: stockWipSourceSheetName(period),
    supports_bio_transfer: supportsBio,
    rows: items.map((item) => ({
      item: { ...item },
      summary: blankStockWipSummary(supportsBio),
      daily: [],
    })),
    created_at: "",
    updated_at: "",
  };
}

/** New parser output always includes year_months, even for monthly sheets. */
export function blankStockWipImportSheet(
  period: StockWipPeriod,
  items: readonly StockWipItem[] = [],
): StockWipImportSheet {
  const sheet = blankStockWipSheet(period, items);
  return {
    ...sheet,
    rows: sheet.rows.map((row) => ({ ...row, year_months: [] })),
  };
}

/** Date must belong to the selected monthly sheet, including leap-year rules. */
export function isStockWipDateInMonth(
  date: string,
  period: StockWipPeriod,
): boolean {
  if (period.view !== "MONTH" || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    return false;
  }

  const [year, month, day] = date.split("-").map(Number);
  const dateObject = new Date(Date.UTC(year, month - 1, day));

  return (
    year === period.year_be - 543 &&
    month === period.month &&
    day >= 1 &&
    dateObject.getUTCFullYear() === year &&
    dateObject.getUTCMonth() + 1 === month &&
    dateObject.getUTCDate() === day
  );
}

/** Return Gregorian YYYY-MM-DD only for a real day of a monthly snapshot. */
export function stockWipDateForDay(
  period: StockWipPeriod,
  day: number,
): string | null {
  if (
    period.view !== "MONTH" ||
    !Number.isInteger(day) ||
    day < 1 ||
    day > STOCK_WIP_EXCEL_COLUMNS.daily_slots
  ) {
    return null;
  }

  const year = period.year_be - 543;
  const month = String(period.month).padStart(2, "0");
  const date = `${year}-${month}-${String(day).padStart(2, "0")}`;
  return isStockWipDateInMonth(date, period) ? date : null;
}

/** Preserve the existing nonnegative numeric syntax; blanks are not zero. */
export function isValidStockWipQuantity(value: string): boolean {
  const text = value.trim();
  return text === "" || /^(?:0|[1-9]\d*)(?:\.\d+)?$/.test(text);
}

function assertStockWipEditableField(
  sheet: StockWipSheet,
  field: StockWipMovementField | StockWipSummaryField,
): void {
  if (field === "transfer_bio" && !sheet.supports_bio_transfer) {
    throw new Error("BIO transfer is unavailable in this source sheet.");
  }
}

function patchStockWipRow(
  sheet: StockWipSheet,
  codeNew: string,
  update: (row: StockWipRow) => StockWipRow,
): StockWipSheet {
  if (!sheet.rows.some((row) => row.item.code_new === codeNew)) {
    throw new Error(`Unknown Stock WIP item: ${codeNew}`);
  }

  return {
    ...sheet,
    rows: sheet.rows.map((row) =>
      row.item.code_new === codeNew ? update(row) : row,
    ),
  };
}

/** Pure updater: the caller decides when to persist the draft. */
export function updateStockWipSummary(
  sheet: StockWipSheet,
  codeNew: string,
  field: StockWipSummaryField,
  value: string,
): StockWipSheet {
  assertStockWipEditableField(sheet, field);

  return patchStockWipRow(sheet, codeNew, (row) => ({
    ...row,
    summary: { ...row.summary, [field]: value },
  }));
}

export function updateStockWipDaily(
  sheet: StockWipSheet,
  codeNew: string,
  date: string,
  field: StockWipMovementField,
  value: string,
): StockWipSheet {
  if (!isStockWipDateInMonth(date, sheet.period)) {
    throw new Error("The daily date is outside the selected month.");
  }

  assertStockWipEditableField(sheet, field);

  return patchStockWipRow(sheet, codeNew, (row) => {
    const existing = row.daily.find((entry) => entry.date === date);
    const nextEntry: StockWipDailyEntry = {
      date,
      values: {
        ...(existing?.values ??
          blankStockWipMovement(sheet.supports_bio_transfer)),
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

/** Update one month group within an annual snapshot, never a monthly sheet. */
export function updateStockWipYearMonth(
  sheet: StockWipSheet,
  codeNew: string,
  month: StockWipMonth,
  field: StockWipMovementField,
  value: string,
): StockWipSheet {
  if (sheet.period.view !== "YEAR") {
    throw new Error("Monthly sheets cannot contain annual month entries.");
  }
  if (!STOCK_WIP_MONTHS.includes(month)) {
    throw new Error("The annual WIP month is invalid.");
  }
  assertStockWipEditableField(sheet, field);

  return patchStockWipRow(sheet, codeNew, (row) => {
    const entries = row.year_months ?? [];
    const existing = entries.find((entry) => entry.month === month);
    const nextEntry: StockWipYearMonthEntry = {
      month,
      values: {
        ...(existing?.values ?? blankStockWipMovement(true)),
        [field]: value,
      },
    };

    return {
      ...row,
      year_months: existing
        ? entries.map((entry) => (entry.month === month ? nextEntry : entry))
        : [...entries, nextEntry].sort(
            (left, right) => left.month - right.month,
          ),
    };
  });
}

function validateStockWipQuantityField(
  errors: StockWipValidationErrors,
  key: string,
  field: StockWipSummaryField | StockWipMovementField,
  value: unknown,
  expectedBio: boolean,
): void {
  if (field === "transfer_bio" && !expectedBio) {
    if (value !== null) {
      errors[key] = "BIO transfer availability is incorrect.";
    }
    return;
  }
  if (field === "transfer_bio" && value === null) {
    errors[key] = "BIO transfer availability is incorrect.";
    return;
  }
  if (typeof value !== "string" || !isValidStockWipQuantity(value)) {
    errors[key] = "Enter a nonnegative number or leave the cell empty.";
  }
}

/**
 * Validate independent snapshots without deriving balances, filling blanks
 * with zeros, or reconciling daily, monthly, or annual totals.
 */
export function validateStockWipSheet(
  sheet: StockWipSheet,
): StockWipValidationErrors {
  const errors: StockWipValidationErrors = {};
  const expectedBio = stockWipSupportsBioTransfer(sheet.period);

  if (sheet.id !== stockWipPeriodKey(sheet.period)) {
    errors.id = "The document id does not match its period.";
  }

  if (sheet.source_sheet_name !== stockWipSourceSheetName(sheet.period)) {
    errors.source_sheet_name =
      "The Excel source sheet does not match its period.";
  }

  if (sheet.supports_bio_transfer !== expectedBio) {
    errors.supports_bio_transfer =
      "BIO transfer availability does not match this period.";
  }

  const itemCodes = new Set<string>();

  for (const row of sheet.rows) {
    const code = row.item.code_new;
    if (!code.trim() || itemCodes.has(code)) {
      errors[`item.${code || "blank"}`] = "Item code is missing or duplicated.";
    }
    itemCodes.add(code);

    for (const field of STOCK_WIP_SUMMARY_FIELDS) {
      validateStockWipQuantityField(
        errors,
        `${code}.summary.${field}`,
        field,
        row.summary[field],
        expectedBio,
      );
    }

    if (sheet.period.view === "YEAR" && row.daily.length > 0) {
      errors[`${code}.daily`] = "Yearly sheets cannot contain daily entries.";
    }

    const dates = new Set<string>();
    for (const entry of row.daily) {
      if (!isStockWipDateInMonth(entry.date, sheet.period)) {
        errors[`${code}.daily.${entry.date}`] = "Date is outside this month.";
      }
      if (dates.has(entry.date)) {
        errors[`${code}.daily.duplicate.${entry.date}`] =
          "Daily date is duplicated.";
      }
      dates.add(entry.date);

      for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
        validateStockWipQuantityField(
          errors,
          `${code}.daily.${entry.date}.${field}`,
          field,
          entry.values[field],
          expectedBio,
        );
      }
    }

    // Legacy API rows may omit the property until route.ts is upgraded.
    const yearMonths = row.year_months;
    if (yearMonths === undefined) continue;
    if (!Array.isArray(yearMonths)) {
      errors[`${code}.year_months`] = "Annual month entries must be an array.";
      continue;
    }
    if (sheet.period.view === "MONTH" && yearMonths.length > 0) {
      errors[`${code}.year_months`] =
        "Monthly sheets cannot contain annual month entries.";
    }

    const months = new Set<number>();
    for (const entry of yearMonths) {
      if (
        typeof entry !== "object" ||
        entry === null ||
        typeof entry.values !== "object" ||
        entry.values === null ||
        Array.isArray(entry.values)
      ) {
        errors[`${code}.year_months`] = "The annual month entry is invalid.";
        continue;
      }
      if (!STOCK_WIP_MONTHS.includes(entry.month)) {
        errors[`${code}.year_months.${entry.month}`] =
          "The annual WIP month is invalid.";
      }
      if (months.has(entry.month)) {
        errors[`${code}.year_months.duplicate.${entry.month}`] =
          "The annual WIP month is duplicated.";
      }
      months.add(entry.month);

      // Even Jan/Feb have a physical BIO column in the annual source.
      for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
        validateStockWipQuantityField(
          errors,
          `${code}.year_months.${entry.month}.${field}`,
          field,
          entry.values[field],
          true,
        );
      }
    }
  }

  return errors;
}

/** Additional strict checks for newly parsed workbook snapshots. */
export function validateStockWipImportSheet(
  sheet: StockWipSheet,
): StockWipValidationErrors {
  const errors = validateStockWipSheet(sheet);
  const period = resolveStockWipImportPeriod(sheet.source_sheet_name);
  if (
    !period ||
    stockWipPeriodKey(period) !== stockWipPeriodKey(sheet.period)
  ) {
    errors.period = "The WIP import period is unsupported.";
  }

  const codes = new Set<string>();
  for (const row of sheet.rows) {
    const code = row.item.code_new.trim();
    if (!code || codes.has(code)) {
      errors[`item.${code || "blank"}`] = "Item code is missing or duplicated.";
    }
    codes.add(code);

    if (!Number.isSafeInteger(row.item.no) || row.item.no < 1) {
      errors[`${code}.item.no`] = "The item number must be a positive integer.";
    }
    if (typeof row.item.name !== "string" || !row.item.name.trim()) {
      errors[`${code}.item.name`] = "The WIP item name is required.";
    }
    if (row.item.code_old !== null && typeof row.item.code_old !== "string") {
      errors[`${code}.item.code_old`] =
        "The old item code must be text or null.";
    }
    if (!Array.isArray(row.year_months)) {
      errors[`${code}.year_months`] = "Imported rows must contain year_months.";
    }
  }

  return errors;
}

/** Add one WIP item to the selected monthly draft without changing other rows. */
export function addStockWipRow(
  sheet: StockWipSheet,
  input: StockWipCreateInput,
): StockWipSheet {
  if (sheet.period.view !== "MONTH") {
    throw new Error("Stock WIP FF creation requires a monthly sheet.");
  }

  const codeNew = input.code_new.trim();
  const name = input.name.trim();
  if (!codeNew) {
    throw new Error("The WIP item code is required.");
  }
  if (!name) {
    throw new Error("The WIP item name is required.");
  }
  if (sheet.rows.some((row) => row.item.code_new.trim() === codeNew)) {
    throw new Error("The WIP item code already exists in the selected month.");
  }

  const nextNo =
    sheet.rows.reduce((highest, row) => Math.max(highest, row.item.no), 0) + 1;
  if (!Number.isSafeInteger(nextNo) || nextNo < 1) {
    throw new Error("Cannot assign a valid WIP item number.");
  }

  // Preserve the legacy POST contract until the route can accept year_months.
  const row: StockWipRow = {
    item: {
      no: nextNo,
      code_new: codeNew,
      code_old: input.code_old.trim() || null,
      name,
    },
    summary: blankStockWipSummary(sheet.supports_bio_transfer),
    daily: input.daily
      .map((entry) => ({
        date: entry.date,
        values: { ...entry.values },
      }))
      .sort((left, right) => left.date.localeCompare(right.date)),
  };

  // Check every new daily cell, including the unavailable BIO column.
  for (const entry of row.daily) {
    for (const field of STOCK_WIP_MOVEMENT_FIELDS) {
      const value = entry.values[field];
      if (field === "transfer_bio" && !sheet.supports_bio_transfer) {
        if (value !== null) {
          throw new Error("BIO transfer is unavailable in this source sheet.");
        }
      } else if (typeof value !== "string" || !isValidStockWipQuantity(value)) {
        throw new Error("Enter a nonnegative number or leave the cell empty.");
      }
    }
  }

  // Validate the new row without blocking creation on other draft edits.
  const errors = validateStockWipSheet({ ...sheet, rows: [row] });
  const firstError = Object.values(errors)[0];
  if (firstError) {
    throw new Error(firstError);
  }

  return { ...sheet, rows: [...sheet.rows, row] };
}

/** Immutable in-memory save/upsert; this helper does not write to a DB. */
export function saveStockWipSheet(
  sheets: readonly StockWipSheet[],
  draft: StockWipSheet,
  nowIso: string,
): StockWipSheet[] {
  const errors = validateStockWipSheet(draft);
  if (Object.keys(errors).length > 0) {
    throw new Error(
      "The Stock WIP mock has invalid fields and cannot be saved.",
    );
  }
  if (!Number.isFinite(Date.parse(nowIso))) {
    throw new Error("The save timestamp is invalid.");
  }

  const previous = sheets.find((sheet) => sheet.id === draft.id);
  const saved: StockWipSheet = {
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
      ...(row.year_months === undefined
        ? {}
        : {
            year_months: row.year_months.map((entry) => ({
              month: entry.month,
              values: { ...entry.values },
            })),
          }),
    })),
    created_at: previous?.created_at || draft.created_at || nowIso,
    updated_at: nowIso,
  };

  return previous
    ? sheets.map((sheet) => (sheet.id === saved.id ? saved : sheet))
    : [...sheets, saved];
}
