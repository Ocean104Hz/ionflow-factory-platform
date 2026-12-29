import { documentRows, excelNumber, type HistoryExport } from "@/src/components/factory/history-export";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import {
  calculateWipClosingBalance,
  getWipItemDisplayName,
  getWipQuantityValue,
  getWipSheetMasterItems,
  type WipAllQuantityField,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";

const quantities: readonly (readonly [WipAllQuantityField, string])[] = [
  ["opening_balance", "ยอดยกมา"],
  ["received", "รับ"],
  ["issued_for_production", "จ่ายผลิต"],
  ["issued_as_product", "จ่ายสินค้า"],
  ["transferred_out", "โอน (เดิม)"],
  ["transfer_kan_1", "โอน กาญ 1"],
  ["transfer_kan_3", "โอน กาญ 3"],
  ["transfer_ico", "โอน ICO"],
  ["transfer_bio", "โอน BIO"],
  ["other_issues", "จ่ายอื่นๆ"],
];

export const wipReceivingIssuingExport: HistoryExport<WipReceivingIssuingSheet> = {
  fileName: "WIP-Receiving-Issuing",
  documentNo: (sheet) => sheet.doc_no,
  exportRows: (sheet) => {
    const items = getWipSheetMasterItems(sheet);
    return documentRows(
      {
        "เลขที่เอกสาร": sheet.doc_no,
        "วันที่เอกสาร": formatThaiDate(sheet.document_date),
        "ผู้จัดทำ": sheet.prepared_by,
        "ผู้ตรวจสอบ": sheet.checked_by,
      },
      sheet.rows,
      (row, index) => ({
        "ลำดับ": index + 1,
        "รายการ": getWipItemDisplayName(row.item_id, items),
        "หน่วย": items.find((item) => item.id === row.item_id)?.unit,
        ...Object.fromEntries(quantities.map(([field, label]) => [label, excelNumber(getWipQuantityValue(row, field))])),
        "คงเหลือ": excelNumber(calculateWipClosingBalance(row)),
        "หมายเหตุ": row.remark,
      }),
    );
  },
};
