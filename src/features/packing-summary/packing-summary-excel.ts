import { formatThaiDate } from "@/src/lib/date/thai-date";

import { packingSizeUnit, tonnesPerSizeUnit, type PackingSummary } from "./packing-summary-domain";

const EXCEL_MIME =
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

const COLUMNS = [
  { header: "ลำดับ", width: 10, align: "center" },
  { header: "รายการ", width: 42, align: "left" },
  { header: "ขนาด", width: 12, align: "right" },
  { header: "หน่วยนับ(ขนาด)", width: 16, align: "center" },
  { header: "จำนวน(กระสอบ)", width: 14, align: "right" },
  { header: "จำนวน(ตัน)", width: 14, align: "right" },
  { header: "หน่วย", width: 14, align: "center" },
  { header: "เลขที่เอกสาร", width: 20, align: "left" },
  { header: "วันที่", width: 16, align: "center" },
  // i-Tech fills this column from each item's remark.
  { header: "สูตรปุ๋ย", width: 40, align: "left" },
] as const;

const toNumber = (value: string) => Number(value) || 0;

export function packingSummaryExcelRows(record: PackingSummary) {
  return record.items.map((item, index) => {
    const sizeKg = toNumber(item.sizeKg);
    const quantity = toNumber(item.quantity);
    const sizeUnit = packingSizeUnit(item);
    const tonnes = tonnesPerSizeUnit(sizeUnit);

    return [
      index + 1,
      item.productName.trim(),
      sizeKg > 0 ? sizeKg : "",
      sizeUnit.trim(),
      quantity,
      sizeKg > 0 && tonnes !== null ? Number((sizeKg * quantity * tonnes).toFixed(6)) : "",
      item.unit.trim(),
      record.documentNo,
      formatThaiDate(record.date) || "-",
      item.remark.trim(),
    ];
  });
}

/** Downloads one document using the i-Tech packing summary sheet layout. */
export async function exportPackingSummaryExcel(record: PackingSummary) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(
    record.documentNo.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31) ||
      "เอกสาร-1",
  );

  sheet.columns = COLUMNS.map(({ width }) => ({ width }));
  sheet.addRow(COLUMNS.map(({ header }) => header));
  sheet.addRows(packingSummaryExcelRows(record));

  sheet.eachRow((row, rowNumber) => {
    const isHeader = rowNumber === 1;

    if (isHeader) {
      row.height = 24;
      row.font = { bold: true };
    }

    COLUMNS.forEach(({ align }, index) => {
      const cell = row.getCell(index + 1);

      cell.alignment = {
        vertical: "middle",
        horizontal: isHeader ? "center" : align,
        wrapText: true,
      };
      cell.border = {
        top: { style: "thin" },
        left: { style: "thin" },
        bottom: { style: "thin" },
        right: { style: "thin" },
      };
      if (!isHeader && [2, 4, 5].includes(index)) {
        cell.numFmt = "#,##0.######";
      }
    });
  });

  sheet.autoFilter = "A1:J1";
  sheet.views = [{ state: "frozen", ySplit: 1 }];

  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([new Uint8Array(bytes as ArrayBuffer)], { type: EXCEL_MIME }),
  );
  const link = document.createElement("a");

  link.href = url;
  link.download = `${
    record.documentNo.replace(/[\\/:*?"<>|]/g, "-").replace(/\s+/g, "_") ||
    "packing_summary"
  }.xlsx`;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
