import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { productTypes, type MovementReport } from "./movement-report-domain";

export const movementReportExport: HistoryExport<MovementReport> = {
  fileName: "Finished-Goods-Movement",
  documentNo: (row) => row.documentNumber,
  exportRows: (report) => documentRows(
    {
      "เลขที่เอกสาร": report.documentNumber,
      "วันที่": formatThaiDate(report.date),
      "ประเภทสินค้า": productTypes[report.productType],
      "ผู้จัดทำ": report.preparedBy,
      "ผู้ตรวจสอบ": report.checkedBy,
    },
    report.lines,
    (line, index) => ({
      "ลำดับ": index + 1,
      "กลุ่ม / ลูกค้า": line.group,
      "รหัสสินค้า": line.code,
      "รายการ": line.name,
      "หน่วย": line.unit,
      "ยอดยกมา": excelNumber(line.opening),
      "รับ": excelNumber(line.produced),
      "จ่าย": excelNumber(line.issued),
      "คงเหลือ": excelNumber(line.remaining),
      "หมายเหตุ": line.remark,
    }),
  ),
};
