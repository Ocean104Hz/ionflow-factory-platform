import type { SavedReceivingDocument } from "./receiving-mock-store";
import { itemAmountCents, formatMoneyCents } from "./receiving-domain";
import { formatThaiDate } from "@/src/lib/date/thai-date";

export function ReceivingPaper({ document: record }: { document: SavedReceivingDocument }) {
  const h = record.header;
  const fields = [["ผู้จำหน่าย", h.supplierName], ["รหัสผู้จำหน่าย", h.supplierCode], ["คลังสินค้า", h.warehouseCode], ["สถานที่", h.location], ["ใบสั่งซื้อเลขที่", h.poNo], ["วันที่ PO", formatThaiDate(h.poDate)], ["ใบขอซื้อเลขที่", h.prNo], ["ใบรับเลขที่", h.documentNo], ["วันที่รับเข้า", formatThaiDate(h.receiveDate)], ["ใบสั่งของเล่มที่", h.vendorBookNo], ["เลขที่หลักฐานผู้จำหน่าย", h.vendorDocumentNo], ["เลขเอกสาร QC", h.qcDocumentNumbers.join(", ")]];
  return <article className="receiving-paper">
    <h1>ใบรับวัตถุดิบ/วัสดุ</h1>
    <div className="receiving-fields">{fields.map(([label,value]) => <div key={label}><strong>{label}: </strong>{value || "-"}</div>)}</div>
    <table><colgroup>{[6,14,28,10,9,12,10,11].map((width,index) => <col key={index} style={{width: width + "%"}} />)}</colgroup>
      <thead><tr>{["ลำดับ","รหัสวัตถุดิบ","รายการ","จำนวน","หน่วย","วันที่แจ้งสั่ง","ราคาต่อหน่วย","ราคารวม"].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{record.items.map((item,index) => { const amount = itemAmountCents(item); return <tr key={item.id}><td>{index+1}</td><td>{item.materialCode}</td><td>{item.description}</td><td>{item.quantity}</td><td>{item.unit}</td><td>{formatThaiDate(item.orderNoticeDate)}</td><td>{item.unitPrice}</td><td>{amount === null ? "-" : formatMoneyCents(amount)}</td></tr>; })}
      {Array.from({length: Math.max(0,12-record.items.length)},(_,index) => <tr key={"blank-"+index}>{Array.from({length:8},(_,cell) => <td key={cell}>&nbsp;</td>)}</tr>)}</tbody>
    </table>
    <section className="receiving-summary"><div>หมายเหตุ: {record.note || "-"}</div><div><p>จำนวนรวม: {record.quantityByUnit.map(item => item.quantity + " " + item.unit).join(", ") || "-"}</p><p>มูลค่ารวม: {record.amountTotal} บาท</p></div></section>
    <section className="receiving-signers">{[["ผู้ออกเอกสาร",record.signers.issuerName],["ผู้อนุมัติ",record.signers.approverName],["ผู้บันทึกบัญชี",record.signers.recorderName],["ผู้ตรวจสอบ",record.signers.inspectorName]].map(([label,value]) => <div key={label}><span>{label}</span><span>{value || ""}</span></div>)}</section>
  </article>;
}
