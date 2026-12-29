import type { HistoryExport } from "@/src/components/factory/history-export";
import { auditActions, type AuditEntry } from "@/src/lib/mock-data/audit-log";

const time = new Intl.DateTimeFormat("th-TH", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Bangkok" });

export const auditLogExport: HistoryExport<AuditEntry> = {
  fileName: "Audit-Log",
  documentNo: (entry) => entry.reference,
  exportRows: (entry) => [{
    "วันและเวลา": time.format(new Date(entry.occurredAt)),
    "ผู้ทำรายการ": entry.user,
    "อีเมล": entry.email,
    "การกระทำ": auditActions[entry.action],
    "หมวดข้อมูล": entry.module,
    "เอกสารอ้างอิง": entry.reference,
    "รายละเอียด": entry.summary,
  }],
};
