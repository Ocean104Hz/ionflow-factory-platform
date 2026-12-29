import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { summarizeReport, type MixingReport } from "./mixing-domain";

export const mixingExport: HistoryExport<MixingReport> = {
  fileName: "Powder-Mixing",
  documentNo: (row) => row.doc_no,
  exportRows: (report) => documentRows(
    {
      "เลขที่เอกสาร": report.doc_no,
      "วันที่รายงาน": formatThaiDate(report.report_date),
      "สูตร / ผลิตภัณฑ์": report.fertilizer,
      "Lot No.": report.lot_no,
      "กะ": report.shift,
      "สถานที่ผสม": report.location,
      "จำนวนรอบผสม": report.mix_rounds.length,
      "สรุปผลตรวจ": summarizeReport(report).label,
      "ผู้ตรวจสอบ": report.inspector,
      "ผู้ผลิต": report.production,
      "ฝ่าย QA": report.factory_qa,
    },
    report.materials,
    (item, index) => ({
      "ลำดับ": index + 1,
      "รหัสวัตถุดิบ": item.material_code,
      "ชื่อวัตถุดิบ": item.material_name,
      "Lot วัตถุดิบ": item.lot_no,
      "ปริมาณ": excelNumber(item.order_qty),
      "หน่วย": item.unit,
    }),
  ),
};
