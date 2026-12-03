import "server-only";

import { Workbook, type Cell, type Row, type Worksheet } from "exceljs";

import {
  CUSTOMER_MATERIALS_DAILY_FIELDS,
  CUSTOMER_MATERIALS_EXCEL_COLUMNS,
  CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
  CUSTOMER_MATERIALS_REPORT_MONTHS,
  CUSTOMER_MATERIALS_SHEET_NAMES,
  CUSTOMER_MATERIALS_SUMMARY_FIELDS,
  blankCustomerMaterialsDaily,
  blankCustomerMaterialsSummary,
  customerMaterialsReportDaysInPeriod,
  customerMaterialsReportPeriodsForYear,
  isCustomerMaterialsReportYear,
  resolveCustomerMaterialsReportPeriod,
  customerMaterialsExcelDailyColumn,
  isCustomerMaterialsRow,
  resolveCustomerMaterialsSoSheetName,
  type CustomerMaterialsCanonicalSoSheetName,
  type CustomerMaterialsReportPeriodRef,
  type CustomerMaterialsReportSheetName,
  type CustomerMaterialsResolvedReportPeriod,
  type CustomerMaterialsRow,
  type CustomerMaterialsSheet,
  type CustomerMaterialsSheetName,
} from "@/src/features/stock_customer_materials/stock_customer_materials_domain";

const firstDataRow = 6;
const maxSheetRows = 10_000;
const maxImportBytes = 4 * 1024 * 1024;
const columns = CUSTOMER_MATERIALS_EXCEL_COLUMNS;

// All 180 group subtotal rows in the 11-sheet source use accent6 (theme 9)
// with one of these two tints across A:O. Allow Excel's rounding of tints.
const groupSeparatorTheme = 9;
const groupSeparatorTints = [0.4, 0.6] as const;
const groupSeparatorTintTolerance = 0.0001;

const materialHeaders = [
  ["A4", "ฝ่ายขาย"],
  ["A5", "ลูกค้า"],
  ["B4", "ประเภท"],
  ["B5", "วัสดุ"],
  ["C4", "รหัสสินค้า"],
  ["D4", "No."],
  ["E4", "รายละเอียด"],
  ["F4", "หน่วย"],
  ["F5", "นับ"],
  ["G4", "ยอด"],
  ["G5", "ยกมา"],
  ["H4", "รับเข้า"],
  ["I4", "จ่าย"],
  ["I5", "ผลิต"],
  ["J5", "ชำรุด"],
  ["K5", "อื่น ๆ"],
  ["L4", "คงเหลือ"],
  ["M4", "ตรวจนับ"],
  ["N4", "ผลต่าง"],
  ["O4", "หมายเหตุ"],
] as const;

const thaiMonths = [
  "มกราคม",
  "กุมภาพันธ์",
  "มีนาคม",
  "เมษายน",
  "พฤษภาคม",
  "มิถุนายน",
  "กรกฎาคม",
  "สิงหาคม",
  "กันยายน",
  "ตุลาคม",
  "พฤศจิกายน",
  "ธันวาคม",
] as const;

export type CustomerMaterialsExcelIssue = {
  severity: "error" | "warning";
  code: string;
  message: string;
  source_row?: number;
  sheet_name?: string;
  cell?: string;
};

export type CustomerMaterialsExcelImport = {
  sheet: CustomerMaterialsSheet;
  issues: CustomerMaterialsExcelIssue[];
};

export class CustomerMaterialsExcelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly cell?: string,
    public readonly sheet_name?: string,
  ) {
    super(message);
    this.name = "CustomerMaterialsExcelError";
  }
}

function invalidCell(cell: Cell, code: string, message: string): never {
  throw new CustomerMaterialsExcelError(
    code,
    `${cell.worksheet.name}!${cell.address}: ${message}`,
    cell.address,
    cell.worksheet.name,
  );
}

function scalar(value: unknown, cell: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" && !value.includes("\0")) return value;
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  return invalidCell(cell, "INVALID_CELL", "ชนิดหรือค่าของเซลล์ไม่ถูกต้อง");
}

/** Read literal cells and saved formula results, never evaluate formulas. */
function cellText(cell: Cell): string {
  // A merged follower is not a separate source value. Never fill down A or B.
  if (cell.isMerged && cell.master.address !== cell.address) return "";
  const value = cell.value;
  if (value !== null && typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      const result = cell.result;
      if (result === null || result === undefined) {
        return invalidCell(
          cell,
          "FORMULA_VALUE_MISSING",
          "สูตรไม่มีผลลัพธ์ที่บันทึกไว้ กรุณาบันทึกไฟล์จาก Excel ก่อนนำเข้า",
        );
      }
      return scalar(result, cell);
    }
    if ("richText" in value) {
      return scalar(value.richText.map((part) => part.text).join(""), cell);
    }
  }
  return scalar(value, cell);
}

function nullableText(cell: Cell): string | null {
  const value = cellText(cell);
  return value.trim() === "" ? null : value;
}

/** ExcelJS 4.4.0 retains theme tint at runtime; Color's type omits tint. */
function hasGroupSeparatorColor(cell: Cell): boolean {
  const fill = cell.fill;
  if (!fill || fill.type !== "pattern" || fill.pattern !== "solid") {
    return false;
  }

  const color = fill.fgColor;
  if (!color || color.theme !== groupSeparatorTheme || !("tint" in color)) {
    return false;
  }

  const tint = color.tint;
  return (
    typeof tint === "number" &&
    groupSeparatorTints.some(
      (candidate) => Math.abs(tint - candidate) <= groupSeparatorTintTolerance,
    )
  );
}

/** Never infer a boundary from a blank cell or a single green cell. */
function hasGroupSeparatorFill(row: Row): boolean {
  for (
    let column = columns.sales_customer;
    column <= columns.remark;
    column += 1
  ) {
    if (!hasGroupSeparatorColor(row.getCell(column))) return false;
  }
  return true;
}

function normalizedHeader(value: string): string {
  return value.replace(/\s+/g, "");
}

function requireHeader(cell: Cell, expected: string): void {
  if (normalizedHeader(cellText(cell)) !== normalizedHeader(expected)) {
    invalidCell(cell, "INVALID_HEADER", `หัวคอลัมน์ต้องเป็น ${expected}`);
  }
}

function validateHeaders(sheet: Worksheet): void {
  requireHeader(sheet.getCell("B1"), "สรุปวัสดุคงเหลือ(ลูกค้าจ่ายเงิน)");
  for (const [address, expected] of materialHeaders) {
    requireHeader(sheet.getCell(address), expected);
  }

  for (let day = 1; day <= columns.last_day; day += 1) {
    const start = customerMaterialsExcelDailyColumn(day, "received_in");
    requireHeader(sheet.getCell(3, start), String(day));
    requireHeader(sheet.getCell(4, start), "รับเข้า");
    requireHeader(sheet.getCell(4, start + 1), "จ่าย");
    requireHeader(sheet.getCell(5, start + 1), "ผลิต");
    requireHeader(sheet.getCell(5, start + 2), "ชำรุด");
    requireHeader(sheet.getCell(5, start + 3), "อื่น ๆ");
  }
}

/** Skip only genuinely blank worksheets or header-only report templates.
 * Formatting and merged followers are not source data. A formula, numeric
 * zero, or any other nonblank cell below the headers must not be discarded.
 */
function isEmptyWorkbookSheet(sheet: Worksheet): boolean {
  if (sheet.rowCount > maxSheetRows) {
    throw new CustomerMaterialsExcelError(
      "INVALID_FILE",
      "จำนวนแถวเกินขอบเขตที่ระบบรองรับ",
      undefined,
      sheet.name,
    );
  }

  let hasContent = false;
  let hasBodyContent = false;
  sheet.eachRow((row, rowNumber) => {
    if (hasBodyContent) return;
    row.eachCell((cell) => {
      if (hasBodyContent) return;
      if (cell.isMerged && cell.master.address !== cell.address) return;
      const value = cell.value;
      if (
        value === null ||
        value === undefined ||
        (typeof value === "string" && value.trim() === "")
      ) {
        return;
      }
      hasContent = true;
      if (rowNumber >= firstDataRow) hasBodyContent = true;
    });
  });

  if (hasBodyContent) return false;
  if (!hasContent) return true;

  // A populated header-only sheet must still be a recognizable template.
  // Do not infer its report year from B2; it has no records to replace.
  validateHeaders(sheet);
  return true;
}

function emptySheetWarning(sheetName: string): CustomerMaterialsExcelIssue {
  return {
    severity: "warning",
    code: "EMPTY_SHEET_SKIPPED",
    message: `ข้ามชีต ${sheetName} เนื่องจากไม่มีรายการวัสดุ โดยไม่แทนที่ข้อมูลเดิมในฐานข้อมูล`,
    sheet_name: sheetName,
  };
}

type ReportCaption = {
  caption: string;
  day: number;
  month: number;
  year: number;
  era: string | undefined;
};

function readCaptionParts(sheet: Worksheet): ReportCaption {
  const cell = sheet.getCell("B2");
  const caption = cellText(cell);
  const match =
    /^ณ\s*วันที่\s*(\d{1,2})\s+([^\s]+)\s+(?:(ค\.ศ\.|พ\.ศ\.)\s*)?(\d{4})$/.exec(
      caption.trim(),
    );
  if (!match) {
    return invalidCell(cell, "INVALID_PERIOD", "ไม่พบวัน เดือน ปีของรายงาน");
  }

  const [, dayText, monthText, era, yearText] = match;
  return {
    caption,
    day: Number(dayText),
    month: thaiMonths.findIndex((name) => name === monthText) + 1,
    year: Number(yearText),
    era,
  };
}

/** Validate the source caption against the resolved year and month. */
function readPeriodCaption(
  sheet: Worksheet,
  period: CustomerMaterialsResolvedReportPeriod,
  issues: CustomerMaterialsExcelIssue[],
): string {
  const cell = sheet.getCell("B2");
  const { caption, day, month, year, era } = readCaptionParts(sheet);
  const yearAd = period.source_year_be - 543;
  const yearMatches =
    era === "ค.ศ."
      ? year === yearAd
      : era === "พ.ศ."
        ? year === period.source_year_be
        : year === yearAd || year === period.source_year_be;

  if (
    !yearMatches ||
    month === 0 ||
    (period.month !== null && period.month !== month)
  ) {
    return invalidCell(
      cell,
      "PERIOD_MISMATCH",
      "งวดรายงานใน Excel ไม่ตรงกับงวดที่เลือก",
    );
  }

  const daysInMonth = new Date(Date.UTC(yearAd, month, 0)).getUTCDate();
  if (day < 1 || day > daysInMonth) {
    // Preserve the original invalid caption, as required by the existing domain.
    issues.push({
      severity: "warning",
      code: "INVALID_PERIOD_CAPTION_DAY",
      message:
        "วันที่ในหัวรายงานไม่ถูกต้องตามปฏิทิน ระบบจะรักษาข้อความต้นฉบับไว้",
      sheet_name: sheet.name,
      source_row: 2,
      cell: cell.address,
    });
  }
  return caption;
}

// A separate year-aware row contract avoids changing the legacy API's shape.
type ParsedMaterialRow<SheetName extends CustomerMaterialsReportSheetName> =
  Omit<CustomerMaterialsRow, "sheet_name"> & { sheet_name: SheetName };

type ParsedMaterialSheet<SheetName extends CustomerMaterialsReportSheetName> =
  Omit<CustomerMaterialsSheet, "name" | "rows"> & {
    name: SheetName;
    rows: ParsedMaterialRow<SheetName>[];
  };

export type CustomerMaterialsReportExcelRow = Omit<
  CustomerMaterialsRow,
  "sheet_name"
> &
  CustomerMaterialsReportPeriodRef;

export type CustomerMaterialsReportExcelSheet = Omit<
  CustomerMaterialsSheet,
  "name" | "rows"
> & {
  report_year_be: number;
  name: CustomerMaterialsReportSheetName;
  rows: CustomerMaterialsReportExcelRow[];
};

function parseMaterialRow<SheetName extends CustomerMaterialsReportSheetName>(
  sheet: Worksheet,
  sheetName: SheetName,
  sourceRow: number,
  description: string,
  unit: string,
  salesCustomer: string | null,
  calendarDays: ReadonlySet<number>,
  issues: CustomerMaterialsExcelIssue[],
): ParsedMaterialRow<SheetName> {
  const row = sheet.getRow(sourceRow);
  const summary = blankCustomerMaterialsSummary();
  for (const [index, field] of CUSTOMER_MATERIALS_SUMMARY_FIELDS.entries()) {
    summary[field] = cellText(row.getCell(columns.summary_first + index));
  }

  const daily: CustomerMaterialsRow["daily"] = [];
  for (let day = 1; day <= columns.last_day; day += 1) {
    const values = blankCustomerMaterialsDaily();
    for (const field of CUSTOMER_MATERIALS_DAILY_FIELDS) {
      values[field] = cellText(
        row.getCell(customerMaterialsExcelDailyColumn(day, field)),
      );
    }
    if (
      !CUSTOMER_MATERIALS_DAILY_FIELDS.some((field) => values[field] !== "")
    ) {
      continue;
    }
    if (!calendarDays.has(day)) {
      issues.push({
        severity: "warning",
        code: "DAILY_SOURCE_SLOT_OUTSIDE_MONTH",
        message: `พบข้อมูลในช่องวันที่ ${day} นอกวันจริงของงวด ระบบจะรักษาช่องต้นฉบับไว้`,
        sheet_name: sheetName,
        source_row: sourceRow,
        cell: row.getCell(customerMaterialsExcelDailyColumn(day, "received_in"))
          .address,
      });
    }
    daily.push({ day, values });
  }

  const material: ParsedMaterialRow<SheetName> = {
    sheet_name: sheetName,
    item: {
      added_date: null,
      so_sheet: null,
      source_row: sourceRow,
      sales_customer: salesCustomer,
      material_type: nullableText(row.getCell(columns.material_type)),
      code: nullableText(row.getCell(columns.code)),
      no: nullableText(row.getCell(columns.no)),
      description,
      unit,
    },
    summary,
    remark: cellText(row.getCell(columns.remark)),
    daily,
  };

  // The original validator checks a legacy sheet-name enum as well as cell
  // shapes. The actual period is validated by the report-period resolver.
  // Validate only the common row structure using a known legacy name; never
  // persist or return this projection as the actual worksheet identity.
  if (!isCustomerMaterialsRow({ ...material, sheet_name: "JAN" })) {
    invalidCell(
      row.getCell(columns.description),
      "INVALID_ROW",
      "โครงสร้างข้อมูลวัสดุไม่ถูกต้อง",
    );
  }
  return material;
}

function parseMaterialSheet<SheetName extends CustomerMaterialsReportSheetName>(
  sheet: Worksheet,
  sheetName: SheetName,
  period: CustomerMaterialsResolvedReportPeriod,
): {
  sheet: ParsedMaterialSheet<SheetName>;
  issues: CustomerMaterialsExcelIssue[];
} {
  if (sheet.name !== sheetName || period.sheet_name !== sheetName) {
    throw new CustomerMaterialsExcelError(
      "PERIOD_MISMATCH",
      "ชื่อชีตไม่ตรงกับงวดรายงาน",
      undefined,
      sheet.name,
    );
  }
  if (sheet.rowCount > maxSheetRows) {
    throw new CustomerMaterialsExcelError(
      "INVALID_FILE",
      "จำนวนแถวเกินขอบเขตที่ระบบรองรับ",
      undefined,
      sheetName,
    );
  }

  validateHeaders(sheet);
  const issues: CustomerMaterialsExcelIssue[] = [];
  const reportCaption = cellText(sheet.getCell("B1"));
  const periodCaption = readPeriodCaption(sheet, period, issues);
  const calendarDays = new Set(customerMaterialsReportDaysInPeriod(period));
  const rows: ParsedMaterialRow<SheetName>[] = [];
  let footerFound = false;
  const rowCount = sheet.rowCount;

  // A block is bounded by verified green subtotals, ST or the worksheet end.
  // Buffer its rows until every nonblank A value has been checked. A later
  // conflicting or unknown label must not silently inherit or replace a group.
  let blockRows: ParsedMaterialRow<SheetName>[] = [];
  let blockGroup: CustomerMaterialsCanonicalSoSheetName | null = null;
  let blockAmbiguous = false;

  function finishGroupBlock(): void {
    const group = blockAmbiguous ? null : blockGroup;
    for (const material of blockRows) {
      rows.push({
        ...material,
        item: { ...material.item, so_sheet: group },
      });
    }
    blockRows = [];
    blockGroup = null;
    blockAmbiguous = false;
  }

  function warnGroup(
    cell: Cell,
    sourceRow: number,
    code: string,
    message: string,
  ): void {
    issues.push({
      severity: "warning",
      code,
      message: `${message} (${sheetName}!${cell.address})`,
      sheet_name: sheetName,
      source_row: sourceRow,
      cell: cell.address,
    });
    blockAmbiguous = true;
  }

  for (let sourceRow = firstDataRow; sourceRow <= rowCount; sourceRow += 1) {
    const row = sheet.getRow(sourceRow);
    const descriptionCell = row.getCell(columns.description);
    const unitCell = row.getCell(columns.unit);
    const description = cellText(descriptionCell);
    const unit = cellText(unitCell);
    const hasDescription = description.trim() !== "";
    const hasUnit = unit.trim() !== "";

    // The ST total and the following signature fields are not material rows.
    if (
      description.trim() === "ST" &&
      !hasUnit &&
      nullableText(row.getCell(columns.code)) === null &&
      nullableText(row.getCell(columns.no)) === null
    ) {
      finishGroupBlock();
      footerFound = true;
      continue;
    }
    if (footerFound) {
      if (hasDescription || hasUnit) {
        invalidCell(
          descriptionCell,
          "INVALID_ROW",
          "พบรายการวัสดุหลังแถวสรุปยอด ST",
        );
      }
      continue;
    }

    const salesCell = row.getCell(columns.sales_customer);
    const salesCustomer = nullableText(salesCell);

    if (hasGroupSeparatorFill(row)) {
      // In the source, every group subtotal has blank A:F. Do not discard
      // a real material or reset its group just because its row is colored.
      if (
        salesCustomer === null &&
        nullableText(row.getCell(columns.material_type)) === null &&
        nullableText(row.getCell(columns.code)) === null &&
        nullableText(row.getCell(columns.no)) === null &&
        !hasDescription &&
        !hasUnit
      ) {
        finishGroupBlock();
        continue;
      }
      warnGroup(
        salesCell,
        sourceRow,
        "AMBIGUOUS_SO_SEPARATOR",
        "พบรูปแบบสีแถวแบ่งหมวดแต่มีข้อมูลใน A:F กรุณาตรวจสอบ ไม่ใช้แถวนี้ตัดหมวดโดยอัตโนมัติ",
      );
    }

    if (salesCustomer !== null) {
      const resolvedGroup = resolveCustomerMaterialsSoSheetName(salesCustomer);
      if (resolvedGroup === null) {
        warnGroup(
          salesCell,
          sourceRow,
          "UNKNOWN_SO_GROUP",
          `ไม่รู้จักฝ่ายขายลูกค้า: ${salesCustomer} กรุณาตรวจสอบชื่อก่อนจัดหมวด`,
        );
      } else if (blockGroup === null) {
        blockGroup = resolvedGroup;
      } else if (blockGroup !== resolvedGroup) {
        warnGroup(
          salesCell,
          sourceRow,
          "AMBIGUOUS_SO_GROUP",
          `พบกลุ่ม ${blockGroup} และ ${resolvedGroup} ในช่วงเดียวกันโดยไม่มีแถวแบ่งหมวด กรุณาตรวจสอบ`,
        );
      }
      // A second label resolving to the same group is an approved alias,
      // not a new boundary. Keep the original A text on its own row.
    }

    // Same selection rule as the existing 11-sheet source snapshot: E and F.
    // Do not require a number in D or a product code in C.
    if (!hasDescription && !hasUnit) {
      // Subtotals have neither E nor F, and no material code or number.
      if (
        nullableText(row.getCell(columns.code)) !== null ||
        nullableText(row.getCell(columns.no)) !== null
      ) {
        invalidCell(
          descriptionCell,
          "INVALID_ROW",
          "พบรหัสหรือลำดับวัสดุ แต่ไม่มีรายละเอียดและหน่วยนับ",
        );
      }
      continue;
    }
    if (!hasDescription || !hasUnit) {
      const missing = hasDescription ? unitCell : descriptionCell;
      issues.push({
        severity: "warning",
        code: "INCOMPLETE_SOURCE_ROW_SKIPPED",
        message:
          "ไม่นำเข้าแถวที่ไม่มีรายละเอียดหรือหน่วยนับ ตามเกณฑ์ข้อมูลต้นฉบับเดิม",
        sheet_name: sheetName,
        source_row: sourceRow,
        cell: missing.address,
      });
      continue;
    }

    if (blockGroup === null && !blockAmbiguous) {
      warnGroup(
        salesCell,
        sourceRow,
        "UNASSIGNED_SO_GROUP",
        "พบรายการวัสดุก่อนระบุฝ่ายขายลูกค้าในหมวด กรุณาตรวจสอบ",
      );
    }

    blockRows.push(
      parseMaterialRow(
        sheet,
        sheetName,
        sourceRow,
        description,
        unit,
        salesCustomer,
        calendarDays,
        issues,
      ),
    );
  }
  finishGroupBlock();

  if (rows.length === 0) {
    throw new CustomerMaterialsExcelError(
      "EMPTY_SHEET",
      "ไม่พบรายการวัสดุที่มีรายละเอียดและหน่วยนับใน Excel",
      undefined,
      sheetName,
    );
  }

  return {
    sheet: {
      name: sheetName,
      report_caption: reportCaption,
      period_caption: periodCaption,
      rows,
    },
    issues,
  };
}

function parseLegacyMaterialSheet(
  workbook: Workbook,
  sheetName: CustomerMaterialsSheetName,
): CustomerMaterialsExcelImport {
  const sheet = workbook.getWorksheet(sheetName);
  if (!sheet || sheet.name !== sheetName) {
    throw new CustomerMaterialsExcelError(
      "SHEET_NOT_FOUND",
      `ไม่พบชีต ${sheetName}`,
      undefined,
      sheetName,
    );
  }
  const period = resolveCustomerMaterialsReportPeriod(
    CUSTOMER_MATERIALS_LEGACY_REPORT_YEAR_BE,
    sheetName,
  );
  if (!period) {
    throw new CustomerMaterialsExcelError(
      "INVALID_PERIOD",
      "งวดรายงานไม่ถูกต้อง",
      undefined,
      sheetName,
    );
  }
  return parseMaterialSheet(sheet, sheetName, period);
}

/* ---------------- Workbook loading ---------------- */

async function loadMaterialWorkbook(bytes: ArrayBuffer): Promise<Workbook> {
  if (bytes.byteLength === 0 || bytes.byteLength >= maxImportBytes) {
    throw new CustomerMaterialsExcelError(
      "INVALID_FILE",
      "ไฟล์ต้องไม่ว่างและขนาดคำขอรวมต้องไม่เกิน 4 MiB",
    );
  }

  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new CustomerMaterialsExcelError(
      "INVALID_FILE",
      "ไม่สามารถอ่านไฟล์ Excel .xlsx ได้",
    );
  }
  return workbook;
}

// Keep the existing single-sheet entry point until the API is migrated.
export async function parseStockCustomerMaterialsExcel(
  bytes: ArrayBuffer,
  sheetName: CustomerMaterialsSheetName,
): Promise<CustomerMaterialsExcelImport> {
  if (!CUSTOMER_MATERIALS_SHEET_NAMES.includes(sheetName)) {
    throw new CustomerMaterialsExcelError(
      "INVALID_PERIOD",
      "งวดรายงานไม่ถูกต้อง",
    );
  }
  const workbook = await loadMaterialWorkbook(bytes);
  return parseLegacyMaterialSheet(workbook, sheetName);
}

/* ---------------- Workbook import (option C) ---------------- */

export type CustomerMaterialsExcelWorkbookImport = {
  sheets: CustomerMaterialsSheet[];
  issues: CustomerMaterialsExcelIssue[];
};

/**
 * Parse every populated, supported worksheet, independent of the UI.
 * Skip blank sheets and header-only templates without replacing their periods.
 * Reject unknown names and invalid populated worksheets; never synthesize a
 * missing worksheet or change a historical source value.
 */
export async function parseStockCustomerMaterialsWorkbookExcel(
  bytes: ArrayBuffer,
): Promise<CustomerMaterialsExcelWorkbookImport> {
  const workbook = await loadMaterialWorkbook(bytes);
  const seen = new Set<CustomerMaterialsSheetName>();
  const present = new Set<CustomerMaterialsSheetName>();
  const issues: CustomerMaterialsExcelIssue[] = [];

  for (const sheet of workbook.worksheets) {
    // Exact names are the existing period identities (including JULY).
    const name = CUSTOMER_MATERIALS_SHEET_NAMES.find(
      (candidate) => candidate === sheet.name,
    );
    if (name === undefined) {
      throw new CustomerMaterialsExcelError(
        "UNSUPPORTED_SHEET",
        `ไม่รองรับชีต ${sheet.name} กรุณาตรวจสอบชื่อชีตและงวดรายงาน`,
        undefined,
        sheet.name,
      );
    }
    if (seen.has(name)) {
      throw new CustomerMaterialsExcelError(
        "DUPLICATE_SHEET",
        `พบชีต ${name} ซ้ำ`,
        undefined,
        name,
      );
    }
    seen.add(name);
    if (isEmptyWorkbookSheet(sheet)) {
      issues.push(emptySheetWarning(name));
      continue;
    }
    present.add(name);
  }

  if (present.size === 0) {
    throw new CustomerMaterialsExcelError(
      "EMPTY_WORKBOOK",
      "ไม่พบชีตที่มีรายการวัสดุคงเหลือลูกค้าใน Excel",
    );
  }

  const sheets: CustomerMaterialsSheet[] = [];

  // Domain order is stable regardless of Excel tab order. Missing sheets are
  // not required and must not be included in a replacement scope.
  for (const name of CUSTOMER_MATERIALS_SHEET_NAMES) {
    if (!present.has(name)) continue;
    const parsed = parseLegacyMaterialSheet(workbook, name);
    sheets.push(parsed.sheet);
    issues.push(...parsed.issues);
  }

  return { sheets, issues };
}

/* ---------------- Year-aware workbook import ---------------- */

export type CustomerMaterialsReportExcelWorkbookImport = {
  report_year_be: number;
  sheets: CustomerMaterialsReportExcelSheet[];
  issues: CustomerMaterialsExcelIssue[];
};

const carryoverSheetPattern = /^ยอดยกมา(\d{4})$/;
const buddhistEra = "พ.ศ.";
const christianEra = "ค.ศ.";

/** Resolve an explicit era, or a conventional modern four-digit year. */
function inferUnanchoredReportYear(
  sheet: Worksheet,
  caption: ReportCaption,
): number {
  const { year, era } = caption;
  let reportYearBe: number;
  if (era === buddhistEra) {
    reportYearBe = year;
  } else if (era === christianEra) {
    reportYearBe = year + 543;
  } else if (year >= 1900 && year <= 2399) {
    reportYearBe = year + 543;
  } else if (year >= 2443 && year <= 2942) {
    reportYearBe = year;
  } else {
    return invalidCell(
      sheet.getCell("B2"),
      "AMBIGUOUS_REPORT_YEAR",
      "กรุณาระบุ พ.ศ. หรือ ค.ศ. ในหัวรายงาน",
    );
  }
  if (!isCustomerMaterialsReportYear(reportYearBe)) {
    return invalidCell(
      sheet.getCell("B2"),
      "INVALID_PERIOD",
      "ปีรายงานไม่ถูกต้อง",
    );
  }
  return reportYearBe;
}

/**
 * A workbook describes one report year. Only populated worksheets determine
 * the year and replacement scope. Prefer a populated carryover, then a monthly
 * caption with an explicit era, then a conventional modern four-digit year.
 * Validate every populated caption before returning source rows.
 */
export async function parseStockCustomerMaterialsReportWorkbookExcel(
  bytes: ArrayBuffer,
): Promise<CustomerMaterialsReportExcelWorkbookImport> {
  const workbook = await loadMaterialWorkbook(bytes);
  const seen = new Set<string>();
  const worksheets = new Map<string, Worksheet>();
  const monthlyCaptions: { sheet: Worksheet; caption: ReportCaption }[] = [];
  const issues: CustomerMaterialsExcelIssue[] = [];
  let seenCarryover = false;
  let carryoverYear: number | undefined;

  for (const sheet of workbook.worksheets) {
    const carryover = carryoverSheetPattern.exec(sheet.name);
    const monthly = CUSTOMER_MATERIALS_REPORT_MONTHS.some(
      ({ sheet_name }) => sheet_name === sheet.name,
    );
    if (!carryover && !monthly) {
      throw new CustomerMaterialsExcelError(
        "UNSUPPORTED_SHEET",
        `ไม่รองรับชีต ${sheet.name}`,
        undefined,
        sheet.name,
      );
    }
    if (seen.has(sheet.name) || (carryover && seenCarryover)) {
      throw new CustomerMaterialsExcelError(
        "DUPLICATE_SHEET",
        `พบชีตซ้ำหรือมียอดยกมาเกิน 1 ชีต: ${sheet.name}`,
        undefined,
        sheet.name,
      );
    }
    seen.add(sheet.name);
    if (carryover) {
      seenCarryover = true;
      if (
        !resolveCustomerMaterialsReportPeriod(
          Number(carryover[1]) + 1,
          sheet.name,
        )
      ) {
        throw new CustomerMaterialsExcelError(
          "INVALID_PERIOD",
          "ปียอดยกมาไม่ถูกต้อง",
          undefined,
          sheet.name,
        );
      }
    }

    // Blank periods must be excluded before reading B2 or choosing a year.
    // The API replaces only sheets returned in this map.
    if (isEmptyWorkbookSheet(sheet)) {
      issues.push(emptySheetWarning(sheet.name));
      continue;
    }

    if (carryover) {
      const candidate = Number(carryover[1]) + 1;
      carryoverYear = candidate;
    } else {
      monthlyCaptions.push({ sheet, caption: readCaptionParts(sheet) });
    }
    worksheets.set(sheet.name, sheet);
  }

  const anchor =
    monthlyCaptions.find(({ caption }) => caption.era !== undefined) ??
    monthlyCaptions[0];
  const reportYearBe =
    carryoverYear ??
    (anchor
      ? inferUnanchoredReportYear(anchor.sheet, anchor.caption)
      : undefined);
  if (reportYearBe === undefined) {
    throw new CustomerMaterialsExcelError(
      "EMPTY_WORKBOOK",
      "ไม่พบชีตที่มีรายการวัสดุคงเหลือลูกค้าใน Excel",
    );
  }

  // The resolver determines the exact set of valid names for the selected
  // year, in carryover, JAN ... DEC order. No absent sheets are synthesized.
  const periods = customerMaterialsReportPeriodsForYear(reportYearBe);
  const sheets: CustomerMaterialsReportExcelSheet[] = [];
  for (const period of periods) {
    const worksheet = worksheets.get(period.sheet_name);
    if (!worksheet) continue;
    const parsed = parseMaterialSheet(worksheet, period.sheet_name, period);
    sheets.push({
      ...parsed.sheet,
      report_year_be: reportYearBe,
      rows: parsed.sheet.rows.map((row) => ({
        ...row,
        report_year_be: reportYearBe,
      })),
    });
    issues.push(...parsed.issues);
  }

  // Never return only a subset if a worksheet could not be scoped.
  if (sheets.length !== worksheets.size) {
    throw new CustomerMaterialsExcelError(
      "PERIOD_MISMATCH",
      "ปีหรือชื่อชีตไม่ตรงกัน",
    );
  }

  return { report_year_be: reportYearBe, sheets, issues };
}
