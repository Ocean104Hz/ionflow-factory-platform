import "server-only";

import { Workbook, type Cell, type Row, type Worksheet } from "exceljs";

import {
  STOCK_MATERIAL_FF_DAILY_FIELDS,
  STOCK_MATERIAL_FF_EXCEL_COLUMNS,
  STOCK_MATERIAL_FF_REPORT_MONTHS,
  STOCK_MATERIAL_FF_SUMMARY_FIELDS,
  blankStockMaterialDaily,
  blankStockMaterialSummary,
  isValidStockMaterialNumber,
  normalizeStockMaterialReportYear,
  resolveStockMaterialReportPeriod,
  stockMaterialExcelDailyColumn,
  stockMaterialReportDateForDay,
  stockMaterialReportPeriodKey,
  stockMaterialReportPeriodsForYear,
  type StockMaterialReportSheet,
  type StockMaterialResolvedReportPeriod,
  type StockMaterialRow,
} from "@/src/features/stock_remaining_materials_ff/stock_remaining_materials_ff_domain";

const columns = STOCK_MATERIAL_FF_EXCEL_COLUMNS;
const maxImportBytes = 4 * 1024 * 1024;
const maxSheetRows = 10_000;
const maxSheets = 13;
const carryoverPattern = /^ยอดยกมา(\d{4})$/;

const thaiMonths = [
  "มกราคม", "กุมภาพันธ์", "มีนาคม", "เมษายน", "พฤษภาคม", "มิถุนายน",
  "กรกฎาคม", "สิงหาคม", "กันยายน", "ตุลาคม", "พฤศจิกายน", "ธันวาคม",
] as const;

const materialHeaders = [
  ["A4", "No."], ["B4", "ประเภท"], ["B5", "วัสดุ"],
  ["C4", "รหัสสินค้า"], ["D4", "รายการบรรจุภัณฑ์"],
  ["E4", "หน่วย"], ["E5", "นับ"], ["F4", "ยกมา"], ["F5", "จำนวน"],
  ["G4", "รับซื้อ"], ["G5", "จำนวน"], ["H5", "ราคาต่อชิ้น"],
  ["I5", "รวมราคา"], ["J4", "รับโอน"], ["J5", "จำนวน"],
  ["K5", "ราคาต่อชิ้น"], ["L5", "รวมราคา"], ["M4", "ยอดรวม"],
  ["M5", "จำนวน"], ["N5", "ราคาต่อชิ้น"], ["O5", "รวมราคา"],
  ["P4", "จ่าย"], ["P5", "ผลิต"], ["Q5", "ชำรุด"],
  ["R5", "โอนBIO"], ["S5", "อื่น ๆ"], ["T4", "รวมจ่าย"],
  ["U4", "คงเหลือ"], ["V4", "หมายเหตุ"], ["W4", "Safety-Stock"],
] as const;

const dailyHeaders = [
  "รับซื้อ", "รับโอน", "ราคาต่อชิ้น", "รวมราคา",
  "ผลิต", "ชำรุด", "โอน", "อื่น ๆ",
] as const;

export type StockRemainingMaterialsFfExcelIssue = {
  severity: "warning";
  code: string;
  message: string;
  sheet_name: string;
  source_row?: number;
  cell?: string;
};

export type StockRemainingMaterialsFfExcelSheet = StockMaterialReportSheet & {
  report_caption: string;
  period_caption: string;
  skipped_total_rows: number;
  skipped_outside_month_zero_cells: number;
};

export type StockRemainingMaterialsFfExcelWorkbookImport = {
  report_year_be: number;
  sheets: StockRemainingMaterialsFfExcelSheet[];
  issues: StockRemainingMaterialsFfExcelIssue[];
};

export class StockRemainingMaterialsFfExcelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly cell?: string,
    public readonly sheet_name?: string,
  ) {
    super(message);
    this.name = "StockRemainingMaterialsFfExcelError";
  }
}

function invalidCell(cell: Cell, code: string, message: string): never {
  throw new StockRemainingMaterialsFfExcelError(
    code,
    `${cell.worksheet.name}!${cell.address}: ${message}`,
    cell.address,
    cell.worksheet.name,
  );
}

// Convert scientific notation to the existing domain's decimal syntax without
// rounding, changing precision, or calculating a stock quantity.
function decimalNumber(value: number): string {
  const text = String(value);
  if (!/[eE]/.test(text)) return text;
  const [mantissa, exponentText] = text.toLowerCase().split("e");
  const negative = mantissa.startsWith("-");
  const [whole, fraction = ""] = mantissa.replace(/^-/, "").split(".");
  const digits = whole + fraction;
  const point = whole.length + Number(exponentText);
  const magnitude = point <= 0
    ? `0.${"0".repeat(-point)}${digits}`
    : point >= digits.length
      ? digits + "0".repeat(point - digits.length)
      : `${digits.slice(0, point)}.${digits.slice(point)}`;
  return negative ? `-${magnitude}` : magnitude;
}

function scalar(value: unknown, cell: Cell): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string" && !value.includes("\0")) return value;
  if (typeof value === "number" && Number.isFinite(value)) {
    return decimalNumber(value);
  }
  return invalidCell(cell, "INVALID_CELL", "ชนิดหรือค่าของเซลล์ไม่ถูกต้อง");
}

/** Read saved formula results only. Never evaluate a formula or external link. */
function cellText(cell: Cell): string {
  if (cell.isMerged && cell.master.address !== cell.address) return "";
  const value = cell.value;
  if (value !== null && typeof value === "object") {
    if ("formula" in value || "sharedFormula" in value) {
      const result = cell.result;
      if (result === null || result === undefined) {
        return invalidCell(cell, "FORMULA_VALUE_MISSING", "สูตรไม่มีผลลัพธ์ที่บันทึกไว้ กรุณาบันทึกไฟล์จาก Excel ก่อนนำเข้า");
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

function numericText(cell: Cell): string {
  const value = cellText(cell).trim();
  if (!isValidStockMaterialNumber(value) || (value !== "" && !Number.isFinite(Number(value)))) {
    return invalidCell(cell, "INVALID_NUMBER", "กรุณาตรวจสอบค่าตัวเลขใน Excel");
  }
  return value;
}

function materialNumber(cell: Cell): number | null {
  const value = numericText(cell);
  if (value === "") return null;
  const number = Number(value);
  if (!Number.isSafeInteger(number) || number < 1) {
    return invalidCell(cell, "INVALID_NO", "ลำดับต้องเป็นจำนวนเต็มบวกหรือเว้นว่าง");
  }
  return number;
}

function normalizedHeader(value: string): string {
  // The source template spells ราคาต่อชิ้น as ราคาต่อชื้น.
  return value.replace(/\s+/g, "").replace(/ราคาต่อชื้น/g, "ราคาต่อชิ้น");
}

function requireHeader(cell: Cell, expected: string): void {
  if (normalizedHeader(cellText(cell)) !== normalizedHeader(expected)) {
    invalidCell(cell, "INVALID_HEADER", `หัวคอลัมน์ต้องเป็น ${expected}`);
  }
}

function validateHeaders(sheet: Worksheet): void {
  requireHeader(sheet.getCell("A1"), "สรุปวัสดุคงเหลือ-โรงงาน");
  for (const [address, expected] of materialHeaders) {
    requireHeader(sheet.getCell(address), expected);
  }
  for (let day = 1; day <= columns.last_day; day += 1) {
    const start = stockMaterialExcelDailyColumn(day, STOCK_MATERIAL_FF_DAILY_FIELDS[0]);
    requireHeader(sheet.getCell(3, start), String(day));
    requireHeader(sheet.getCell(4, start), "รับเข้า");
    requireHeader(sheet.getCell(4, start + 4), "จ่าย");
    for (const [index, field] of STOCK_MATERIAL_FF_DAILY_FIELDS.entries()) {
      requireHeader(sheet.getCell(5, stockMaterialExcelDailyColumn(day, field)), dailyHeaders[index]);
    }
  }
}

type Caption = {
  text: string;
  day: number;
  month: number;
  year: number;
  calendar?: "BE" | "AD";
};

function readCaption(sheet: Worksheet): Caption {
  const cell = sheet.getCell("A2");
  const text = cellText(cell);
  const match = /^ณ\s*วันที่\s*(\d{1,2})\s*([ก-๙]+)\s*(?:(พ\s*\.\s*ศ\s*\.|ค\s*\.\s*ศ\s*\.)\s*)?(\d{4})\s*$/u.exec(text.trim());
  if (!match) return invalidCell(cell, "INVALID_PERIOD_CAPTION", "ไม่พบวัน เดือน ปีของรายงานที่ A2");
  const month = thaiMonths.findIndex((name) => name === match[2]) + 1;
  if (month === 0) return invalidCell(cell, "INVALID_PERIOD_CAPTION", "ชื่อเดือนไม่ถูกต้อง");
  const era = match[3]?.replace(/\s+/g, "");
  const calendar = era === "พ.ศ." ? "BE" : era === "ค.ศ." ? "AD" : undefined;
  return { text, day: Number(match[1]), month, year: Number(match[4]), ...(calendar ? { calendar } : {}) };
}

// Follow the customer-materials import's modern four-digit year convention.
// An explicit calendar or a matching carryover anchor can disambiguate it.
function inferReportYear(sheet: Worksheet, caption: Caption): number {
  const { year, calendar } = caption;
  const era = calendar ?? (year >= 1900 && year <= 2399 ? "AD" : year >= 2443 && year <= 2942 ? "BE" : undefined);
  if (!era) return invalidCell(sheet.getCell("A2"), "AMBIGUOUS_REPORT_YEAR", "กรุณาระบุ พ.ศ. หรือ ค.ศ. ในหัวรายงาน");
  const result = normalizeStockMaterialReportYear(year, era);
  if (result === null) return invalidCell(sheet.getCell("A2"), "INVALID_PERIOD", "ปีรายงานไม่ถูกต้อง");
  return result;
}

function validateCaption(sheet: Worksheet, caption: Caption, period: StockMaterialResolvedReportPeriod): void {
  const yearMatches = caption.calendar
    ? normalizeStockMaterialReportYear(caption.year, caption.calendar) === period.source_year_be
    : caption.year === period.source_year_be || caption.year === period.source_year_be - 543;
  if (!yearMatches || caption.month !== period.month) {
    invalidCell(sheet.getCell("A2"), "PERIOD_MISMATCH", "เดือนหรือปีในหัวรายงานไม่ตรงกับชีต");
  }
  if (stockMaterialReportDateForDay(period, caption.day) === null || (period.kind === "CARRYOVER" && caption.day !== 31)) {
    invalidCell(sheet.getCell("A2"), "INVALID_PERIOD_CAPTION_DAY", "วันที่ในหัวรายงานไม่ถูกต้อง");
  }
}

function isBlankOrZero(text: string): boolean {
  const value = text.trim();
  return value === "" || /^-?0(?:\.0+)?$/.test(value);
}

function hasTotalFormula(row: Row): boolean {
  // Recognize the source's unlabelled subtotal rows by multiple SUM formulas,
  // not merely by a missing material name. Never evaluate those formulas.
  return [7, 21].every((column) => {
    const cell = row.getCell(column);
    const value = cell.value;
    if (value === null || typeof value !== "object" || !("formula" in value || "sharedFormula" in value)) return false;
    return /^SUM\s*\(/i.test(cell.formula?.trim() ?? "");
  });
}

function isFooterCell(cell: Cell): boolean {
  const text = cellText(cell).trim();
  const column = Number(cell.col);
  return (
    ((column === 4 || column === 16) && (/^\.+\s*ผู้(?:จัดทำ|ตรวจสอบ)$/u.test(text) || /^\.+\s*\/\s*\.+\s*\/\s*\.+$/.test(text))) ||
    ((column === 20 || column === 21) && /^SD-P2-06\/Rev\.\d+$/.test(text))
  );
}

type SourceRows = { rows: Row[]; totalRows: number };

function classifyRows(sheet: Worksheet): SourceRows {
  if (sheet.rowCount > maxSheetRows || sheet.columnCount > columns.daily_last) {
    throw new StockRemainingMaterialsFfExcelError("INVALID_FILE", `${sheet.name}: ขนาดชีตเกินขอบเขตที่รองรับ`, undefined, sheet.name);
  }
  const rows: Row[] = [];
  let totalRows = 0;
  let afterGrandTotal = false;
  const rowCount = sheet.rowCount;
  for (let index = columns.first_data_row; index <= rowCount; index += 1) {
    const row = sheet.getRow(index);
    const [no, category, code, name, unit] = [1, 2, 3, 4, 5].map((col) => cellText(row.getCell(col)).trim());
    const otherIdentityBlank = !no && !category && !code && !unit;
    const label = name.toUpperCase();
    if (!afterGrandTotal && otherIdentityBlank && (!name || label === "ST" || label === "GT") && hasTotalFormula(row)) {
      totalRows += 1;
      if (label === "GT") afterGrandTotal = true;
      continue;
    }
    if (name && unit && !afterGrandTotal) {
      rows.push(row);
      continue;
    }
    // Footer labels are only ignored after a recognized GT row. Blank/zero
    // templates are not importable materials and cannot replace saved periods.
    let unexpected: Cell | undefined;
    for (let column = 1; column <= columns.daily_last; column += 1) {
      const cell = row.getCell(column);
      const value = cellText(cell);
      const blank = column <= 5 || column === columns.remark || column === columns.safety_stock
        ? value.trim() === ""
        : isBlankOrZero(value);
      if (!blank && !(afterGrandTotal && isFooterCell(cell))) {
        unexpected = cell;
        break;
      }
    }
    if (unexpected) {
      invalidCell(unexpected, "INVALID_MATERIAL_ROW", afterGrandTotal ? "พบข้อมูลที่ไม่ใช่ท้ายเอกสารหลังแถว GT" : "พบแถวที่ไม่ใช่วัสดุสมบูรณ์หรือแถวรวมที่รู้จัก กรุณาตรวจสอบชื่อวัสดุและหน่วยนับ");
    }
  }
  return { rows, totalRows };
}

function parseRow(row: Row, period: StockMaterialResolvedReportPeriod): { row: StockMaterialRow; outsideZeros: number } {
  const separator = row.getCell(columns.daily_first - 1);
  if (cellText(separator).trim() !== "") {
    invalidCell(separator, "INVALID_COLUMN", "พบข้อมูลในคอลัมน์ X ซึ่งไม่ใช่คอลัมน์ข้อมูลวัสดุ");
  }
  const summary = blankStockMaterialSummary();
  for (const [index, field] of STOCK_MATERIAL_FF_SUMMARY_FIELDS.entries()) {
    summary[field] = numericText(row.getCell(columns.summary_first + index));
  }
  const daily: StockMaterialRow["daily"] = [];
  let outsideZeros = 0;
  for (let day = 1; day <= columns.last_day; day += 1) {
    const date = stockMaterialReportDateForDay(period, day);
    const values = blankStockMaterialDaily();
    for (const field of STOCK_MATERIAL_FF_DAILY_FIELDS) {
      const cell = row.getCell(stockMaterialExcelDailyColumn(day, field));
      const value = numericText(cell);
      if (date === null && value !== "") {
        if (!isBlankOrZero(value)) invalidCell(cell, "DAILY_SOURCE_SLOT_OUTSIDE_MONTH", "พบข้อมูลในวันที่ไม่มีอยู่จริงของเดือน");
        outsideZeros += 1;
      }
      values[field] = value;
    }
    if (date !== null && STOCK_MATERIAL_FF_DAILY_FIELDS.some((field) => values[field] !== "")) {
      daily.push({ date, values });
    }
  }
  return {
    row: {
      item: {
        source_row: row.number,
        no: materialNumber(row.getCell(columns.no)),
        category: nullableText(row.getCell(columns.category)),
        code: nullableText(row.getCell(columns.code)),
        name: cellText(row.getCell(columns.name)),
        unit: nullableText(row.getCell(columns.unit)),
      },
      summary,
      remark: cellText(row.getCell(columns.remark)),
      safety_stock: cellText(row.getCell(columns.safety_stock)),
      daily,
    },
    outsideZeros,
  };
}

async function loadWorkbook(bytes: ArrayBuffer): Promise<Workbook> {
  if (bytes.byteLength === 0 || bytes.byteLength >= maxImportBytes) {
    throw new StockRemainingMaterialsFfExcelError("INVALID_FILE", "ไฟล์ Excel ต้องมีข้อมูลและมีขนาดน้อยกว่า 4 MB");
  }
  const workbook = new Workbook();
  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new StockRemainingMaterialsFfExcelError("INVALID_FILE", "ไม่สามารถอ่านไฟล์ .xlsx ได้");
  }
  if (workbook.worksheets.length > maxSheets) {
    throw new StockRemainingMaterialsFfExcelError("INVALID_FILE", "รองรับไม่เกิน 13 ชีตต่อปีรายงาน");
  }
  return workbook;
}

/** Read one report year. Only populated, valid periods are returned. */
export async function parseStockRemainingMaterialsFfReportWorkbookExcel(
  bytes: ArrayBuffer,
): Promise<StockRemainingMaterialsFfExcelWorkbookImport> {
  const workbook = await loadWorkbook(bytes);
  const issues: StockRemainingMaterialsFfExcelIssue[] = [];
  const seen = new Set<string>();
  const populated = new Map<string, { sheet: Worksheet; source: SourceRows; caption: Caption }>();
  let carryoverYear: number | undefined;
  let seenCarryover = false;
  for (const sheet of workbook.worksheets) {
    const carryover = carryoverPattern.exec(sheet.name);
    const monthly = STOCK_MATERIAL_FF_REPORT_MONTHS.some(({ sheet_name }) => sheet_name === sheet.name);
    if (!carryover && !monthly) {
      throw new StockRemainingMaterialsFfExcelError("UNSUPPORTED_SHEET", `ไม่รองรับชีต ${sheet.name}`, undefined, sheet.name);
    }
    if (seen.has(sheet.name) || (carryover && seenCarryover)) {
      throw new StockRemainingMaterialsFfExcelError("DUPLICATE_SHEET", `พบชีตซ้ำหรือยอดยกมาเกินหนึ่งชีต: ${sheet.name}`, undefined, sheet.name);
    }
    seen.add(sheet.name);
    if (carryover) {
      seenCarryover = true;
      if (!resolveStockMaterialReportPeriod(Number(carryover[1]) + 1, sheet.name)) {
        throw new StockRemainingMaterialsFfExcelError("INVALID_PERIOD", "ปียอดยกมาไม่ถูกต้อง", undefined, sheet.name);
      }
    }
    const source = classifyRows(sheet);
    if (source.rows.length === 0) {
      issues.push({ severity: "warning", code: "EMPTY_SHEET_SKIPPED", sheet_name: sheet.name, message: "ข้ามชีตที่ไม่มีรายการวัสดุ ไม่แทนที่ข้อมูลเดิม" });
      continue;
    }
    validateHeaders(sheet);
    const caption = readCaption(sheet);
    if (carryover) carryoverYear = Number(carryover[1]) + 1;
    populated.set(sheet.name, { sheet, source, caption });
  }
  const candidates = [...populated.values()];
  const anchor = candidates.find(({ caption }) => caption.calendar !== undefined) ?? candidates[0];
  const reportYearBe = carryoverYear ?? (anchor ? inferReportYear(anchor.sheet, anchor.caption) : undefined);
  if (reportYearBe === undefined) {
    throw new StockRemainingMaterialsFfExcelError("EMPTY_WORKBOOK", "ไม่พบชีตที่มีรายการวัสดุคงเหลือ FF ใน Excel");
  }
  const sheets: StockRemainingMaterialsFfExcelSheet[] = [];
  for (const period of stockMaterialReportPeriodsForYear(reportYearBe)) {
    const entry = populated.get(period.sheet_name);
    if (!entry) continue;
    validateCaption(entry.sheet, entry.caption, period);
    const parsed = entry.source.rows.map((row) => parseRow(row, period));
    const outsideZeros = parsed.reduce((sum, row) => sum + row.outsideZeros, 0);
    if (outsideZeros > 0) {
      issues.push({ severity: "warning", code: "OUTSIDE_MONTH_ZERO_SKIPPED", sheet_name: entry.sheet.name, message: `ข้าม ${outsideZeros} ช่องที่เป็นศูนย์ในวันที่ไม่มีอยู่จริงของเดือน` });
    }
    sheets.push({
      id: stockMaterialReportPeriodKey(period),
      period: { report_year_be: reportYearBe, sheet_name: period.sheet_name },
      source_sheet_name: period.sheet_name,
      report_caption: cellText(entry.sheet.getCell("A1")),
      period_caption: entry.caption.text,
      skipped_total_rows: entry.source.totalRows,
      skipped_outside_month_zero_cells: outsideZeros,
      rows: parsed.map(({ row }) => row),
      created_at: "",
      updated_at: "",
    });
  }
  if (sheets.length !== populated.size) {
    throw new StockRemainingMaterialsFfExcelError("PERIOD_MISMATCH", "ปีรายงานหรือชื่อชีตไม่ตรงกัน");
  }
  return { report_year_be: reportYearBe, sheets, issues };
}
