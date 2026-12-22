import {
  WIP_FORM_CODE,
  WIP_QUANTITY_FIELDS,
  getWipSheetMasterItems,
  calculateWipClosingBalance,
  formatWipDate,
  getWipItemDisplayName,
  type WipReceivingIssuingSheet,
} from "./wip_receiving_issuing_domain";

export const WIP_PRINT_ROWS_PER_PAGE = 11;

function formatQuantity(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return "";
  const [whole, fraction] = trimmed.replaceAll(",", "").split(".");
  const grouped = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

export function WipReceivingIssuingPaper({ sheet }: {
  sheet: WipReceivingIssuingSheet;
  unitName?: string;
}) {
  const master = getWipSheetMasterItems(sheet);
  const pages = Array.from({ length: Math.max(1, Math.ceil(master.length / WIP_PRINT_ROWS_PER_PAGE)) },
    (_, index) => master.slice(index * WIP_PRINT_ROWS_PER_PAGE, (index + 1) * WIP_PRINT_ROWS_PER_PAGE));
  return <>{pages.map((items, page) => (
    <article key={page} className="wip-print-page" aria-label="บันทึกการ รับ - จ่าย WIP">
      <header className="wip-print-header">
        <h2>บริษัท ไอออนิค จำกัด　 (กาญจนบุรี 2)</h2>
        <h2>บันทึกการ รับ - จ่าย WIP</h2>
        <div className="wip-print-meta">
          <div>{sheet.doc_no ? `เอกสารเลขที่ ${sheet.doc_no}` : ""}</div>
          <div className="wip-print-date">วันที่ <span>{formatWipDate(sheet.document_date) || " "}</span></div>
        </div>
      </header>
      <table className="wip-print-table">
        <colgroup>{[10, 11.5, 8.5, 10.5, 9.5, 8.5, 9.5, 10.5, 10.5, 11].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>No.</th><th rowSpan={2}>รายการ</th><th rowSpan={2}>หน่วย</th>
            <th rowSpan={2}>ยอดยกมา</th><th rowSpan={2}>รับ</th>
            <th colSpan={3}>จ่าย (-)</th><th rowSpan={2}>คงเหลือ</th><th rowSpan={2}>หมายเหตุ</th>
          </tr>
          <tr><th>ผลิต</th><th>สินค้า</th><th>โอน</th></tr>
        </thead>
        <tbody>
          {items.map((item, index) => {
            const row = sheet.rows.find((entry) => entry.item_id === item.id);
            const hasQuantity = row && WIP_QUANTITY_FIELDS.some((field) => row[field].trim() !== "");
            const closing = row && hasQuantity ? calculateWipClosingBalance(row) : null;
            return <tr key={item.id}>
              <td>{page * WIP_PRINT_ROWS_PER_PAGE + index + 1}</td>
              <td>{getWipItemDisplayName(item.id, master)}</td><td>{item.unit}</td>
              <td className="wip-number">{formatQuantity(row?.opening_balance ?? "")}</td>
              <td className="wip-number">{formatQuantity(row?.received ?? "")}</td>
              <td className="wip-number">{formatQuantity(row?.issued_for_production ?? "")}</td>
              <td className="wip-number">{formatQuantity(row?.issued_as_product ?? "")}</td>
              <td className="wip-number">{formatQuantity(row?.transferred_out ?? "")}</td>
              <td className="wip-number">{formatQuantity(closing ?? "")}</td><td>{row?.remark ?? ""}</td>
            </tr>;
          })}
          {Array.from({ length: WIP_PRINT_ROWS_PER_PAGE - items.length }, (_, index) => <tr key={`blank-${index}`} aria-hidden="true">{Array.from({ length: 10 }, (_, col) => <td key={col}> </td>)}</tr>)}
        </tbody>
      </table>
      <footer className="wip-print-footer">
        <div className="wip-print-signatures">
          <div>ผู้จัดทำ <span>{sheet.prepared_by || " "}</span></div>
          <div>ผู้ตรวจสอบ <span>{sheet.checked_by || " "}</span></div>
        </div>
        <p>{pages.length > 1 ? `${page + 1}/${pages.length}　` : ""}<span>{WIP_FORM_CODE}</span></p>
      </footer>
    </article>
  ))}</>;
}
