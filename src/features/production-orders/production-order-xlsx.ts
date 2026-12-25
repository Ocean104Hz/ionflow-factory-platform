import type { ProductionOrder } from "@/src/lib/mock-data";

type Cell = string | number | null;

const bangkokDateFormatter = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Bangkok",
  calendar: "gregory",
  numberingSystem: "latn",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

function toBangkokDate(value: string): string | null {
  if (!value) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return null;
  const parts = bangkokDateFormatter.formatToParts(parsed);
  return ["year", "month", "day"]
    .map((type) => parts.find((part) => part.type === type)?.value ?? "")
    .join("-");
}

async function downloadXlsx(
  sheetName: string,
  documentNumber: string,
  rows: Cell[][],
) {
  const { default: ExcelJS } = await import("exceljs");
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet(sheetName);
  sheet.addRows(rows);
  sheet.getRow(1).font = { bold: true };
  [28, 48, 20, 18, 28, 38].forEach((width, index) => {
    sheet.getColumn(index + 1).width = width;
  });

  const bytes = await workbook.xlsx.writeBuffer();
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const link = document.createElement("a");
  try {
    link.href = url;
    const safeNumber = documentNumber.replace(/[\\/:*?"<>|]/g, "_");
    link.download = `${sheetName}_${safeNumber}.xlsx`;
    document.body.appendChild(link);
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}

export function exportProductionOrderXlsx(order: ProductionOrder) {
  const totalQuantity = order.items.reduce((sum, item) => sum + item.quantity, 0);
  return downloadXlsx("คำสั่งการผลิต", order.number || order.id, [
    ["รายการ", "ข้อมูล"],
    ["เลขที่คำสั่งการผลิต", order.number],
    ["เลขที่ใบสั่งขาย", order.salesOrder || null],
    ["วันที่เอกสาร", toBangkokDate(order.date)],
    ["วันที่ขอรับสินค้า", toBangkokDate(order.pickup)],
    ["ลูกค้า", order.customer],
    ["จำนวนรายการ", order.items.length],
    ["จำนวนรวม", totalQuantity],
    ["สถานะวัตถุดิบ", order.material],
    ["สถานะการผลิต", order.production],
  ]);
}

export function reportXlsxError(error: unknown) {
  window.alert(
    error instanceof Error ? error.message : "ส่งออก Excel ไม่สำเร็จ",
  );
}