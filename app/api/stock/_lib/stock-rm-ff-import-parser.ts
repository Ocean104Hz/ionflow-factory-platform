import "server-only";

import { Workbook, type Cell, type Row, type Worksheet } from "exceljs";

import {
  STOCK_RM_EXCEL_COLUMNS,
  STOCK_RM_MAIN_GROUPS,
  STOCK_RM_MAIN_METRICS,
  STOCK_RM_MONTH_SHEETS,
  STOCK_RM_MOVEMENT_FIELDS,
  STOCK_RM_SUMMARY_FIELDS,
  blankStockRmMovement,
  blankStockRmSheet,
  blankStockRmSummary,
  isStockRmYear,
  isValidStockRmNumber,
  normalizeStockRmYear,
  resolveStockRmImportPeriod,
  stockRmDateForDay,
  stockRmExcelMovementColumn,
  stockRmExcelSummaryColumn,
  stockRmImportPeriodsForYear,
  stockRmPeriodKey,
  validateStockRmSheet,
  type StockRmPeriod,
  type StockRmRow,
  type StockRmSheet,
} from "@/src/features/stock_rm_ff/stock_rm_ff_domain";

const columns = STOCK_RM_EXCEL_COLUMNS;
const maxImportBytes = 4 * 1024 * 1024;
const maxSheets = 15;
const maxSheetRows = 10_000;
const maxTotalRows = 10_000;
const maxSheetColumns = 256;
const annualNamePattern = /^ST\.RM \d{2}$/;
const receiptNamePattern = /^สรุปยอดรับ FF \d{2}$/;
const totalLabels = new Set(["ST", "GT"]);
const footerLabels = new Set(["IQ", "AI-CO"]);
const firstMaterialCode = 1001;
const lastMaterialCode = 4107;
const movementHeaders = ["น้ำหนัก", "ราคา", "ผลิต", "ปรับค่า", "ทิ้ง"] as const;

export type StockRmFfExcelIssue = {
  severity: "warning";
  code: string;
  message: string;
  sheet_name: string;
  source_row?: number;
  cell?: string;
};

/** Keep Excel provenance outside the existing strict StockRmRow contract. */
export type StockRmFfExcelSheet = StockRmSheet & {
  excel_sheet_name: string;
  report_caption: string;
  period_caption: string;
  source_rows: number[];
  skipped_total_rows: number;
  skipped_footer_rows: number;
  skipped_outside_month_zero_cells: number;
  skipped_unmapped_cells: number;
};

export type StockRmFfExcelWorkbookImport = {
  report_year_be: number;
  sheets: StockRmFfExcelSheet[];
  issues: StockRmFfExcelIssue[];
};

export class StockRmFfExcelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly cell?: string,
    public readonly sheet_name?: string,
    public readonly source_row?: number,
  ) {
    super(message);
    this.name = "StockRmFfExcelError";
  }
}

function invalidCell(cell: Cell, code: string, message: string): never {
  throw new StockRmFfExcelError(
    code,
    `${cell.worksheet.name}!${cell.address}: ${message}`,
    cell.address,
    cell.worksheet.name,
    Number(cell.address.match(/\d+$/)?.[0]),
  );
}

function invalidSheet(sheet: Worksheet, code: string, message: string): never {
  throw new StockRmFfExcelError(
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
    !isValidStockRmNumber(value) ||
    (value !== "" && !Number.isFinite(Number(value)))
  ) {
    return invalidCell(cell, "INVALID_NUMBER", "กรุณาตรวจสอบค่าตัวเลขใน Excel");
  }
  return value;
}

function materialNo(cell: Cell): number {
  const value = numericText(cell);
  const no = Number(value);
  if (value === "" || !Number.isSafeInteger(no) || no < 1) {
    return invalidCell(cell, "INVALID_NO", "ลำดับต้องเป็นจำนวนเต็มบวก");
  }
  return no;
}

function materialCode(cell: Cell): string {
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
  if (!code)
    return invalidCell(cell, "MISSING_CODE", "ไม่พบรหัสวัตถุดิบ Code New");
  return code;
}

function normalizedHeader(value: string): string {
  return value.replace(/\s+/g, "");
}

function requireHeader(cell: Cell, expected: string): void {
  if (normalizedHeader(cellText(cell)) !== normalizedHeader(expected)) {
    invalidCell(cell, "INVALID_HEADER", `หัวตารางต้องเป็น ${expected}`);
  }
}

function lastMovementColumn(period: StockRmPeriod): number {
  const slots =
    period.view === "YEAR" ? columns.annual_slots : columns.daily_slots;
  return stockRmExcelMovementColumn(period, slots, "issued_discarded");
}

function validateHeaders(sheet: Worksheet, period: StockRmPeriod): void {
  requireHeader(
    sheet.getCell("A1"),
    period.view === "YEAR"
      ? "Stock of Raw Material FF"
      : "Stock of Raw Material",
  );
  requireHeader(sheet.getCell("A3"), "ลำดับ");
  requireHeader(sheet.getCell("B3"), "รายการ");
  requireHeader(sheet.getCell("B4"), "New");
  requireHeader(sheet.getCell("R3"), "หมายเหตุ");
  requireHeader(sheet.getCell("U2"), "Sum");
  requireHeader(sheet.getCell("U3"), "รับเข้า");
  requireHeader(sheet.getCell("W3"), "จ่าย");
  for (const [groupIndex, group] of STOCK_RM_MAIN_GROUPS.entries()) {
    const start =
      columns.main_start + groupIndex * STOCK_RM_MAIN_METRICS.length;
    requireHeader(sheet.getCell(3, start), group.label);
    for (const [index, metric] of STOCK_RM_MAIN_METRICS.entries()) {
      requireHeader(sheet.getCell(4, start + index), metric.label);
    }
  }
  for (const [index, label] of [...movementHeaders, "รวม"].entries()) {
    requireHeader(sheet.getCell(4, columns.total_start + index), label);
  }
  const slots =
    period.view === "YEAR" ? columns.annual_slots : columns.daily_slots;
  for (let slot = 1; slot <= slots; slot += 1) {
    const start = stockRmExcelMovementColumn(period, slot, "received_weight");
    requireHeader(
      sheet.getCell(2, start),
      period.view === "YEAR"
        ? STOCK_RM_MONTH_SHEETS[slot - 1].sheet_name
        : String(slot),
    );
    requireHeader(sheet.getCell(3, start), "รับเข้า");
    requireHeader(sheet.getCell(3, start + 2), "จ่าย");
    for (const [index, label] of movementHeaders.entries()) {
      requireHeader(sheet.getCell(4, start + index), label);
    }
  }
  // Extra labelled columns imply a different, unapproved import layout.
  for (let column = 1; column <= sheet.columnCount; column += 1) {
    if (!isUnmappedColumn(column, period)) continue;
    for (let row = 2; row <= columns.header_rows; row += 1) {
      const cell = sheet.getCell(row, column);
      if (cellText(cell).trim())
        invalidCell(
          cell,
          "UNSUPPORTED_COLUMN",
          "พบหัวคอลัมน์นอกโครงสร้าง Stock RM FF ที่รองรับ",
        );
    }
  }
}

function readMonthlyYear(sheet: Worksheet, monthName: string): number {
  const cell = sheet.getCell("A2");
  const caption = cellText(cell).trim();
  const match =
    /^เดือน\s*([ก-๙]+)\s*(?:(พ\s*\.\s*ศ\s*\.|ค\s*\.\s*ศ\s*\.)\s*)?(\d{4})$/u.exec(
      caption,
    );
  if (!match || match[1] !== monthName) {
    return invalidCell(
      cell,
      "PERIOD_MISMATCH",
      `หัวรายงานต้องระบุเดือน ${monthName} และปีเต็มให้ตรงกับชื่อชีต`,
    );
  }
  const rawYear = Number(match[3]);
  const era = match[2]?.replace(/\s+/g, "");
  // Same disjoint modern-year convention as the existing FF import.
  // Other unmarked years require an explicit calendar in the caption.
  const calendar =
    era === "พ.ศ."
      ? "BE"
      : era === "ค.ศ."
        ? "AD"
        : rawYear >= 2443 && rawYear <= 2942
          ? "BE"
          : rawYear >= 1900 && rawYear <= 2399
            ? "AD"
            : null;
  const year = calendar ? normalizeStockRmYear(rawYear, calendar) : null;
  if (year === null)
    return invalidCell(
      cell,
      "INVALID_REPORT_YEAR",
      "กรุณาระบุปีเต็มพร้อม พ.ศ. หรือ ค.ศ. ให้ชัดเจน",
    );
  return year;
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

function isUnmappedColumn(column: number, period: StockRmPeriod): boolean {
  return (
    column === 19 ||
    column === 20 ||
    column === 27 ||
    column > lastMovementColumn(period)
  );
}

function isFooterValueColumn(column: number, period: StockRmPeriod): boolean {
  if (column === 21 || column === 22) return true;
  return (
    period.view === "YEAR" &&
    column >= columns.movement_start &&
    column <= lastMovementColumn(period) &&
    (column - columns.movement_start) % columns.movement_width < 2
  );
}

/** Skip a known summary group before examining any of its sum cells. */
function isFooterRow(
  row: Row,
  period: StockRmPeriod,
  seenFooter: boolean,
): boolean {
  if (footerLabels.has(cellText(row.getCell(20)).trim())) return true;
  const signature =
    cellText(row.getCell(3)).trim() === "ผู้จัดทำ" &&
    cellText(row.getCell(9)).trim() === "ผู้ตรวจสอบ" &&
    cellText(row.getCell(15)).trim() === "รับทราบโดย";
  if (!signature && !seenFooter) return false;
  let valid = true;
  row.eachCell({ includeEmpty: false }, (cell, column) => {
    if (!hasContent(cell)) return;
    if (
      (signature && [3, 9, 15].includes(column)) ||
      isFooterValueColumn(column, period)
    )
      return;
    valid = false;
  });
  return valid;
}

/** Current import scope: exact four-digit Code New values, not row numbers. */
function isImportMaterialCode(code: string): boolean {
  return (
    /^\d{4}$/.test(code) &&
    Number(code) >= firstMaterialCode &&
    Number(code) <= lastMaterialCode
  );
}

type SourceRows = { rows: Row[]; totalRows: number; footerRows: number };

function classifyRows(
  sheet: Worksheet,
  period: StockRmPeriod,
  issues: StockRmFfExcelIssue[],
): SourceRows {
  const rows: Row[] = [];
  let totalRows = 0;
  let footerRows = 0;
  let seenFooter = false;
  for (
    let number = columns.first_data_row;
    number <= sheet.rowCount;
    number += 1
  ) {
    const row = sheet.getRow(number);
    const noCell = row.getCell(columns.no);
    const codeCell = row.getCell(columns.code_new);
    const code = cellText(codeCell).trim();

    // Summary labels may be in A, B, or a merged A:B cell. If B contains
    // an actual material code, it takes precedence: validate that row normally.
    // Never parse totals, averages, or cached formulas on recognised sum rows.
    const label = code === "" ? cellText(noCell).trim() : code;
    if (totalLabels.has(label)) {
      totalRows += 1;
      seenFooter = false;
      continue;
    }
    if (footerLabels.has(label)) {
      footerRows += 1;
      seenFooter = true;
      continue;
    }

    if (code !== "") {
      const material = materialCode(codeCell);
      if (!isImportMaterialCode(material)) {
        issues.push({
          severity: "warning",
          code: "MATERIAL_CODE_OUTSIDE_SCOPE_SKIPPED",
          sheet_name: sheet.name,
          source_row: number,
          cell: codeCell.address,
          message: `ข้ามรหัส ${material} เนื่องจากการนำเข้ารอบนี้รองรับเฉพาะ Code New 4 หลัก ตั้งแต่ ${firstMaterialCode} ถึง ${lastMaterialCode}`,
        });
        seenFooter = false;
        continue;
      }
      // A recognised code must still have a valid number and valid source
      // values. Do not stop scanning when a subtotal/footer appears earlier.
      materialNo(noCell);
      rows.push(row);
      seenFooter = false;
      continue;
    }

    // Unknown populated rows without a code are not automatically discarded.
    // Keep the existing validation against losing unidentified material data.
    if (label === "") {
      let populated = false;
      row.eachCell({ includeEmpty: false }, (cell) => {
        if (hasContent(cell)) populated = true;
      });
      if (!populated) continue;
      if (isFooterRow(row, period, seenFooter)) {
        footerRows += 1;
        seenFooter = true;
        continue;
      }
      invalidCell(
        noCell,
        "MISSING_MATERIAL_IDENTITY",
        "พบข้อมูลในแถวที่ไม่มีลำดับและรหัสวัตถุดิบ กรุณาตรวจสอบแถวนี้",
      );
    }
    materialNo(noCell);
    materialCode(codeCell);
  }
  return { rows, totalRows, footerRows };
}

function isZeroText(value: string): boolean {
  return /^-?0(?:\.0+)?$/.test(value);
}

/** Inspect an impossible-day cell only to report what is omitted.
 * A missing cached value or invalid cell in an unused day is a warning,
 * not a reason to reject actual calendar days or recalculate totals.
 */
function skipOutsideMonthCell(
  cell: Cell,
  codeNew: string,
  day: number,
  label: string,
  issues: StockRmFfExcelIssue[],
): number {
  if (!hasContent(cell)) return 0;
  let detail: string;
  try {
    const value = numericText(cell);
    if (value === "") return 0;
    if (isZeroText(value)) return 1;
    detail = `มีค่า ${value}`;
  } catch (error) {
    if (!(error instanceof StockRmFfExcelError)) throw error;
    detail = `มีข้อมูลที่อ่านไม่ได้ (${error.message})`;
  }
  issues.push({
    severity: "warning",
    code: "OUTSIDE_MONTH_VALUE",
    sheet_name: cell.worksheet.name,
    source_row: Number(cell.address.match(/\d+$/)?.[0]),
    cell: cell.address,
    message: `รหัส ${codeNew} ช่องวันที่ ${day} (${label}) ${detail} แต่วันดังกล่าวไม่มีอยู่ในเดือนนี้ ระบบข้ามเฉพาะรายละเอียดช่องนี้ ไม่ย้ายค่าไปวันอื่น และคงยอดสรุปตาม Excel เดิม ยอดสรุปจึงอาจไม่ตรงกับรายละเอียดรายวัน`,
  });
  return 0;
}

function parseRow(
  source: Row,
  period: StockRmPeriod,
  issues: StockRmFfExcelIssue[],
): { row: StockRmRow; outsideZeros: number } {
  const no = materialNo(source.getCell(columns.no));
  const codeNew = materialCode(source.getCell(columns.code_new));
  const summary = blankStockRmSummary();
  for (const field of STOCK_RM_SUMMARY_FIELDS) {
    summary[field] = numericText(
      source.getCell(stockRmExcelSummaryColumn(field)),
    );
  }
  const row: StockRmRow = {
    item: { no, code_new: codeNew, name: null },
    summary,
    remark: cellText(source.getCell(columns.remark)),
    daily: [],
    year_months: [],
  };
  let outsideZeros = 0;
  const slots =
    period.view === "YEAR"
      ? STOCK_RM_MONTH_SHEETS.map(({ month }) => month)
      : Array.from({ length: columns.daily_slots }, (_, index) => index + 1);
  for (const slot of slots) {
    const values = blankStockRmMovement();
    const date =
      period.view === "MONTH" ? stockRmDateForDay(period, slot) : null;
    for (const [index, field] of STOCK_RM_MOVEMENT_FIELDS.entries()) {
      const cell = source.getCell(
        stockRmExcelMovementColumn(period, slot, field),
      );
      if (period.view === "MONTH" && date === null) {
        outsideZeros += skipOutsideMonthCell(
          cell,
          codeNew,
          slot,
          movementHeaders[index],
          issues,
        );
        continue;
      }
      values[field] = numericText(cell);
    }
    if (STOCK_RM_MOVEMENT_FIELDS.every((field) => values[field] === ""))
      continue;
    if (period.view === "YEAR") {
      const month = STOCK_RM_MONTH_SHEETS[slot - 1].month;
      row.year_months.push({ month, values });
    } else if (date !== null) {
      row.daily.push({ date, values });
    }
  }
  return { row, outsideZeros };
}

function warnUnmappedCells(
  row: Row,
  period: StockRmPeriod,
  sheet: Worksheet,
  issues: StockRmFfExcelIssue[],
  codeNew: string,
): number {
  let count = 0;
  row.eachCell({ includeEmpty: false }, (cell, column) => {
    if (!isUnmappedColumn(column, period) || !hasContent(cell)) return;
    const value = cellText(cell);
    if (!value.trim()) return;
    // These cells have no approved destination in StockRmRow. Never turn
    // them into remarks, movements or totals based on a guessed meaning.
    issues.push({
      severity: "warning",
      code: "UNMAPPED_CELL_SKIPPED",
      sheet_name: sheet.name,
      source_row: row.number,
      cell: cell.address,
      message: `รหัส ${codeNew} พบค่า ${value} ในคอลัมน์นอกโครงสร้างที่รองรับ ระบบจะไม่นำเข้าค่านี้ กรุณาตรวจสอบว่าต้องการเก็บข้อมูลส่วนนี้หรือไม่`,
    });
    count += 1;
  });
  return count;
}

function parseSheet(
  sheet: Worksheet,
  period: StockRmPeriod,
  issues: StockRmFfExcelIssue[],
): StockRmFfExcelSheet | null {
  validateHeaders(sheet, period);
  const source = classifyRows(sheet, period, issues);
  if (!source.rows.length) {
    issues.push({
      severity: "warning",
      code: "EMPTY_SHEET_SKIPPED",
      sheet_name: sheet.name,
      message: "ไม่พบรายการวัตถุดิบในชีตนี้ ระบบจะไม่แทนที่ข้อมูลเดิมของงวด",
    });
    return null;
  }
  const codes = new Map<string, number>();
  const rows: StockRmRow[] = [];
  let outsideZeros = 0;
  let unmapped = 0;
  for (const sourceRow of source.rows) {
    const code = materialCode(sourceRow.getCell(columns.code_new));
    const previous = codes.get(code);
    if (previous !== undefined) {
      invalidCell(
        sourceRow.getCell(columns.code_new),
        "DUPLICATE_CODE",
        `รหัส ${code} ซ้ำกับแถว ${previous} ในชีตเดียวกัน`,
      );
    }
    codes.set(code, sourceRow.number);
    const parsed = parseRow(sourceRow, period, issues);
    outsideZeros += parsed.outsideZeros;
    rows.push(parsed.row);
    unmapped += warnUnmappedCells(sourceRow, period, sheet, issues, code);
  }
  if (outsideZeros > 0) {
    issues.push({
      severity: "warning",
      code: "OUTSIDE_MONTH_ZERO_SKIPPED",
      sheet_name: sheet.name,
      message: `ข้ามค่า 0 จำนวน ${outsideZeros} ช่องในวันที่ไม่มีจริงของเดือนนี้ โดยคงค่าของวันที่มีจริงและยอดสรุปตาม Excel เดิม`,
    });
  }
  const result: StockRmFfExcelSheet = {
    ...blankStockRmSheet(period),
    rows,
    excel_sheet_name: sheet.name,
    report_caption: cellText(sheet.getCell("A1")),
    period_caption:
      period.view === "MONTH"
        ? cellText(sheet.getCell("A2"))
        : `สรุปรายปี พ.ศ. ${period.year_be}`,
    source_rows: source.rows.map((row) => row.number),
    skipped_total_rows: source.totalRows,
    skipped_footer_rows: source.footerRows,
    skipped_outside_month_zero_cells: outsideZeros,
    skipped_unmapped_cells: unmapped,
  };
  if (Object.keys(validateStockRmSheet(result)).length > 0) {
    return invalidSheet(
      sheet,
      "INVALID_SHEET",
      "ข้อมูลไม่ผ่านการตรวจสอบโครงสร้าง Stock RM FF",
    );
  }
  return result;
}

async function loadWorkbook(bytes: ArrayBuffer): Promise<Workbook> {
  if (bytes.byteLength === 0 || bytes.byteLength >= maxImportBytes) {
    throw new StockRmFfExcelError(
      "INVALID_FILE",
      "ไฟล์ .xlsx ต้องมีข้อมูลและมีขนาดน้อยกว่า 4 MiB",
    );
  }
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new StockRmFfExcelError(
      "INVALID_FILE",
      "ไม่สามารถอ่านไฟล์ .xlsx ได้ กรุณาตรวจสอบไฟล์ Excel",
    );
  }
  if (workbook.worksheets.length > maxSheets) {
    throw new StockRmFfExcelError(
      "TOO_MANY_SHEETS",
      "รองรับไม่เกิน 15 ชีต (14 ชีตสต็อกและชีตสรุปยอดรับ 1 ชีต)",
    );
  }
  for (const sheet of workbook.worksheets) {
    if (sheet.rowCount > maxSheetRows || sheet.columnCount > maxSheetColumns) {
      invalidSheet(
        sheet,
        "SHEET_TOO_LARGE",
        "ขนาดชีตเกิน 10,000 แถวหรือ 256 คอลัมน์ที่รองรับ",
      );
    }
  }
  return workbook;
}

/**
 * Read one workbook reporting year. Infer the full year from consistent
 * monthly captions; an annual-only workbook needs an explicit full BE year.
 * Invalid cells abort the whole parse. This function never writes to a DB.
 */
export async function parseStockRmFfReportWorkbookExcel(
  bytes: ArrayBuffer,
  explicitReportYearBe?: number,
): Promise<StockRmFfExcelWorkbookImport> {
  if (
    explicitReportYearBe !== undefined &&
    !isStockRmYear(explicitReportYearBe)
  ) {
    throw new StockRmFfExcelError(
      "INVALID_REPORT_YEAR",
      "ปีรายงาน พ.ศ. ต้องเป็นปีเต็มที่ถูกต้อง",
    );
  }
  const workbook = await loadWorkbook(bytes);
  let reportYearBe = explicitReportYearBe;
  for (const sheet of workbook.worksheets) {
    const month = STOCK_RM_MONTH_SHEETS.find(
      ({ sheet_name }) => sheet_name === sheet.name.trim(),
    );
    if (!month) continue;
    const year = readMonthlyYear(sheet, month.label);
    if (reportYearBe !== undefined && year !== reportYearBe) {
      invalidCell(
        sheet.getCell("A2"),
        "REPORT_YEAR_MISMATCH",
        `ปีรายงานไม่ตรงกับปี พ.ศ. ${reportYearBe} ของไฟล์`,
      );
    }
    reportYearBe = year;
  }
  if (reportYearBe === undefined) {
    throw new StockRmFfExcelError(
      "REPORT_YEAR_REQUIRED",
      "ไม่พบปีเต็มจากชีตรายเดือน กรุณาระบุปีรายงาน พ.ศ. สำหรับไฟล์ที่มีเฉพาะชีตรายปี",
    );
  }
  const issues: StockRmFfExcelIssue[] = [];
  const sourceByPeriod = new Map<string, Worksheet>();
  let seenReceipt = false;
  for (const sheet of workbook.worksheets) {
    const name = sheet.name.trim();
    if (receiptNamePattern.test(name)) {
      if (
        seenReceipt ||
        name !== `สรุปยอดรับ FF ${String(reportYearBe).slice(-2)}`
      ) {
        invalidSheet(
          sheet,
          "PERIOD_MISMATCH",
          "ชื่อชีตสรุปยอดรับซ้ำหรือไม่ตรงกับปีรายงาน",
        );
      }
      seenReceipt = true;
      issues.push({
        severity: "warning",
        code: "RECEIPT_REPORT_SKIPPED",
        sheet_name: sheet.name,
        message:
          "ชีตสรุปยอดรับ FF เป็นรายงานแยกต่างหาก ไม่อยู่ในขอบเขตการนำเข้าสต็อก RM FF",
      });
      continue;
    }
    const period = resolveStockRmImportPeriod(reportYearBe, name);
    if (!period) {
      invalidSheet(
        sheet,
        annualNamePattern.test(name) ? "PERIOD_MISMATCH" : "UNSUPPORTED_SHEET",
        "ชื่อชีตไม่อยู่ในงวดของปีรายงานหรือรูปแบบที่รองรับ",
      );
    }
    const key = stockRmPeriodKey(period);
    if (sourceByPeriod.has(key))
      invalidSheet(sheet, "DUPLICATE_SHEET", "พบชีตซ้ำในงวดเดียวกัน");
    sourceByPeriod.set(key, sheet);
  }
  const sheets: StockRmFfExcelSheet[] = [];
  let totalRows = 0;
  for (const period of stockRmImportPeriodsForYear(reportYearBe)) {
    const sheet = sourceByPeriod.get(stockRmPeriodKey(period));
    if (!sheet) continue;
    const parsed = parseSheet(sheet, period, issues);
    if (parsed === null) continue;
    totalRows += parsed.rows.length;
    if (totalRows > maxTotalRows)
      invalidSheet(
        sheet,
        "TOO_MANY_ROWS",
        "จำนวนรายการวัตถุดิบรวมเกิน 10,000 รายการต่อไฟล์",
      );
    sheets.push(parsed);
  }
  if (!sheets.length) {
    throw new StockRmFfExcelError(
      "EMPTY_WORKBOOK",
      "ไม่พบชีตที่มีรายการวัตถุดิบ Stock RM FF",
    );
  }
  return { report_year_be: reportYearBe, sheets, issues };
}
