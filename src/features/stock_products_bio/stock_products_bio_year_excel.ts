import type { SourceCell, StockRow } from "./stock_products_bio_domain";
import { THAI_MONTHS_SHORT, YEAR_AMOUNT_FIELDS, YEAR_LABELS, type MonthSummary } from "./stock_products_bio_year";

function value(cell: SourceCell): number | string {
  if (cell.error !== undefined) return "ตรวจสอบ";
  const raw = cell.text.trim();
  return /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : raw;
}

// Builds the workbook in the browser from exactly what the page shows (same filters).
export async function downloadBioYearExcel(input: { yearLabel: string; months: readonly MonthSummary[]; products: readonly StockRow[] }): Promise<void> {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const monthSheet = workbook.addWorksheet("สรุปรายเดือน");
  monthSheet.addRow(["เดือน", "รายการสินค้า", "ยอด", ...YEAR_AMOUNT_FIELDS.slice(1, -1).map(key => YEAR_LABELS[key]), "คงเหลือ"]);
  for (const month of input.months) monthSheet.addRow([THAI_MONTHS_SHORT[month.month - 1], month.count, ...YEAR_AMOUNT_FIELDS.map(key => value(month.summary[key]))]);
  const productSheet = workbook.addWorksheet("สรุปรายสินค้า");
  productSheet.addRow(["BU", "รหัส", "รายละเอียด", "หน่วย", ...YEAR_AMOUNT_FIELDS.map(key => YEAR_LABELS[key])]);
  for (const row of input.products) productSheet.addRow([row.item.group.text, row.item.code.text, row.item.name.text, row.item.unit.text, ...YEAR_AMOUNT_FIELDS.map(key => value(row.summary[key]))]);
  for (const sheet of [monthSheet, productSheet]) { sheet.getRow(1).font = { bold: true }; sheet.columns.forEach(column => { column.width = 16; }); }
  productSheet.getColumn(3).width = 48;
  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(new Blob([new Uint8Array(bytes as ArrayBuffer)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const link = document.createElement("a");
  link.href = url; link.download = `stock-bio-year-${input.yearLabel}.xlsx`; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
