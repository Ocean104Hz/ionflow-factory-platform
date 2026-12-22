import { formatThaiDate } from "@/src/lib/date/thai-date";
import type { MaterialIssueRecord } from "./material-issue-domain";

export const MATERIAL_ISSUE_PRINT_ROWS = 11;

export function MaterialIssuePaper({ record }: { record: MaterialIssueRecord }) {
  const { header, signers, items } = record;
  const pages = Array.from(
    { length: Math.max(1, Math.ceil(items.length / MATERIAL_ISSUE_PRINT_ROWS)) },
    (_, index) => items.slice(index * MATERIAL_ISSUE_PRINT_ROWS, (index + 1) * MATERIAL_ISSUE_PRINT_ROWS),
  );
  return <>{pages.map((rows, page) => (
    <article className="mi-print-page" key={page}>
      <header className="mi-print-header">
        <h2>บริษัท ไอออนิค จำกัด (กาญจนบุรี 2)</h2>
        <h2>ใบเบิกจ่ายวัสดุ</h2>
        <div className="mi-print-meta">
          <div>เลขที่เอกสาร: {record.documentNo}</div>
          <div>วันที่: {formatThaiDate(header.issueDate)}</div>
          <div>สถานที่: {header.location}</div>
          <div>ฝ่าย: {header.department}</div>
          <div>ชื่อผลิตภัณฑ์: {header.productName}</div>
          <div>จำนวน: {header.quantity}</div>
        </div>
      </header>
      <table className="mi-print-table">
        <colgroup>{[7, 17, 29, 12, 9, 13, 13].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>ลำดับ</th><th rowSpan={2}>รหัส</th><th rowSpan={2}>รายการวัสดุ</th>
            <th rowSpan={2}>จำนวน</th><th rowSpan={2}>หน่วย</th><th colSpan={2}>หมายเหตุ</th>
          </tr>
          <tr><th>ชำรุด</th><th>เบิกเพิ่ม</th></tr>
        </thead>
        <tbody>
          {rows.map((item, index) => <tr key={item.id}>
            <td>{page * MATERIAL_ISSUE_PRINT_ROWS + index + 1}</td>
            <td>{item.materialCode}</td><td className="mi-print-name">{item.materialName}</td>
            <td className="mi-print-number">{item.quantity}</td><td>{item.unit}</td>
            <td className="mi-print-number">{item.damagedQuantity}</td>
            <td className="mi-print-number">{item.additionalQuantity}</td>
          </tr>)}
          {Array.from({ length: MATERIAL_ISSUE_PRINT_ROWS - rows.length }, (_, index) => <tr key={`blank-${index}`} aria-hidden="true">{Array.from({ length: 7 }, (_, col) => <td key={col}> </td>)}</tr>)}
        </tbody>
      </table>
      <footer className="mi-print-footer">
        <div className="mi-print-signatures">
          <div>ผู้เบิก <span>{signers.requestedBy || " "}</span></div>
          <div>ผู้จ่าย <span>{signers.issuedBy || " "}</span></div>
          <div>ผู้ตรวจสอบ <span>{signers.inspectedBy || " "}</span></div>
        </div>
        {pages.length > 1 && <p>หน้า {page + 1}/{pages.length}</p>}
      </footer>
    </article>
  ))}</>;
}
