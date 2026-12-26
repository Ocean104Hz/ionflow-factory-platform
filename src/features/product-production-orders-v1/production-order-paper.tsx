import { formatThaiDate } from "@/src/lib/date/thai-date";
import { formatOrderAmount, formatRate, formatUsage, isOutputAmount, materialRates, plannedUnitOf } from "./order-unit";
import type { ProductionOrderV1 } from "./types";

const ROWS_PER_PAGE = 24;

/** 2026-12-02 becomes 2/12/69, as written on the paper form. */
function shortDate(value: string) {
  const [day, month, year] = formatThaiDate(value).split("/");
  return day && month && year ? `${Number(day)}/${Number(month)}/${year.slice(-2)}` : value;
}

/** FR-P2-34/Rev.00: one formula, the output planned from it, and the materials to draw. */
export function ProductionOrderPaper({ order }: { order: ProductionOrderV1 }) {
  const line = order.sheet.lines[0];
  const amount = Number(order.amount);
  const materials = line?.ingredients ?? [];
  const rates = materialRates(materials, line?.plannedQuantity ?? 0, plannedUnitOf(line));
  // The typed amount is a real output only when the formula makes 1 unit; otherwise it is a multiple of the formula.
  const unit = !line || isOutputAmount(amount, line) ? plannedUnitOf(line) : "เท่าของสูตร";
  const pageCount = Math.max(1, Math.ceil(materials.length / ROWS_PER_PAGE));
  return <>{Array.from({ length: pageCount }, (_, pageIndex) => {
    const rows = materials.slice(pageIndex * ROWS_PER_PAGE, (pageIndex + 1) * ROWS_PER_PAGE);
    const last = pageIndex === pageCount - 1;
    return <section className="prd-print-page" key={pageIndex}>
      <header className="prd-print-header">
        <h1>ใบสั่งผลิต / เบิกวัตถุดิบ</h1>
        <div className="prd-print-number">เลขที่ {order.documentNumber}</div>
      </header>
      <div className="prd-print-meta">
        <strong>สูตร</strong><div className="prd-print-formula">{line?.formulaName || line?.productName || ""}</div>
        <strong>วันที่ผลิต</strong><div>{shortDate(order.date)}</div>
        <span /><div>ปริมาณการผลิต</div>
        <strong className="prd-print-amount">{formatOrderAmount(amount)}</strong><div>{unit}</div>
      </div>
      <table className="prd-print-table">
        <colgroup>{[15, 33, 13, 19, 20].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}</colgroup>
        <thead><tr>{["รหัส", "วัตถุดิบ", "อัตรา", "ปริมาณที่ใช้", "หน่วย"].map((label) => <th key={label}>{label}</th>)}</tr></thead>
        <tbody>{rows.map((row, index) => <tr key={row.materialId}>
          <td>{row.code}</td>
          <td className="prd-print-name">{row.name}</td>
          <td>{formatRate(rates[pageIndex * ROWS_PER_PAGE + index])}</td>
          <td className="prd-print-quantity">{formatUsage(row.quantity)}</td>
          <td>{row.unit}</td>
        </tr>)}</tbody>
      </table>
      <footer className="prd-print-footer">
        {pageCount > 1 && <div className="prd-print-page-number">หน้า {pageIndex + 1}/{pageCount}</div>}
        <div className="prd-print-signer">ผู้สั่งผลิต<span>{last ? order.signers.preparedBy : ""}</span></div>
        <div className="prd-print-iso">FR-P2-34/Rev.00</div>
      </footer>
    </section>;
  })}</>;
}
