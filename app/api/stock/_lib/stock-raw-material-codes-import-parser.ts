import "server-only";

import { Workbook, type Cell, type Worksheet } from "exceljs";

import {
  STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET,
  isStockRawMaterialCodeText,
  isStockRawMaterialCodeImportRow,
  type StockRawMaterialCodeImportRow,
  type StockRawMaterialCodeImportIssue,
} from "@/src/features/stock_raw_material_codes/stock_raw_material_codes_domain";

/* ---------------- Constants ---------------- */

const firstDataRow = 4;
const categoryRow = 2;
const headerRow = 3;

const maxSheetRows = 10_000;
const maxImportBytes = 4 * 1024 * 1024;

const columnGroups = [
  { code: 1, name: 2 },
  { code: 3, name: 4 },
  { code: 5, name: 6 },
  { code: 7, name: 8 },
  { code: 9, name: 10 },
  { code: 11, name: 12 },
] as const;

const lastColumn = 12;

/* ---------------- Types ---------------- */

export type StockRawMaterialCodesExcelImport = {
  sheet_name: string;
  rows: StockRawMaterialCodeImportRow[];
  issues: StockRawMaterialCodeImportIssue[];
};

type MaterialColumnGroup = {
  code_column: number;
  name_column: number;
  category_code: string;
  category_name: string;
};

/* ---------------- Errors ---------------- */

export class StockRawMaterialCodesExcelError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly cell?: string,
    public readonly sheet_name?: string,
  ) {
    super(message);
    this.name = "StockRawMaterialCodesExcelError";
  }
}

function invalidCell(
  cell: Cell,
  code: string,
  message: string,
): never {
  throw new StockRawMaterialCodesExcelError(
    code,
    `${cell.worksheet.name}!${cell.address}: ${message}`,
    cell.address,
    cell.worksheet.name,
  );
}

/* ---------------- Cell readers ---------------- */

function cellText(
  cell: Cell,
  allowNumber = false,
): string {
  // Do not treat merged followers as independent values.
  if (
    cell.isMerged &&
    cell.master.address !== cell.address
  ) {
    return "";
  }

  const source = cell.value;
  let value: unknown = source;

  if (source !== null && typeof source === "object") {
    if ("formula" in source || "sharedFormula" in source) {
      value = cell.result;

      if (value === null || value === undefined) {
        return invalidCell(
          cell,
          "FORMULA_VALUE_MISSING",
          "สูตรไม่มีผลลัพธ์ที่บันทึกไว้ กรุณาบันทึกไฟล์จาก Excel ก่อนนำเข้า",
        );
      }
    } else if ("richText" in source) {
      value = source.richText
        .map((part) => part.text)
        .join("");
    }
  }

  if (value === null || value === undefined) {
    return "";
  }

  if (
    allowNumber &&
    typeof value === "number" &&
    Number.isSafeInteger(value)
  ) {
    return String(value);
  }

  if (
    typeof value === "string" &&
    (
      value.trim() === "" ||
      isStockRawMaterialCodeText(value)
    )
  ) {
    return value;
  }

  return invalidCell(
    cell,
    "INVALID_CELL",
    "ชนิดหรือค่าของเซลล์ไม่ถูกต้อง",
  );
}

function requiredText(
  cell: Cell,
  allowNumber = false,
): string {
  const value = cellText(cell, allowNumber);

  if (!isStockRawMaterialCodeText(value)) {
    return invalidCell(
      cell,
      "REQUIRED_CELL",
      "กรุณาระบุข้อมูลให้ครบถ้วน",
    );
  }

  return value;
}

/* ---------------- Worksheet validation ---------------- */

function validateWorksheet(sheet: Worksheet): void {
  if (sheet.rowCount > maxSheetRows) {
    throw new StockRawMaterialCodesExcelError(
      "INVALID_FILE",
      "จำนวนแถวเกินขอบเขตที่ระบบรองรับ",
      undefined,
      sheet.name,
    );
  }

  // Reject additional populated columns instead of
  // silently discarding an unknown worksheet structure.
  sheet.eachRow((row) => {
    row.eachCell((cell, columnNumber) => {
      if (columnNumber <= lastColumn) {
        return;
      }

      if (
        cell.isMerged &&
        cell.master.address !== cell.address
      ) {
        return;
      }

      const value = cell.value;

      if (
        value === null ||
        value === undefined ||
        (
          typeof value === "string" &&
          value.trim() === ""
        )
      ) {
        return;
      }

      invalidCell(
        cell,
        "UNSUPPORTED_COLUMN",
        "พบข้อมูลนอกโครงสร้างคอลัมน์ A:L",
      );
    });
  });
}

/* ---------------- Category headers ---------------- */

function readColumnGroups(
  sheet: Worksheet,
): MaterialColumnGroup[] {
  const groups: MaterialColumnGroup[] = [];

  const categoryNames = new Map<string, string>();

  for (const columns of columnGroups) {
    const categoryCodeCell = sheet.getCell(
      categoryRow,
      columns.code,
    );

    const categoryNameCell = sheet.getCell(
      categoryRow,
      columns.name,
    );

    const codeHeaderCell = sheet.getCell(
      headerRow,
      columns.code,
    );

    if (cellText(codeHeaderCell).trim() !== "Code") {
      return invalidCell(
        codeHeaderCell,
        "INVALID_HEADER",
        "หัวคอลัมน์ต้องเป็น Code",
      );
    }

    // Excel stores category codes as numbers.
    // Convert them to strings for the database contract.
    const categoryCode = requiredText(
      categoryCodeCell,
      true,
    );

    const categoryName = requiredText(
      categoryNameCell,
    );

    const previousName = categoryNames.get(categoryCode);

    if (
      previousName !== undefined &&
      previousName !== categoryName
    ) {
      return invalidCell(
        categoryNameCell,
        "CATEGORY_NAME_CONFLICT",
        `รหัสกลุ่ม ${categoryCode} มีชื่อกลุ่มไม่ตรงกัน`,
      );
    }

    categoryNames.set(categoryCode, categoryName);

    groups.push({
      code_column: columns.code,
      name_column: columns.name,
      category_code: categoryCode,
      category_name: categoryName,
    });
  }

  return groups;
}

/* ---------------- Material rows ---------------- */

function readMaterialRows(
  sheet: Worksheet,
  groups: readonly MaterialColumnGroup[],
): StockRawMaterialCodeImportRow[] {
  const rows: StockRawMaterialCodeImportRow[] = [];

  const seenCodes = new Map<string, string>();

  for (const group of groups) {
    for (
      let sourceRow = firstDataRow;
      sourceRow <= sheet.rowCount;
      sourceRow += 1
    ) {
      const codeCell = sheet.getCell(
        sourceRow,
        group.code_column,
      );

      const nameCell = sheet.getCell(
        sourceRow,
        group.name_column,
      );

      const code = cellText(codeCell);
      const name = cellText(nameCell);

      const hasCode = code.trim() !== "";
      const hasName = name.trim() !== "";

      // Blank rows separate material subgroups.
      // Continue reading the remaining rows.
      if (!hasCode && !hasName) {
        continue;
      }

      if (!hasCode) {
        return invalidCell(
          codeCell,
          "MATERIAL_CODE_REQUIRED",
          "ไม่พบรหัสวัตถุดิบ",
        );
      }

      if (!hasName) {
        return invalidCell(
          nameCell,
          "MATERIAL_NAME_REQUIRED",
          "ไม่พบชื่อวัตถุดิบ",
        );
      }

      // Only import RM codes from the current template.
      if (!/^RM-\d+$/.test(code)) {
        return invalidCell(
          codeCell,
          "INVALID_MATERIAL_CODE",
          "รหัสวัตถุดิบต้องขึ้นต้นด้วย RM- ตามด้วยตัวเลข",
        );
      }

      const previousCell = seenCodes.get(code);

      if (previousCell !== undefined) {
        return invalidCell(
          codeCell,
          "DUPLICATE_MATERIAL_CODE",
          `พบรหัส ${code} ซ้ำกับเซลล์ ${previousCell}`,
        );
      }

      const material: StockRawMaterialCodeImportRow = {
        code,
        name,
        category_code: group.category_code,
        category_name: group.category_name,
        source_row: sourceRow,
        sheet_name: sheet.name,
      };

      if (!isStockRawMaterialCodeImportRow(material)) {
        return invalidCell(
          codeCell,
          "INVALID_IMPORT_ROW",
          "โครงสร้างข้อมูลวัตถุดิบไม่ถูกต้อง",
        );
      }

      seenCodes.set(code, codeCell.address);

      rows.push(material);
    }
  }

  if (rows.length === 0) {
    throw new StockRawMaterialCodesExcelError(
      "EMPTY_SHEET",
      "ไม่พบรายการรหัสวัตถุดิบใน Excel",
      undefined,
      sheet.name,
    );
  }

  return rows;
}

/* ---------------- Workbook loading ---------------- */

async function loadWorkbook(
  bytes: ArrayBuffer,
): Promise<Workbook> {
  if (
    bytes.byteLength === 0 ||
    bytes.byteLength >= maxImportBytes
  ) {
    throw new StockRawMaterialCodesExcelError(
      "INVALID_FILE",
      "ไฟล์ต้องไม่ว่างและมีขนาดต่ำกว่า 4 MiB",
    );
  }

  const workbook = new Workbook();

  try {
    await workbook.xlsx.load(bytes);
  } catch {
    throw new StockRawMaterialCodesExcelError(
      "INVALID_FILE",
      "ไม่สามารถอ่านไฟล์ Excel .xlsx ได้",
    );
  }

  return workbook;
}

/* ---------------- Public Excel parser ---------------- */

export async function parseStockRawMaterialCodesExcel(
  bytes: ArrayBuffer,
): Promise<StockRawMaterialCodesExcelImport> {
  const workbook = await loadWorkbook(bytes);

  const sheetName =
    STOCK_RAW_MATERIAL_CODES_INITIAL_SHEET;

  const sheet = workbook.getWorksheet(sheetName);

  if (!sheet || sheet.name !== sheetName) {
    throw new StockRawMaterialCodesExcelError(
      "SHEET_NOT_FOUND",
      `ไม่พบชีต ${sheetName} ในไฟล์ Excel`,
      undefined,
      sheetName,
    );
  }

  validateWorksheet(sheet);

  const groups = readColumnGroups(sheet);

  const rows = readMaterialRows(sheet, groups);

  return {
    sheet_name: sheet.name,
    rows,
    issues: [],
  };
}