import { excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { selectedAnalysis, type SubmissionLog } from "./submission_log_domain";

export const submissionLogExport: HistoryExport<SubmissionLog> = {
  fileName: "Sample-Submission-Log",
  documentNo: (row) => row.doc_no,
  exportRows: (row) => [{
    "เลขที่เอกสาร": row.doc_no,
    "วันที่คำขอ": formatThaiDate(row.sender_sign.signed_date),
    "ผู้ยื่นคำขอ": row.requester_name,
    "ที่อยู่": row.requester_address,
    "โทรศัพท์": row.requester_phone,
    "อีเมล": row.requester_email,
    "รหัสตัวอย่าง": row.sample_code,
    "ชื่อตัวอย่าง": row.sample_name,
    "ลักษณะตัวอย่าง": row.sample_characteristics,
    "ปริมาณ": excelNumber(row.quantity.amount),
    "ภาชนะบรรจุ": row.quantity.packaging,
    "รายการตรวจวิเคราะห์": selectedAnalysis(row).map(([, label]) => label).join(", "),
    "ผู้ส่ง": row.sender_sign.signer_name,
    "ผู้รับตัวอย่าง": row.staff_section.received_by,
    "วันที่รับตัวอย่าง": formatThaiDate(row.staff_section.received_date),
  }],
};
