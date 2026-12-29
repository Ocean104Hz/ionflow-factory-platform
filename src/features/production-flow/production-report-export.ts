import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { ProductionFormulaSheet, ProductionReport } from "./production-flow-domain";

/** The product name is kept on the production order's formula sheet, not on the report. */
export const productionReportExport = (sheets: readonly ProductionFormulaSheet[]): HistoryExport<ProductionReport> => ({
  fileName: "Production-Report",
  documentNo: (row) => row.documentNumber,
  exportRows: (report) => {
    const source = sheets.find((sheet) => sheet.id === report.formulaSheetId)?.lines.find((line) => line.orderLineId === report.orderLineId);
    return documentRows(
      {
        "เลขที่เอกสาร": report.documentNumber,
        "วันที่": formatThaiDate(report.reportDate),
        "รหัสสินค้า": source?.productCode,
        "สินค้า": source?.productName,
        "กะ": report.shift,
        "สายการผลิต": report.productionLine,
        "ยอดผลิตดี": excelNumber(report.goodQuantity),
        "ของเสีย": excelNumber(report.wasteQuantity),
        "หน่วย": report.unit,
        "ผู้ปฏิบัติงาน": report.operator,
        "สถานะ": report.status === "RECORDED" ? "บันทึกรายงานแล้ว" : "แบบร่าง",
        "หมายเหตุ": report.note,
      },
      report.materials,
      (item, index) => ({
        "ลำดับ": index + 1,
        "รหัสวัตถุดิบ": item.code,
        "รายการวัตถุดิบ": item.name,
        "ปริมาณตามสูตร": excelNumber(item.quantity),
        "ปริมาณใช้จริง": excelNumber(item.actualQuantity),
        "หน่วยวัตถุดิบ": item.unit,
      }),
    );
  },
});
