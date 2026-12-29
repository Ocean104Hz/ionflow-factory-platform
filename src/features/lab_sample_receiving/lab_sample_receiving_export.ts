import { documentRows, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { LabSampleReceivingSheet } from "./lab_sample_receiving_domain";

export const labSampleReceivingExport: HistoryExport<LabSampleReceivingSheet> = {
  fileName: "Lab-Sample-Receiving",
  documentNo: (sheet) => sheet.doc_no,
  exportRows: (sheet) => documentRows(
    { "เลขที่เอกสาร": sheet.doc_no, "วันที่เอกสาร": formatThaiDate(sheet.doc_date) },
    sheet.rows,
    (row, index) => ({
      "ลำดับ": index + 1,
      "เลขที่คำขอ": row.request_no,
      "รหัสตัวอย่าง": row.sample_code,
      "ชื่อตัวอย่าง": row.sample_name,
      "Lot No.": row.lot_no,
      "วันที่ Lot": formatThaiDate(row.lot_date),
      "ลักษณะตัวอย่าง": row.sample_characteristics,
      "รายการวิเคราะห์": row.analysis_request,
      "วันที่ส่ง": formatThaiDate(row.sent_date),
      "เวลาที่ส่ง": row.sent_time,
      "ผู้ส่ง": row.sender_name,
      "ผู้รับ": row.received_by,
      "วันที่รับ": formatThaiDate(row.received_date),
      "หมายเหตุ": row.remark,
    }),
  ),
};
