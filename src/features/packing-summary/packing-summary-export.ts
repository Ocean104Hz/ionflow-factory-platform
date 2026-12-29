import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { packingSizeUnit, type PackingSummary } from "./packing-summary-domain";

export const packingSummaryExport: HistoryExport<PackingSummary> = {
  fileName: "Packing-Summary",
  documentNo: (record) => record.documentNo,
  exportRows: (record) => documentRows(
    {
      "เลขที่เอกสาร": record.documentNo,
      "วันที่": formatThaiDate(record.date),
      "สถานที่": record.location,
    },
    record.items,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รายการสินค้า": item.productName,
      "ขนาด": excelNumber(item.sizeKg),
      "หน่วยนับ(ขนาด)": packingSizeUnit(item),
      "จำนวน": excelNumber(item.quantity),
      "หน่วย": item.unit,
      "หมายเหตุ": item.remark,
    }),
  ),
};
