import "server-only";

import { Workbook, type Cell, type Row, type Worksheet } from "exceljs";

import {
  STOCK_WIP_EXCEL_COLUMNS,
  STOCK_WIP_EXCEL_HEADERS,
  STOCK_WIP_EXCEL_ROW_LABELS,
  STOCK_WIP_MONTH_SHEETS,
  STOCK_WIP_MONTHLY_YEAR,
  blankStockWipImportSheet,
  blankStockWipMovement,
  blankStockWipSummary,
  isValidStockWipQuantity,
  resolveStockWipImportPeriod,
  stockWipDateForDay,
  stockWipExcelLayout,
  stockWipExcelMovementColumn,
  stockWipExcelSummaryColumn,
  stockWipImportPeriods,
  stockWipPeriodKey,
  validateStockWipImportSheet,
  type StockWipExcelLayout,
  type StockWipImportRow,
  type StockWipImportSheet,
  type StockWipMovementField,
  type StockWipPeriod,
} from "@/src/features/stock_wip_ff/stock_wip_ff_domain";

const columns = STOCK_WIP_EXCEL_COLUMNS;
const headers = STOCK_WIP_EXCEL_HEADERS;
const maxImportBytes = 4 * 1024 * 1024;
const maxSheets = stockWipImportPeriods().length;
const maxSheetRows = 10_000;
const maxTotalRows = 10_000;
// The supplied WIP workbook includes formatting up to column 267.
const maxSheetColumns = 320;

export type StockWipFfExcelIssue = {
  severity: "warning";
  code: string;
  message: string;
  sheet_name: string;
  source_row?: number;
  cell?: string;
};

/** Source metadata is not part of the persisted StockWipRow contract. */
export type StockWipFfExcelSheet = StockWipImportSheet & {
  excel_sheet_name: string;
  report_caption: string;
  period_caption: string;
  source_rows: number[];
  skipped_group_rows: number;
  skipped_total_rows: number;
  skipped_outside_month_zero_cells: number;
  skipped_unmapped_cells: number;
};

export type StockWipFfExcelWorkbookImport = {
  report_year_be: typeof STOCK_WIP_MONTHLY_YEAR;
  sheets: StockWipFfExcelSheet[];
  issues: StockWipFfExcelIssue[];
};

export class StockWipFfExcelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly cell?: string,
    public readonly sheet_name?: string,
    public readonly source_row?: number,
  ) {
    super(message);
    this.name = "StockWipFfExcelError";
  }
}

function invalidCell(cell: Cell, code: string, message: string): never {
  throw new StockWipFfExcelError(
    code,
    `${cell.worksheet.name}!${cell.address}: ${message}`,
    cell.address,
    cell.worksheet.name,
    Number(cell.address.match(/\d+$/)?.[0]),
  );
}

function invalidSheet(sheet: Worksheet, code: string, message: string): never {
  throw new StockWipFfExcelError(
    code,
    `${sheet.name}: ${message}`,
    undefined,
    sheet.name,
  );
}

// Expand exponent notation without rounding or recomputing the source value.
function decimalNumber(value: number): string {
  const text = String(value);
  if (!/[eE]/.test(text)) return text;
  const [mantissa, exponentText] = text.toLowerCase().split("e");
  const negative = mantissa.startsWith("-");
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exponentText);
  const magnitude =
    point <= 0
      ? `0.${"0".repeat(-point)}${digits}`
      : point >= digits.length
        ? digits + "0".repeat(point - digits.length)
        : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return negative ? `-${magnitude}` : magnitude;
}

function isMergedChild(cell: Cell): boolean {
  return cell.isMerged && cell.master.address !== cell.address;
}

/** Never evaluate formulas, external links, or use display-rounded values. */
function readScalar(cell: Cell): string | number | null {
  if (isMergedChild(cell)) return null;
  let value: unknown = cell.value;
  if (value !== null && typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      value = cell.result;
      if (value === null || value === undefined) {
        return invalidCell(
          cell,
          "FORMULA_VALUE_MISSING",
          "สูตรไม่มีผลลัพธ์ที่บันทึกไว้ กรุณาคำนวณและบันทึกไฟล์จาก Excel ก่อนนำเข้า",
        );
      }
    } else if ("richText" in value && Array.isArray(value.richText)) {
      const parts: unknown[] = value.richText;
      if (
        !parts.every(
          (part): part is { text: string } =>
            typeof part === "object" &&
            part !== null &&
            "text" in part &&
            typeof part.text === "string",
        )
      ) {
        return invalidCell(cell, "INVALID_CELL", "ข้อความในเซลล์ไม่ถูกต้อง");
      }
      value = parts.map((part) => part.text).join("");
    }
  }
  if (value === null || value === undefined) return null;
  if (typeof value === "string" && !value.includes("\0")) return value;
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "object" && "error" in value) {
    return invalidCell(
      cell,
      "FORMULA_ERROR",
      "เซลล์มีข้อผิดพลาดจาก Excel กรุณาตรวจสอบสูตรและบันทึกไฟล์ใหม่",
    );
  }
  return invalidCell(cell, "INVALID_CELL", "ชนิดหรือค่าของเซลล์ไม่ถูกต้อง");
}

function cellText(cell: Cell): string {
  const value = readScalar(cell);
  return value === null
    ? ""
    : typeof value === "number"
      ? decimalNumber(value)
      : value;
}

function numericText(cell: Cell): string {
  const value = cellText(cell).trim();
  if (
    !isValidStockWipQuantity(value) ||
    (value !== "" && !Number.isFinite(Number(value)))
  ) {
    return invalidCell(cell, "INVALID_NUMBER", "กรุณาตรวจสอบค่าตัวเลขใน Excel");
  }
  return value;
}

function itemNo(cell: Cell): number {
  const value = numericText(cell);
  const no = Number(value);
  if (value === "" || !Number.isSafeInteger(no) || no < 1) {
    return invalidCell(cell, "INVALID_NO", "ลำดับต้องเป็นจำนวนเต็มบวก");
  }
  return no;
}

function itemCode(cell: Cell, required: true): string;
function itemCode(cell: Cell, required: false): string | null;
function itemCode(cell: Cell, required: boolean): string | null {
  const value = readScalar(cell);
  if (
    typeof value === "number" &&
    (!Number.isSafeInteger(value) || value < 0 || value > 999_999_999_999_999)
  ) {
    return invalidCell(
      cell,
      "INVALID_CODE",
      "รหัสตัวเลขต้องเป็นจำนวนเต็มไม่เกิน 15 หลัก หากมีศูนย์นำหน้าหรือเป็นรหัสยาวให้เก็บเป็นข้อความใน Excel",
    );
  }
  if (
    typeof value === "number" &&
    cell.numFmt &&
    cell.numFmt !== "General" &&
    cell.numFmt !== "0"
  ) {
    return invalidCell(
      cell,
      "FORMATTED_CODE",
      "รหัสตัวเลขมีรูปแบบการแสดงผลพิเศษ กรุณาเก็บรหัสจริงเป็นข้อความใน Excel เพื่อป้องกันการสูญเสียเลขศูนย์นำหน้า",
    );
  }
  const code = (value === null ? "" : String(value)).trim();
  if (!code && required) {
    return invalidCell(cell, "MISSING_CODE", "ไม่พบรหัสสินค้า Code New");
  }
  return code || null;
}

function normalizedHeader(value: string): string {
  return value.replace(/\s+/g, "");
}

function requireHeader(cell: Cell, ...expected: string[]): void {
  const actual = normalizedHeader(cellText(cell));
  if (!expected.some((label) => normalizedHeader(label) === actual)) {
    invalidCell(cell, "INVALID_HEADER", `หัวตารางต้องเป็น ${expected.join(" หรือ ")}`);
  }
}

function validatePeriodCaption(sheet: Worksheet, period: StockWipPeriod): void {
  const cell = sheet.getCell("A2");
  const caption = normalizedHeader(cellText(cell));
  const prefix = period.view === "YEAR" ? "ปี" : "เดือน";
  const month = period.view === "MONTH" ? STOCK_WIP_MONTH_SHEETS[period.month - 1] : null;
  const periodNames = month ? [month.excel_label, month.label] : [""];
  const years = [
    String(period.year_be),
    `พ.ศ.${period.year_be}`,
    String(period.year_be - 543),
    `ค.ศ.${period.year_be - 543}`,
  ];
  if (!periodNames.some((name) => years.some((year) => caption === `${prefix}${name}${year}`))) {
    invalidCell(cell, "PERIOD_MISMATCH", `หัวรายงานไม่ตรงกับชื่อชีตและปี พ.ศ. ${period.year_be}`);
  }
}

function requireMovementHeaders(
  sheet: Worksheet,
  fields: readonly StockWipMovementField[],
  columnFor: (field: StockWipMovementField) => number | null,
): void {
  for (const field of fields) {
    const column = columnFor(field);
    if (column === null) {
      throw new Error("STOCK_WIP_EXCEL_LAYOUT_INVALID");
    }
    if (field === "received") {
      requireHeader(sheet.getCell(columns.group_header_row, column), headers.received_group);
      continue;
    }
    if (field === "used_for_production") {
      requireHeader(sheet.getCell(columns.group_header_row, column), headers.issued_group);
    }
    if (field === "transfer_kan_1") {
      requireHeader(sheet.getCell(columns.group_header_row, column), headers.transfer_group);
    }
    requireHeader(sheet.getCell(columns.field_header_row, column), headers.movement_fields[field]);
  }
}

function isUnmappedColumn(column: number, layout: StockWipExcelLayout): boolean {
  return column === layout.movement_start - 1 || column > layout.last_movement_column;
}

function validateHeaders(
  sheet: Worksheet,
  period: StockWipPeriod,
  layout: StockWipExcelLayout,
): void {
  requireHeader(sheet.getCell("A1"), headers.title);
  validatePeriodCaption(sheet, period);
  requireHeader(sheet.getCell(columns.group_header_row, columns.no), headers.no);
  requireHeader(sheet.getCell(columns.group_header_row, columns.code_new), headers.code);
  requireHeader(sheet.getCell(columns.field_header_row, columns.code_new), headers.code_new);
  requireHeader(sheet.getCell(columns.field_header_row, columns.code_old), headers.code_old);
  requireHeader(sheet.getCell(columns.group_header_row, columns.name), headers.name);
  requireHeader(sheet.getCell(columns.group_header_row, columns.summary_start), headers.opening_balance);
  requireHeader(sheet.getCell(columns.group_header_row, layout.closing_column), headers.closing_balance);
  requireMovementHeaders(sheet, layout.movement_fields, (field) =>
    stockWipExcelSummaryColumn(period, field),
  );

  for (let slot = 1; slot <= layout.slots; slot += 1) {
    const start = layout.movement_start + (slot - 1) * layout.movement_width;
    const cell = sheet.getCell(columns.period_header_row, start);
    if (period.view === "YEAR") {
      const month = STOCK_WIP_MONTH_SHEETS[slot - 1];
      requireHeader(cell, month.excel_label, month.label);
    } else {
      requireHeader(cell, String(slot));
    }
    requireMovementHeaders(sheet, layout.movement_fields, (field) =>
      stockWipExcelMovementColumn(period, slot, field),
    );
  }

  // Formatting-only columns are allowed; unexpected labelled columns are not.
  for (let column = 1; column <= sheet.columnCount; column += 1) {
    if (!isUnmappedColumn(column, layout)) continue;
    for (let row = columns.period_header_row; row <= columns.header_rows; row += 1) {
      const cell = sheet.getCell(row, column);
      if (cellText(cell).trim()) {
        invalidCell(cell, "UNSUPPORTED_COLUMN", "พบหัวคอลัมน์นอกโครงสร้าง Stock WIP FF ที่รองรับ");
      }
    }
  }
}

function hasContent(cell: Cell): boolean {
  if (isMergedChild(cell)) return false;
  const value = cell.value;
  return (
    value !== null &&
    value !== undefined &&
    (typeof value !== "string" || value.trim() !== "")
  );
}

function populatedRow(row: Row): boolean {
  let populated = false;
  row.eachCell({ includeEmpty: false }, (cell) => {
    if (hasContent(cell)) populated = true;
  });
  return populated;
}

function isKnownLabel(value: string, labels: readonly string[]): boolean {
  return labels.some((label) => normalizedHeader(label) === normalizedHeader(value));
}

type SourceRows = { rows: Row[]; groupRows: number; totalRows: number };

function classifyRows(sheet: Worksheet): SourceRows {
  const rows: Row[] = [];
  let groupRows = 0;
  let totalRows = 0;
  for (let number = columns.first_group_row; number <= sheet.rowCount; number += 1) {
    const row = sheet.getRow(number);
    if (!populatedRow(row)) continue;
    const noCell = row.getCell(columns.no);
    const codeCell = row.getCell(columns.code_new);
    const code = cellText(codeCell).trim();
    const no = cellText(noCell).trim();
    const label = code || no;

    // A real Code New takes precedence over a label in A.
    if (isKnownLabel(label, STOCK_WIP_EXCEL_ROW_LABELS.totals)) {
      totalRows += 1;
      continue;
    }
    if (isKnownLabel(label, STOCK_WIP_EXCEL_ROW_LABELS.groups)) {
      // Group labels in this template contain no item data. Do not silently
      // omit unexpected numeric data attached to a category header.
      row.eachCell({ includeEmpty: false }, (cell, column) => {
        if (column !== columns.no && column !== columns.code_new && hasContent(cell)) {
          invalidCell(cell, "GROUP_ROW_HAS_DATA", "พบข้อมูลในแถวหัวกลุ่มที่ไม่ใช่รายการสินค้า");
        }
      });
      groupRows += 1;
      continue;
    }
    if (!code) {
      invalidCell(codeCell, "MISSING_CODE", "พบแถวที่มีข้อมูลแต่ไม่มีรหัส Code New");
    }
    itemNo(noCell);
    rows.push(row);
  }
  return { rows, groupRows, totalRows };
}

function isZeroText(value: string): boolean {
  return /^0(?:\.0+)?$/.test(value);
}

/** Do not move an impossible-day value into another date or change totals. */
function skipOutsideMonthCell(
  cell: Cell,
  codeNew: string,
  day: number,
  field: StockWipMovementField,
  issues: StockWipFfExcelIssue[],
): number {
  if (!hasContent(cell)) return 0;
  let detail: string;
  try {
    const value = numericText(cell);
    if (value === "") return 0;
    if (isZeroText(value)) return 1;
    detail = `มีค่า ${value}`;
  } catch (error) {
    if (!(error instanceof StockWipFfExcelError)) throw error;
    detail = `มีข้อมูลที่อ่านไม่ได้ (${error.message})`;
  }
  issues.push({
    severity: "warning",
    code: "OUTSIDE_MONTH_VALUE",
    sheet_name: cell.worksheet.name,
    source_row: Number(cell.address.match(/\d+$/)?.[0]),
    cell: cell.address,
    message: `รหัส ${codeNew} วันที่ ${day} (${headers.movement_fields[field]}) ${detail} แต่วันดังกล่าวไม่มีจริงในเดือนนี้ ระบบข้ามเฉพาะช่องนี้ และคงยอดสรุปตาม Excel เดิม`,
  });
  return 0;
}

function parseRow(
  source: Row,
  period: StockWipPeriod,
  layout: StockWipExcelLayout,
  issues: StockWipFfExcelIssue[],
): { row: StockWipImportRow; outsideZeros: number } {
  const no = itemNo(source.getCell(columns.no));
  const codeNew = itemCode(source.getCell(columns.code_new), true);
  const codeOld = itemCode(source.getCell(columns.code_old), false);
  const nameCell = source.getCell(columns.name);
  const name = cellText(nameCell);
  if (!name.trim()) {
    invalidCell(nameCell, "MISSING_NAME", "ไม่พบชื่อรายการสินค้า");
  }
  const summary = blankStockWipSummary(layout.supports_bio_transfer);
  for (const field of layout.summary_fields) {
    const column = stockWipExcelSummaryColumn(period, field);
    if (column === null) throw new Error("STOCK_WIP_EXCEL_LAYOUT_INVALID");
    summary[field] = numericText(source.getCell(column));
  }

  const row: StockWipImportRow = {
    item: { no, code_new: codeNew, code_old: codeOld, name },
    summary,
    daily: [],
    year_months: [],
  };
  let outsideZeros = 0;
  for (let slot = 1; slot <= layout.slots; slot += 1) {
    const values = blankStockWipMovement(layout.supports_bio_transfer);
    const date = period.view === "MONTH" ? stockWipDateForDay(period, slot) : null;
    for (const field of layout.movement_fields) {
      const column = stockWipExcelMovementColumn(period, slot, field);
      if (column === null) throw new Error("STOCK_WIP_EXCEL_LAYOUT_INVALID");
      const cell = source.getCell(column);
      if (period.view === "MONTH" && date === null) {
        outsideZeros += skipOutsideMonthCell(cell, codeNew, slot, field, issues);
        continue;
      }
      values[field] = numericText(cell);
    }
    if (period.view === "YEAR") {
      // Annual data comes only from the twelve groups in this annual sheet.
      // Preserve even empty groups without reconstructing them from monthly sheets.
      row.year_months.push({ month: STOCK_WIP_MONTH_SHEETS[slot - 1].month, values });
    } else if (date !== null && layout.movement_fields.some((field) => values[field] !== "")) {
      // Zero is data. An entirely empty day needs no daily record.
      row.daily.push({ date, values });
    }
  }
  return { row, outsideZeros };
}

function warnUnmappedCells(
  row: Row,
  layout: StockWipExcelLayout,
  sheet: Worksheet,
  issues: StockWipFfExcelIssue[],
  codeNew: string,
): number {
  let count = 0;
  row.eachCell({ includeEmpty: false }, (cell, column) => {
    if (!isUnmappedColumn(column, layout) || !hasContent(cell)) return;
    const value = cellText(cell);
    if (!value.trim()) return;
    issues.push({
      severity: "warning",
      code: "UNMAPPED_CELL_SKIPPED",
      sheet_name: sheet.name,
      source_row: row.number,
      cell: cell.address,
      message: `รหัส ${codeNew} พบค่า ${value} ในคอลัมน์นอกโครงสร้างที่รองรับ ระบบไม่นำเข้าค่านี้ กรุณาตรวจสอบก่อนยืนยัน`,
    });
    count += 1;
  });
  return count;
}

function parseSheet(
  sheet: Worksheet,
  period: StockWipPeriod,
  issues: StockWipFfExcelIssue[],
): StockWipFfExcelSheet | null {
  const layout = stockWipExcelLayout(period);
  validateHeaders(sheet, period, layout);
  const source = classifyRows(sheet);
  if (source.rows.length === 0) {
    issues.push({
      severity: "warning",
      code: "EMPTY_SHEET_SKIPPED",
      sheet_name: sheet.name,
      message: "ไม่พบรายการสินค้าในชีตนี้ ระบบจะไม่นำงวดนี้ไปบันทึก",
    });
    return null;
  }
  const codes = new Map<string, number>();
  const rows: StockWipImportRow[] = [];
  let outsideZeros = 0;
  let unmapped = 0;
  for (const sourceRow of source.rows) {
    const codeCell = sourceRow.getCell(columns.code_new);
    const code = itemCode(codeCell, true);
    const previous = codes.get(code);
    if (previous !== undefined) {
      invalidCell(codeCell, "DUPLICATE_CODE", `รหัส ${code} ซ้ำกับแถว ${previous} ในชีตเดียวกัน`);
    }
    codes.set(code, sourceRow.number);
    const parsed = parseRow(sourceRow, period, layout, issues);
    outsideZeros += parsed.outsideZeros;
    rows.push(parsed.row);
    unmapped += warnUnmappedCells(sourceRow, layout, sheet, issues, code);
  }
  if (outsideZeros > 0) {
    issues.push({
      severity: "warning",
      code: "OUTSIDE_MONTH_ZERO_SKIPPED",
      sheet_name: sheet.name,
      message: `ข้ามค่า 0 จำนวน ${outsideZeros} ช่องในวันที่ไม่มีจริง โดยคงยอดสรุปตาม Excel เดิม`,
    });
  }
  const result: StockWipFfExcelSheet = {
    ...blankStockWipImportSheet(period),
    rows,
    excel_sheet_name: sheet.name,
    report_caption: cellText(sheet.getCell("A1")),
    period_caption: cellText(sheet.getCell("A2")),
    source_rows: source.rows.map((row) => row.number),
    skipped_group_rows: source.groupRows,
    skipped_total_rows: source.totalRows,
    skipped_outside_month_zero_cells: outsideZeros,
    skipped_unmapped_cells: unmapped,
  };
  const errors = validateStockWipImportSheet(result);
  const firstError = Object.entries(errors)[0];
  if (firstError) {
    invalidSheet(sheet, "INVALID_SHEET", `ข้อมูลไม่ผ่านการตรวจสอบ Stock WIP FF (${firstError[0]}: ${firstError[1]})`);
  }
  return result;
}

async function loadWorkbook(bytes: ArrayBuffer): Promise<Workbook> {
  if (bytes.byteLength === 0 || bytes.byteLength >= maxImportBytes) {
    throw new StockWipFfExcelError("INVALID_FILE", "ไฟล์ .xlsx ต้องมีข้อมูลและมีขนาดน้อยกว่า 4 MiB");
  }
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new StockWipFfExcelError("INVALID_FILE", "ไม่สามารถอ่านไฟล์ .xlsx ได้ กรุณาตรวจสอบไฟล์ Excel");
  }
  if (workbook.worksheets.length > maxSheets) {
    throw new StockWipFfExcelError("TOO_MANY_SHEETS", `รองรับไม่เกิน ${maxSheets} ชีต`);
  }
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > maxSheetRows || sheet.columnCount > maxSheetColumns) {
      invalidSheet(sheet, "SHEET_TOO_LARGE", "ขนาดชีตเกิน 10,000 แถวหรือ 320 คอลัมน์ที่รองรับ");
    }
  }
  return workbook;
}

/**
 * Parse the supported 2569 workbook (including annual 2568) into independent
 * snapshots. Missing periods are not synthesized. No database access, stock
 * calculations or formula evaluation occurs here.
 */
export async function parseStockWipFfReportWorkbookExcel(
  bytes: ArrayBuffer,
): Promise<StockWipFfExcelWorkbookImport> {
  const workbook = await loadWorkbook(bytes);
  const issues: StockWipFfExcelIssue[] = [];
  const sourceByPeriod = new Map<string, Worksheet>();
  for (const sheet of workbook.worksheets) {
    const period = resolveStockWipImportPeriod(sheet.name);
    if (!period) {
      invalidSheet(sheet, "UNSUPPORTED_SHEET", "ชื่อชีตไม่อยู่ในโครงสร้าง Stock WIP FF 2569 ที่รองรับ");
    }
    const key = stockWipPeriodKey(period);
    if (sourceByPeriod.has(key)) {
      invalidSheet(sheet, "DUPLICATE_SHEET", "พบชีตซ้ำในงวดเดียวกัน");
    }
    sourceByPeriod.set(key, sheet);
  }
  const sheets: StockWipFfExcelSheet[] = [];
  let totalRows = 0;
  for (const period of stockWipImportPeriods()) {
    const sheet = sourceByPeriod.get(stockWipPeriodKey(period));
    if (!sheet) continue;
    const parsed = parseSheet(sheet, period, issues);
    if (!parsed) continue;
    totalRows += parsed.rows.length;
    if (totalRows > maxTotalRows) {
      invalidSheet(sheet, "TOO_MANY_ROWS", "จำนวนรายการสินค้ารวมเกิน 10,000 รายการต่อไฟล์");
    }
    sheets.push(parsed);
  }
  if (sheets.length === 0) {
    throw new StockWipFfExcelError("EMPTY_WORKBOOK", "ไม่พบชีตที่มีรายการสินค้า Stock WIP FF");
  }
  return { report_year_be: STOCK_WIP_MONTHLY_YEAR, sheets, issues };
}
