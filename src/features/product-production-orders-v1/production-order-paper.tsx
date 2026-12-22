import { formatThaiDate, THAI_MONTHS } from "@/src/lib/date/thai-date";
import type { ProductionLineV1, ProductionOrderV1 } from "./types";

const ROWS_PER_PAGE = 30;
const quantityFields = ["lineT1Qty", "lineT2Qty", "lineT4Qty"] as const;

function longDate(value: string) {
  const formatted = formatThaiDate(value);
  const [day, month, year] = formatted.split("/");
  const name = THAI_MONTHS[Number(month) - 1];
  return name && day && year ? `${Number(day)} ${name} ${year}` : formatted || value;
}

function displayQuantity(value: number) {
  return value.toLocaleString("en-US", { useGrouping: false, maximumFractionDigits: 6 });
}

function sumLine(rows: ProductionLineV1[], field: (typeof quantityFields)[number]) {
  return rows.reduce((total, row) => {
    const value = Number(row[field]);
    return total + (Number.isFinite(value) ? value : 0);
  }, 0);
}

export function ProductionOrderPaper({ order }: { order: ProductionOrderV1 }) {
  const pageCount = Math.max(1, Math.ceil(order.rows.length / ROWS_PER_PAGE));
  const formula = order.sheet.lines[0];
  const product = formula?.formulaName || formula?.productName || "";
  const signers = [
    [order.signers.preparedBy, "ผู้ออกใบสั่งผลิต"],
    [order.signers.qaOfficer, "ฝ่ายตรวจสอบคุณภาพ"],
    [order.signers.productionOfficer, "ฝ่ายผลิต"],
    [order.signers.manager, "ผู้จัดการ"],
  ];
  return <>{Array.from({ length: pageCount }, (_, pageIndex) => {
    const rows = order.rows.slice(pageIndex * ROWS_PER_PAGE, (pageIndex + 1) * ROWS_PER_PAGE);
    const last = pageIndex === pageCount - 1;
    return <section className="prd-print-page" key={pageIndex}>
      <header className="prd-print-header">
        <h1>ใบสั่งผลิตสินค้า</h1>
        <div className="prd-print-number">เลขที่ <span>{order.documentNumber}</span></div>
      </header>
      <div className="prd-print-meta">
        <div>ผลิตปุ๋ย <span>{product}</span></div>
        <div>จำนวน <span>{order.amount}</span> ตัน</div>
        <div>วันที่ <span>{longDate(order.date)}</span></div>
      </div>
      <table className="prd-print-table">
        <colgroup>{[14, 9, 11, 9, 11, 9, 11, 7, 19].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead>
          <tr><th rowSpan={3}>วันที่ผลิต</th><th colSpan={6}>เครื่องจักร</th><th rowSpan={3}>กะที่ผลิต</th><th rowSpan={3}>ลงชื่อ/ผลิต</th></tr>
          <tr>{["LINE - T1", "LINE - T2", "LINE - T4"].map((line) => <th key={line} colSpan={2}>{line}</th>)}</tr>
          <tr>{["T1", "T2", "T4"].flatMap((line) => [<th key={`${line}-qty`}>จำนวน</th>, <th key={`${line}-lot`}>Lot</th>])}</tr>
        </thead>
        <tbody>{Array.from({ length: ROWS_PER_PAGE }, (_, index) => {
          const row = rows[index];
          const values = row ? [formatThaiDate(row.date) || row.date, row.lineT1Qty, row.lineT1Lot, row.lineT2Qty, row.lineT2Lot, row.lineT4Qty, row.lineT4Lot, row.shift, row.producer] : Array<string>(9).fill("");
          return <tr key={index}>{values.map((value, column) => <td key={column}>{value}</td>)}</tr>;
        })}</tbody>
        <tfoot><tr><td>{pageCount === 1 ? "รวม" : "รวมหน้านี้"}</td>{quantityFields.flatMap((field) => [<td key={field}>{displayQuantity(sumLine(rows, field))}</td>, <td key={`${field}-unit`}>ตัน</td>])}<td /><td /></tr></tfoot>
      </table>
      <footer className="prd-print-footer">
        {pageCount > 1 && <div className="prd-print-page-number">หน้า {pageIndex + 1}/{pageCount}{last && ` | รวมทั้งหมด T1: ${displayQuantity(sumLine(order.rows, "lineT1Qty"))} ตัน / T2: ${displayQuantity(sumLine(order.rows, "lineT2Qty"))} ตัน / T4: ${displayQuantity(sumLine(order.rows, "lineT4Qty"))} ตัน`}</div>}
        <div className="prd-print-note"><span>หมายเหตุ เมื่อมีการเปลี่ยนแปลงยอดผลิต:</span> <span>{last ? order.note : ""}</span></div>
        <div className="prd-print-signers">{signers.map(([name, label]) => <div key={label}><div className="prd-print-signature">{last ? name : ""}</div><div>{label}</div></div>)}</div>
        <div className="prd-print-iso">FR-PI-30/Rev.30</div>
      </footer>
    </section>;
  })}</>;
}
