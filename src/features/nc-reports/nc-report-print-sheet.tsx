import type { Ref } from "react";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { ncDecisions, type NCReport } from "./nc-report-types";

export const ncPrintPageStyle = `
@page{size:228.6mm 139.7mm;margin:9mm 24.3mm}
html,body{margin:0!important;padding:0!important;background:#fff;color:#000}
.nc-print,.nc-print *{box-sizing:border-box}
.nc-print{width:180mm;max-width:100%;margin:0 auto;color:#000;background:#fff;font-family:"TH Sarabun New",Sarabun,Tahoma,Arial,sans-serif;font-size:9pt;line-height:1.35}
.nc-print .frame{border:.5px solid #000;padding:4mm;overflow-wrap:anywhere}
.nc-print .head{display:grid;grid-template-columns:1fr 1fr 1fr;align-items:center;gap:2mm}
.nc-print .brand{text-align:center;font-weight:600;overflow-wrap:anywhere}
.nc-print .brand img{display:block;max-width:32mm;max-height:10mm;width:auto;height:auto;margin:0 auto;object-fit:contain}
.nc-print .doc{text-align:right;white-space:pre-wrap;overflow-wrap:anywhere}
.nc-print h1{font-size:13pt;line-height:1.35;text-align:center;margin:1mm 0 2mm}
.nc-print table{width:100%;table-layout:fixed;border-collapse:separate;border-spacing:0;margin:0 0 2mm;border-left:.5px solid #000;border-bottom:.5px solid #000}
.nc-print td{position:relative;vertical-align:middle;padding:1.3mm 1.5mm;white-space:pre-wrap;overflow-wrap:anywhere}
.nc-print td::before,.nc-print td::after{content:"";position:absolute;top:0;pointer-events:none}
.nc-print td::before{left:0;width:100%;height:1px;border-top:1px solid #000;transform:scaleY(.5);transform-origin:top left}
.nc-print td::after{right:0;width:1px;height:100%;border-right:1px solid #000;transform:scaleX(.5);transform-origin:top right}
.nc-print .long{vertical-align:top;min-height:8mm}
.nc-print .decision{border-top:.5px solid #000;border-bottom:.5px solid #000;padding:2mm 0;margin:1mm 0 2mm;break-inside:avoid}
.nc-print .choices{display:flex;flex-wrap:wrap;gap:1mm 3mm;margin-top:1mm}
.nc-print .choice{display:inline-flex;align-items:center;gap:1mm;white-space:nowrap}
.nc-print .check{display:inline-flex;align-items:center;justify-content:center;width:3.5mm;height:3.5mm;line-height:1;border:.5px solid #000;font-size:10pt}
.nc-print .signatures{break-inside:avoid;margin-bottom:1mm}
.nc-print .signatures td{width:33.333%;vertical-align:top;text-align:center}
.nc-print .sign-line{display:block;height:6mm;border-bottom:.5px solid #000;margin:0 1mm 1mm}
.nc-print .note{font-size:7.5pt;margin:1mm 0 0;white-space:pre-wrap}
.nc-print .legacy{font-size:8pt;white-space:pre-wrap;margin:1mm 0}
.nc-print .iso{text-align:right;font-size:8pt;margin-top:1mm;break-inside:avoid}
.nc-print .sample{text-align:center;font-weight:700;border:.5px solid #000;margin-bottom:1mm;padding:1mm}
`;

export function NCReportPrintSheet({ report, factoryName, logoDataUrl, isSample = false, contentRef }: {
  report: NCReport;
  factoryName: string;
  logoDataUrl: string | null;
  isSample?: boolean;
  contentRef?: Ref<HTMLDivElement>;
}) {
  return (
    <div ref={contentRef} className="nc-print" lang="th">
      {isSample && <div className="sample">ตัวอย่างข้อมูลทดสอบ · ไม่ใช่เอกสารจริง</div>}
      <div className="frame">
        <header className="head">
          <div />
          <div className="brand">
            {logoDataUrl ? (
              // Print uses the configured local data URL, not an optimized remote image.
              // eslint-disable-next-line @next/next/no-img-element
              <img src={logoDataUrl} alt={factoryName} />
            ) : factoryName}
          </div>
          <div className="doc"><strong>เลขที่ :</strong> {report.doc_no}</div>
        </header>
        <h1>ใบรายงานข้อบกพร่อง</h1>
        <table><tbody><tr>
          <td><strong>วันที่ :</strong> {formatThaiDate(report.doc_date)}</td>
          <td><strong>ผู้พบ :</strong> {report.discoverer}</td>
          <td><strong>แผนก :</strong> {report.department}</td>
        </tr></tbody></table>
        <table>
          <colgroup><col style={{ width: "40%" }} /><col style={{ width: "20%" }} /><col style={{ width: "20%" }} /><col style={{ width: "20%" }} /></colgroup>
          <tbody>
            <tr>
              <td><strong>ชื่อสินค้า :</strong> {report.product_name}</td>
              <td><strong>ปริมาณ :</strong> {report.quantity} {report.unit}</td>
              <td><strong>วันที่ผลิต :</strong> {formatThaiDate(report.production_date)}</td>
              <td><strong>รหัสสินค้า :</strong> {report.production_code}</td>
            </tr>
            <tr><td colSpan={4} className="long"><strong>ปัญหา/ข้อบกพร่อง :</strong> {report.problem_defect}</td></tr>
            <tr><td colSpan={4} className="long"><strong>การแก้ไขป้องกัน :</strong> {report.countermeasure}</td></tr>
          </tbody>
        </table>
        <section className="decision">
          <strong>สรุปผลการตัดสินใจ</strong>
          <div className="choices">
            {ncDecisions.map(([key, label]) => <span className="choice" key={key}><span className="check" aria-label={report.decisions[key] ? "เลือก" : "ไม่เลือก"}>{report.decisions[key] ? "✓" : ""}</span>{label}</span>)}
          </div>
        </section>
        <table className="signatures"><tbody><tr>
          <td><strong>ผู้พบข้อบกพร่อง</strong><span className="sign-line" />{report.discoverer_signer_name}</td>
          <td><strong>ผู้รับผิดชอบ/ผู้ทบทวน</strong><span className="sign-line" />{report.responsible_reviewer_name}</td>
          <td><strong>ผู้อนุมัติ</strong><span className="sign-line" />{report.approver_name}</td>
        </tr></tbody></table>
        {(report.reviewer_name_1 || report.reviewer_name_2) && <p className="legacy">ผู้ทบทวนเดิม (คนที่ 1): {report.reviewer_name_1}{"\n"}ผู้ทบทวนเดิม (คนที่ 2): {report.reviewer_name_2}</p>}
        <p className="note">ชื่อเป็นข้อมูลประกอบเอกสาร ไม่ใช่ลายมือชื่อหรือผลอนุมัติ QA</p>
      </div>
      <div className="iso">FR-P1-02/Rev.02</div>
    </div>
  );
}
