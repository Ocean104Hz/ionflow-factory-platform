import { documentRows, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { statusLabel, type Inspection } from "./production-quality-domain";
import { qualityProfiles } from "./production-quality-profiles";

export const productionQualityExport: HistoryExport<Inspection> = {
  fileName: "Production-Quality",
  documentNo: (row) => row.documentNumber,
  exportRows: (row) => documentRows(
    {
      "เลขที่เอกสาร": row.documentNumber,
      "วันที่ตรวจ": formatThaiDate(row.inspectionDate),
      "โรงงาน": qualityProfiles[row.profileId].label,
      "สายการผลิต": row.productionLine,
      "ผู้ตรวจ": row.signers[0]?.name,
      "สถานะการบันทึก": statusLabel(row),
      "หมายเหตุ": row.notes,
    },
    row.formulas,
    (formula, index) => ({
      "ลำดับ": index + 1,
      "สูตร": formula.formulaName,
      "Lot": formula.lotCode,
      "ตั้งแต่เวลา": formula.startTime,
      "ถึงเวลา": formula.endTime,
    }),
  ),
};
