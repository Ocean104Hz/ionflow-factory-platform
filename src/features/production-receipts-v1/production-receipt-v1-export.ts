import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { ReceiptDocumentV1 } from "./production-receipt-v1-types";

export const productionReceiptV1Export: HistoryExport<ReceiptDocumentV1> = {
  fileName: "Production-Receipt",
  documentNo: (row) => row.documentNumber,
  exportRows: (document) => documentRows(
    {
      "เลขที่เอกสาร": document.documentNumber,
      "วันที่": formatThaiDate(document.documentDate),
      "สถานที่": document.location,
      "ใบสั่งผลิต": document.productionOrderNumber,
      "เจ้าหน้าที่คลัง": document.warehouseOfficer,
      "ผู้ตรวจสอบ": document.inspector,
      "หมายเหตุเอกสาร": document.note,
    },
    [
      ...document.p1Items.map((item) => ({ item, group: "P1" })),
      ...document.p2Items.map((item) => ({ item, group: "P2" })),
      ...document.moldingItems.map((item) => ({ item, group: "ปั้นเม็ด" })),
    ],
    ({ item, group }, index) => ({
      "ลำดับ": index + 1,
      "กลุ่ม": group,
      "รายการ": item.name,
      "ขนาด (กก.)": excelNumber(item.sizeKg),
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "Lot": item.lot,
      "หมายเหตุ": item.note,
    }),
  ),
};
