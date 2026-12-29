import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  ORGANIC_EXTRACTION_MACHINES,
  type OrganicExtractionMachineValues,
  type OrganicExtractionTemperatureSheet,
} from "./organic_extraction_temperature_domain";

const machines = (values: OrganicExtractionMachineValues) =>
  Object.fromEntries(ORGANIC_EXTRACTION_MACHINES.map((machine) => [machine, excelNumber(values[machine])]));

/** Each round lists the materials used, the temperatures by minute, then the pH, one column per machine. */
export const organicExtractionTemperatureExport: HistoryExport<OrganicExtractionTemperatureSheet> = {
  fileName: "Organic-Extraction-Temperature",
  documentNo: (sheet) => sheet.document_date,
  exportRows: (sheet) => documentRows(
    {
      "วันที่เอกสาร": formatThaiDate(sheet.document_date),
      "ผู้จัดทำ": sheet.prepared_by,
      "ผู้ตรวจสอบ": sheet.inspected_by,
    },
    sheet.rounds.flatMap((round) => [
      ...round.usage_rows.map((row) => {
        const material = sheet.materials.find((item) => item.row_number === row.row_number);
        return { round, kind: "วัตถุดิบ", name: material?.material_name, unit: material?.unit, values: row.quantities, remark: row.remark };
      }),
      ...round.temperature_rows.map((row) => ({ round, kind: "อุณหภูมิ", name: `นาทีที่ ${row.minute}`, unit: "°C", values: row.temperatures, remark: row.remark })),
      { round, kind: "pH", name: "pH", unit: "", values: round.ph_values, remark: round.ph_remark },
    ]),
    ({ round, kind, name, unit, values, remark }) => ({
      "รอบที่": round.round_number,
      "รายการผลิต": round.production_name,
      "เวลาเริ่ม": round.start_time,
      "เวลาสิ้นสุด": round.end_time,
      "ชนิดรายการ": kind,
      "รายการ": name,
      "หน่วย": unit,
      ...machines(values),
      "หมายเหตุ": remark,
    }),
  ),
};
