import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { SavedReceivingDocument } from "./receiving-mock-store";

export const receivingExport: HistoryExport<SavedReceivingDocument> = {
  fileName: "Raw-Material-Receiving",
  documentNo: (row) => row.header.documentNo,
  exportRows: ({ header, items, note }) => documentRows(
    {
      "เลขที่ใบรับ": header.documentNo,
      "วันที่รับเข้า": formatThaiDate(header.receiveDate),
      "สถานที่": header.location,
      "ผู้จำหน่าย": header.supplierName,
      "รหัสผู้จำหน่าย": header.supplierCode,
      "รหัสคลัง": header.warehouseCode,
      "เลข PO": header.poNo,
      "เลข PR": header.prNo,
      "เลขที่เอกสารผู้จำหน่าย": header.vendorDocumentNo,
      "หมายเหตุ": note,
    },
    items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสวัตถุดิบ": item.materialCode,
      "รายการ": item.description,
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "ราคาต่อหน่วย": excelNumber(item.unitPrice),
    }),
  ),
};
