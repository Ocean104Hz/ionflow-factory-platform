import { todayInBangkok } from "@/src/lib/date/thai-date";

export type HistoryExportValue = string | number | null | undefined;
/** One Excel row: column heading to value. A document with several items gives one row per item. */
export type HistoryExportRow = Record<string, HistoryExportValue>;

/** Amounts are kept as text in the documents; plain decimals become numbers so Excel can add them up. */
export function excelNumber(value: string | number | null | undefined): string | number {
  if (typeof value === "number") return Number.isFinite(value) ? value : "";
  const text = (value ?? "").trim();
  const plain = text.replace(/^(-?\d{1,3})((?:,\d{3})+)(?=\.|$)/, (match) => match.replace(/,/g, ""));
  // Excel keeps 15 digits: a longer amount stays text rather than being rounded.
  return /^-?\d+(?:\.\d+)?$/.test(plain) && plain.replace(/\D/g, "").length <= 15 ? Number(plain) : text;
}

/** The document fields repeat on every item row. A document without items still gets one row. */
export function documentRows<T>(
  head: HistoryExportRow,
  items: readonly T[],
  row: (item: T, index: number) => HistoryExportRow,
): HistoryExportRow[] {
  return items.length ? items.map((item, index) => ({ ...head, ...row(item, index) })) : [head];
}

/** Headings of all rows in the order they first appear, then the values under them. */
export function historySheet(rows: readonly HistoryExportRow[]): { headings: string[]; values: (string | number)[][] } {
  const headings = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return { headings, values: rows.map((row) => headings.map((heading) => row[heading] ?? "")) };
}

export function historyFileName(name: string, documentNo?: string) {
  const safe = `${name}-${documentNo?.trim() || todayInBangkok()}`.replace(/[\\/:*?"<>|\s]+/g, "_");
  return `${safe}.xlsx`;
}

export async function downloadHistoryExcel(fileName: string, rows: readonly HistoryExportRow[]) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("ข้อมูล", { views: [{ state: "frozen", ySplit: 1 }] });
  const { headings, values } = historySheet(rows);
  sheet.addRow(headings).font = { bold: true };
  sheet.addRows(values);
  headings.forEach((heading, index) => {
    const longest = Math.max(heading.length, ...values.map((row) => String(row[index]).length));
    sheet.getColumn(index + 1).width = Math.min(50, Math.max(10, longest + 2));
  });
  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
  );
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** What a history page exports; the table gets it together with the rows that pass the filters. */
export type HistoryExport<T> = {
  /** Start of the Excel file name. */
  fileName: string;
  /** Document number: names the checkbox, and the file when one document is exported. */
  documentNo: (row: T) => string | null | undefined;
  exportRows: (row: T) => HistoryExportRow[];
};
