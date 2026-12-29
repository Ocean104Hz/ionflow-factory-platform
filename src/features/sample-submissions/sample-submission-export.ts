import { documentRows, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { resultLabel, type SampleSubmission } from "./sample-submission-domain";

export const sampleSubmissionExport: HistoryExport<SampleSubmission> = {
  fileName: "Sample-Submission",
  documentNo: (row) => row.doc_no,
  exportRows: (document) => documentRows(
    { "เลขที่เอกสาร": document.doc_no, "วันที่": formatThaiDate(document.doc_date) },
    document.rows,
    (row, index) => ({
      "ลำดับ": index + 1,
      "วันที่ส่ง": formatThaiDate(row.sent_date),
      "ชื่อตัวอย่าง": row.product_name,
      "Lot": row.lot_no,
      "วันที่เก็บตัวอย่าง": formatThaiDate(row.sample_date),
      "ผู้นำส่ง": row.deliverer_name,
      "ผู้รับวิเคราะห์": row.analysis_receiver,
      "ผู้ส่งผล": row.analysis_result_sender,
      "ผลวิเคราะห์": resultLabel(row.analysis_result_status),
      "ผู้รับผล": row.analysis_result_receiver,
      "หมายเหตุ": row.remark,
    }),
  ),
};
