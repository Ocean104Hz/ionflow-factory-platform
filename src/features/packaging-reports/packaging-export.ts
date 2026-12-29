import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { recordLabel, type PackagingReport } from "./packaging-domain";
import { packagingProfiles } from "./packaging-profiles";

export const packagingReportExport: HistoryExport<PackagingReport> = {
  fileName: "Packaging-Report",
  documentNo: (row) => row.documentNumber,
  exportRows: (report) => documentRows(
    {
      "เลขที่เอกสาร": report.documentNumber,
      "วันที่": formatThaiDate(report.documentDate),
      "โรงงาน": packagingProfiles[report.profileId].label,
      "สถานะการบันทึก": recordLabel(report),
      "หมายเหตุ": report.remarks,
    },
    report.sets.flatMap((set) => set.contexts.map((context) => ({ set, context }))),
    ({ set, context }) => ({
      "SET": set.setNo,
      "สูตร": context.fertilizerName,
      "Lot": context.lotCode,
      "วันที่ผลิต": formatThaiDate(context.productionDate),
      "บรรจุภัณฑ์": context.packageType,
      "น้ำหนักบรรจุ": excelNumber(context.packageWeight),
      "หน่วยบรรจุ": context.packageUnit,
      "จำนวน": excelNumber(context.quantity),
    }),
  ),
};
