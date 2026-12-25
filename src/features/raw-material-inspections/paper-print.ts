import { paperChecks, paperResults, type PaperRecord } from "./paper-domain";
import { formatThaiDate } from "@/src/lib/date/thai-date";

const entities: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const escape = (value: string) =>
  value.replace(/[&<>"']/g, (ch) => entities[ch] ?? ch);

export function buildPaperPrintHtml(
  record: PaperRecord,
  factoryName: string,
): string {
  const rows = Array.from({ length: 10 }, (_, i) => {
    const r = record.lines.find((l) => l.lineNo === i + 1);
    if (!r) {
      return `<tr><td>${i + 1}</td>${Array<string>(9).fill("<td></td>").join("")}</tr>`;
    }
    const materialCell = r.materialName
      ? `<td><div>${escape(r.materialCode)}</div><div class="material-name">${escape(r.materialName)}</div></td>`
      : `<td>${escape(r.materialCode)}</td>`;
    const fields = [
      r.supplierCode,
      r.quantity,
      r.unit,
      ...paperChecks.map(
        (c) => paperResults.find((x) => x.value === r[c.key])?.symbol ?? "",
      ),
      r.note,
    ];
    return `<tr><td>${i + 1}</td>${materialCell}${fields.map((value) => `<td>${escape(value)}</td>`).join("")}</tr>`;
  }).join("");
  const siteName =
    factoryName === "Ionflow Factory" ? "โรงงานกาญจนบุรี 2" : factoryName;
  return `<!doctype html>
<html lang="th"><head><meta charset="utf-8"><title>ใบตรวจสอบคุณภาพวัตถุดิบ</title>
<style>
@page{size:228.6mm 139.7mm;margin:9mm 24.3mm}
*{box-sizing:border-box}
body{font-family:"TH Sarabun New","Sarabun",Tahoma,Arial,sans-serif;color:#000;background:#fff;margin:0;font-size:9pt;line-height:1.2}
.sheet{width:180mm;max-width:100%;margin:0 auto;border:0.35px solid #000}
.heading{text-align:center;padding:1.5mm 2mm 1mm;border-bottom:0.35px dotted #000}
.heading p,.heading h1{margin:0;font-size:10pt;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
.metadata{display:grid;grid-template-columns:1fr 1fr;gap:3mm;align-items:center;min-height:8mm;padding:1mm 1mm 1mm 3mm}
.metadata span{display:flex;align-items:baseline;gap:1mm;min-width:0}
.metadata b{flex:1;border-bottom:0.35px dotted #000;font-weight:400;overflow-wrap:anywhere}
table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:8pt}
th,td{border:0.35px solid #000;text-align:center;padding:0.5mm 0.6mm;vertical-align:middle;overflow-wrap:anywhere;white-space:pre-wrap}
th{background:#fff;font-weight:600;height:6mm}
tr{break-inside:avoid}
td{height:5mm;border-top-style:dotted;border-bottom-style:dotted}
td:first-child{font-weight:600}
.material-name{font-size:6.8pt;line-height:1.15}
tr>*:first-child{border-left:0}
tr>*:last-child{border-right:0}
thead tr:nth-child(2)>*:first-child{border-left:0.35px solid #000}
thead tr:nth-child(2)>*:last-child{border-right:0.35px solid #000}
tbody tr:first-child td{border-top-style:solid}
tbody tr:last-child td{border-bottom-style:solid}
.legend{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:2.5mm 2mm 0;gap:1mm}
.signatures{display:grid;grid-template-columns:1fr 1fr;gap:15mm;padding:4mm 6mm 0}
.signature{display:flex;gap:1mm;align-items:baseline;white-space:nowrap}
.signature i{flex:1;border-bottom:0.35px dotted #000;min-width:12mm}
.form-code{text-align:right;font-size:7.5pt;padding:1mm 0.5mm 0}
.footer{break-inside:avoid}
.screen-note{font-size:8pt;text-align:center;margin:2mm 0;color:#444}
@media screen{body{padding:12mm 4mm}.sheet{min-width:0}}
@media print{.screen-note{display:none}}
</style></head><body>
<main class="sheet">
  <div class="heading">
    <p>บริษัท ไอออนิค จำกัด</p>
    <p>${escape(siteName)}</p>
    <h1>ใบตรวจรับวัตถุดิบ/รับเข้าวัตถุดิบ</h1>
  </div>
  <header class="metadata"><span>เอกสารเลขที่ <b>${escape(record.number)}</b></span><span>วันที่ <b>${escape(formatThaiDate(record.date))}</b></span></header>
  <table><colgroup><col style="width:7%"><col style="width:15.5%"><col style="width:11%"><col style="width:15%"><col style="width:8%"><col span="4" style="width:8.125%"><col style="width:11%"></colgroup>
    <thead><tr><th rowspan="2">ลำดับ</th><th rowspan="2">รหัสวัตถุดิบ</th><th rowspan="2">รหัส Supplier</th><th rowspan="2">จำนวน</th><th rowspan="2">หน่วย</th><th colspan="4">การตรวจสอบคุณภาพ</th><th rowspan="2">หมายเหตุ</th></tr><tr>${paperChecks.map((c) => `<th>${c.label}</th>`).join("")}</tr></thead>
    <tbody>${rows}</tbody>
  </table>
  <footer class="footer">
    <div class="legend"><span>/ &nbsp; = &nbsp; ผ่าน</span><span>O &nbsp; = &nbsp; ยอมรับได้</span><span>X &nbsp; = &nbsp; ไม่ผ่าน</span></div>
    <div class="signatures"><span class="signature">ผู้รับ <i></i></span><span class="signature">ผู้ตรวจสอบ <i></i></span></div>
    <div class="form-code">FR-P2-03/Rev.02</div>
  </footer>
</main>
</body></html>`;
}