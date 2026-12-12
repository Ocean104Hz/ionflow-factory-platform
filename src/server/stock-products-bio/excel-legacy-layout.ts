import { STOCK_SHEET, SO_SHEETS, hasSource, isSoSheet, mapStockRow, mapSoRow, type SourceCell, type PreviewWorkbook, type PreviewSheet } from "../../features/stock_products_bio/stock_products_bio_domain.ts";

export const stockHeaders = { A4:"ลำดับ",B4:"BU",C4:"รหัส",D4:"รายละเอียด",E4:"หน่วย",F4:"ยอด",G4:"รับ",I4:"จ่าย",M4:"ชำรุด",N4:"คงเหลือ",O4:"ตรวจนับ",P4:"ผลต่าง",Q4:"หมายเหตุ",G5:"เข้า",H5:"คืน",I5:"ลูกค้า",J5:"ส่งเสริม",K5:"ออฟฟิศ",L5:"อื่น ๆ",J6:"การขาย",K6:"ตัวอย่าง",T4:"รับเข้า",U4:"รับคืน",V4:"ลูกค้า",W4:"ส่งเสริม",X4:"ออฟฟิศ",Y4:"อื่น ๆ",Z4:"ชำรุด" };
export const soHeaders = { A1:"ว/ด/ป",B1:"ชื่อลูกค้า",C1:"เลขที่ SO",E3:"รายละเอียดรายการ",F3:"จำนวน",H2:"ต้นทุนสินค้า",I2:"ต้นทุนสินค้า",J2:"ราคา",K2:"ต้นทุน",L2:"ค่าบรรจุ",M2:"ต้นทุนค่าบรรจุ",N2:"จำนวนตัน" };

export const BIO_MAX_ROWS = 2000;
export function verifyBioHeaders(name: string, read: (address: string) => SourceCell): void {
  const normalize = (text: string) => text.replace(/\s+/g, "");
  const stock = name === STOCK_SHEET;
  for (const [address, expected] of Object.entries(stock ? stockHeaders : soHeaders)) {
    if (normalize(read(address).text) !== normalize(expected)) throw new Error(`HEADER_MISMATCH:${name}:${address}`);
  }
  if (!stock && !["หน่วย", "หน่วยนับ"].includes(normalize(read("G3").text))) throw new Error(`HEADER_MISMATCH:${name}:G3`);
}

export type BioLegacySheet = {
  name: string;
  cells: Iterable<{ row: number; column: number; cell: SourceCell }>;
};

// Sparse meaningful cells only. Formatting-only extent must not discard real rows.
export function mapLegacyBioWorkbook(fileName: string, sources: readonly BioLegacySheet[]): PreviewWorkbook {
  const required = [STOCK_SHEET, ...SO_SHEETS];
  if (sources.length !== required.length || new Set(sources.map(s => s.name)).size !== required.length || required.some(name => !sources.some(s => s.name === name))) throw new Error("SHEET_LAYOUT_MISMATCH");
  const sheets: PreviewSheet[] = [];
  for (const name of required) {
    const source = sources.find(s => s.name === name);
    if (!source) throw new Error("SHEET_LAYOUT_MISMATCH");
    const stock = name === STOCK_SHEET;
    const width = stock ? 236 : 14;
    const first = stock ? 7 : 4;
    const byRow = new Map<number, Map<number, SourceCell>>();
    for (const { row, column, cell } of source.cells) {
      if (!hasSource(cell)) continue;
      if (!Number.isSafeInteger(row) || !Number.isSafeInteger(column) || row < 1 || column < 1 || row > BIO_MAX_ROWS || column > width) throw new Error(`SHEET_SIZE_UNSUPPORTED:${name}`);
      let record = byRow.get(row);
      if (!record) { record = new Map(); byRow.set(row, record); }
      if (record.has(column)) throw new Error("DUPLICATE_CELL");
      record.set(column, cell);
    }
    const read = (r: number, c: number): SourceCell => byRow.get(r)?.get(c) ?? { text: "" };
    verifyBioHeaders(name, address => {
      const m = /^([A-Z]+)([1-9][0-9]*)$/.exec(address);
      if (!m) throw new Error("INVALID_CELL_ADDRESS");
      const column = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0);
      return read(Number(m[2]), column);
    });
    const headers = Array.from({ length: first - 1 }, (_, i) => Array.from({ length: width }, (_, j) => read(i + 1, j + 1)));
    const rows: PreviewSheet["rows"] = [];
    for (const r of [...byRow.keys()].sort((a,b) => a - b)) {
      if (r < first) continue;
      const cell = (c: number) => read(r,c);
      if (stock) rows.push(mapStockRow(r, cell));
      else if (isSoSheet(name)) rows.push(mapSoRow(name, r, cell));
    }
    sheets.push({ name, headers, rows });
  }
  return { fileName, sheets };
}

// Normalize without using formatted numeric strings (which may hide zero or round values).
// Keep original formatted dates in the SO date field; never infer a date from a filename.
export function legacySourceCell(value: unknown, dateField = false): SourceCell {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return { text: "" };
  const cell = value as Record<string, unknown>;
  const formula = typeof cell.f === "string" && cell.f.length ? cell.f : undefined;
  const result = cell.v;
  const output: SourceCell = { text: "" };
  if (formula !== undefined) output.formula = formula;
  if (cell.t === "e") {
    output.error = typeof cell.w === "string" && cell.w.startsWith("#") ? cell.w : "EXCEL_CELL_ERROR";
    output.text = output.error;
  } else if (typeof result === "string" || typeof result === "boolean") {
    output.text = String(result);
  } else if (typeof result === "number") {
    if (!Number.isFinite(result)) output.error = "EXCEL_CELL_ERROR";
    else output.text = dateField && typeof cell.w === "string" && cell.w !== "" ? cell.w : String(result);
  } else if (formula !== undefined) {
    output.error = "FORMULA_CACHE_MISSING";
  } else if (result !== undefined && result !== null) {
    output.error = "UNSUPPORTED_CELL_VALUE";
  }
  if (formula === undefined && typeof cell.F === "string") output.error = "FORMULA_UNRESOLVED";
  return output;
}
