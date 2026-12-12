import "server-only";
import { previewBioLegacyExcel } from "./excel-legacy-reader";
import { verifyBioHeaders } from "./excel-legacy-layout";
import { Workbook, type Cell } from "exceljs";
import { STOCK_SHEET, SO_SHEETS, hasSource, isSoSheet, mapStockRow, mapSoRow, type SourceCell, type PreviewSheet, type PreviewWorkbook } from "../../features/stock_products_bio/stock_products_bio_domain";

const MAX_FILE = 4 * 1024 * 1024;
const MAX_ROWS = 2000;
function sourceCell(cell: Cell): SourceCell {
  // Do not evaluate formulas; ExcelJS exposes cached result via cell.text.
  const value = cell.value;
  if (value && typeof value === "object" && "error" in value) return {text:cell.text, error:String(value.error)};
  if (value && typeof value === "object" && ("formula" in value || "sharedFormula" in value)) {
    const result = cell.result;
    const output: SourceCell = {text: result === undefined || result === null ? "" : cell.text, formula:cell.formula};
    if (result === undefined || result === null) output.error = "FORMULA_CACHE_MISSING";
    if (result && typeof result === "object" && "error" in result) output.error = String(result.error);
    return output;
  }
  return {text:cell.text};
}
export async function previewBioExcel(file: File): Promise<PreviewWorkbook> {
  if (!/\.(xls|xlsx)$/i.test(file.name) || file.size === 0 || file.size > MAX_FILE) throw new Error("XLSX_REQUIRED");
  const bytes = await file.arrayBuffer();
  if (/\.xls$/i.test(file.name)) return previewBioLegacyExcel(file.name, bytes);
  const wb = new Workbook();
  await wb.xlsx.load(bytes);
  const required = [STOCK_SHEET, ...SO_SHEETS];
  if (wb.worksheets.length !== required.length || required.some(name=>!wb.getWorksheet(name))) throw new Error("SHEET_LAYOUT_MISMATCH");
  const sheets: PreviewSheet[] = [];
  for (const name of required) {
    const sheet = wb.getWorksheet(name);
    if (!sheet) throw new Error("SHEET_LAYOUT_MISMATCH");
    const stock = name === STOCK_SHEET;
    verifyBioHeaders(name, address => sourceCell(sheet.getCell(address)));
    const width = stock ? 236 : 14;
    const first = stock ? 7 : 4;
    if (sheet.rowCount > MAX_ROWS || sheet.columnCount > width) throw new Error("SHEET_SIZE_UNSUPPORTED");
    const headers = Array.from({length:first-1}, (_,i)=>Array.from({length:width}, (_,j)=>sourceCell(sheet.getRow(i+1).getCell(j+1))));
    const rows: PreviewSheet["rows"] = [];
    for (let r=first;r<=sheet.rowCount;r++) {
      const source = sheet.getRow(r);
      const cells = Array.from({length:width},(_,i)=>sourceCell(source.getCell(i+1)));
      if (!cells.some(hasSource)) continue;
      // Intentionally retain total/footer/incomplete rows for human review.
      // No guessed row exclusions, date corrections, or inherited BU values.
      const cell=(column:number):SourceCell=>cells[column-1] ?? {text:""};
      if (stock) rows.push(mapStockRow(r,cell));
      else if (isSoSheet(name)) rows.push(mapSoRow(name,r,cell));
    }
    sheets.push({name,headers,rows});
  }
  return {fileName:file.name,sheets};
}
