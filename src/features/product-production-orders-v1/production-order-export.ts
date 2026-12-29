import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { isOutputAmount, plannedUnitOf } from "./order-unit";
import type { ProductionOrderV1 } from "./types";

/** The produced amount comes from the production reports, so the page passes it in. */
export const productionOrderV1Export = (produced: Record<string, number>): HistoryExport<ProductionOrderV1> => ({
  fileName: "Product-Production-Order",
  documentNo: (row) => row.documentNumber,
  exportRows: (order) => {
    const line = order.sheet.lines[0];
    const amount = Number(order.amount);
    return documentRows(
      {
        "เลขที่เอกสาร": order.documentNumber,
        "วันที่ผลิต": formatThaiDate(order.date),
        "โรงงานผลิต": order.location,
        "สูตร": line?.formulaName,
        "ผลิตปุ๋ย": line?.productName,
        "ปริมาณการผลิต": excelNumber(order.amount),
        "หน่วยการผลิต": !line || isOutputAmount(amount, line) ? plannedUnitOf(line) : "เท่าของสูตร",
        "ผลิตแล้ว": produced[order.id] ?? 0,
        "หน่วยที่ผลิตแล้ว": plannedUnitOf(line),
        "ผู้จัดทำ": order.signers.preparedBy,
        "หมายเหตุ": order.note,
      },
      line?.ingredients ?? [],
      (item, index) => ({
        "ลำดับ": index + 1,
        "รหัสวัตถุดิบ": item.code,
        "รายการวัตถุดิบ": item.name,
        "ปริมาณที่ใช้": excelNumber(item.quantity),
        "หน่วย": item.unit,
      }),
    );
  },
});
