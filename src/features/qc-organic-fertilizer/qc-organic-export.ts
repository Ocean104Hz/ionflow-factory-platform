import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { profiles, type OrganicReport } from "./qc-organic-domain";

export const qcOrganicExport: HistoryExport<OrganicReport> = {
  fileName: "QC-Organic-Fertilizer",
  documentNo: (row) => row.doc_no,
  exportRows: (report) => documentRows(
    {
      "เลขที่เอกสาร": report.doc_no,
      "วันที่ตรวจสอบ": formatThaiDate(report.date),
      "โรงงาน": profiles[report.profile].name,
      "สถานที่": report.location,
      "Line": report.line,
      "ผู้ตรวจสอบคุณภาพ": report.inspector,
      "หมายเหตุ": report.remark,
    },
    report.fertilizer,
    (formula, index) => ({
      "ลำดับ": index + 1,
      "สูตรปุ๋ย": formula.name,
      "Lot": formula.lot,
      "ตั้งแต่เวลา": formula.from_time,
      "ถึงเวลา": formula.to_time,
      "ปริมาณรวม": excelNumber(formula.volume_sum),
    }),
  ),
};
