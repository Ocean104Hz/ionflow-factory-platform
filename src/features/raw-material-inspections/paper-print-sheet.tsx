import type { Ref } from "react";
import { paperChecks, paperResults, type PaperRecord } from "./paper-domain";
import { formatThaiDate } from "@/src/lib/date/thai-date";

function formatPaperQuantity(value: string): string {
  if (!/^\d+(?:\.\d+)?$/.test(value)) return value;
  const [integer, decimal] = value.split(".");
  const formattedInt = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  const trimmedDecimal = decimal?.replace(/0+$/, "") ?? "";
  return trimmedDecimal ? `${formattedInt}.${trimmedDecimal}` : formattedInt;
}

export const paperPrintStyles = `
.qc-print-sheet .material-code{font-size:7.5pt;line-height:1.15}
.qc-print-sheet .material-name{font-size:6.5pt;line-height:1.15}
.qc-print-sheet,.qc-print-sheet *{box-sizing:border-box}
.qc-print-sheet{position:relative;width:180mm;flex:none;margin:0 auto;color:#000;background:#fff;font-family:"TH Sarabun New","Sarabun",Tahoma,Arial,sans-serif;font-size:9pt;line-height:1.2;font-weight:400;text-align:left}
.qc-print-sheet > .sheet-frame{position:absolute;top:.25px;left:.25px;width:calc(100% - .5px);height:calc(100% - .5px);overflow:visible;pointer-events:none;z-index:1}
.qc-print-sheet .heading{text-align:center;padding:1.5mm 2mm 1mm;position:relative}
.qc-print-sheet .heading p,.qc-print-sheet .heading h1{margin:0;font-size:10pt;font-weight:600;line-height:1.45;overflow-wrap:anywhere}
.qc-print-sheet .metadata{display:grid;grid-template-columns:1fr 1fr;gap:3mm;align-items:center;min-height:8mm;padding:1mm 1mm 1mm 3mm}
.qc-print-sheet .metadata span{display:flex;align-items:baseline;gap:1mm;min-width:0}
.qc-print-sheet .metadata b{position:relative;flex:1;font-weight:400;overflow-wrap:anywhere}
.qc-print-sheet table{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;font-size:8pt;border:0;text-indent:0}
.qc-print-sheet th,.qc-print-sheet td{position:relative;border:0;text-align:center;padding:0.5mm 0.6mm;vertical-align:middle;overflow-wrap:anywhere;white-space:pre-wrap;color:#000}
.qc-print-sheet th{background:#fff;font-weight:600;height:6mm}
.qc-print-sheet tr{break-inside:avoid}
.qc-print-sheet td{height:5mm}
.qc-print-sheet td:first-child{font-weight:600}
.qc-print-sheet th::before,.qc-print-sheet td::before{content:"";position:absolute;top:0;left:0;width:100%;height:1px;border-top:1px solid #000;transform:scaleY(.5);transform-origin:top left;pointer-events:none}
.qc-print-sheet th::after,.qc-print-sheet td::after{content:"";position:absolute;top:0;right:0;width:1px;height:100%;border-right:1px solid #000;transform:scaleX(.5);transform-origin:top right;pointer-events:none}
.qc-print-sheet tbody tr+tr td::before{border-top-style:dotted}
.qc-print-sheet thead tr:first-child th:last-child::after,.qc-print-sheet tbody td:last-child::after{content:none}
.qc-print-sheet .heading::after,.qc-print-sheet .metadata b::after,.qc-print-sheet .signature i::after{content:"";position:absolute;bottom:0;left:0;width:100%;height:1px;border-bottom:1px dotted #000;transform:scaleY(.5);transform-origin:bottom left;pointer-events:none}
.qc-print-sheet .legend{display:grid;grid-template-columns:repeat(3,1fr);text-align:center;padding:2.5mm 2mm 0;gap:1mm}
.qc-print-sheet .signatures{display:grid;grid-template-columns:1fr 1fr;gap:15mm;padding:4mm 6mm 0}
.qc-print-sheet .signature{display:flex;gap:1mm;align-items:baseline;white-space:nowrap}
.qc-print-sheet .signature i{position:relative;flex:1;min-width:12mm;height:1px}
.qc-print-sheet .form-code{text-align:right;font-size:7.5pt;padding:1mm 0.5mm 0}
.qc-print-sheet .footer{position:relative;break-inside:avoid}
.qc-print-sheet .footer::before{content:"";position:absolute;top:0;left:0;width:100%;height:1px;border-top:1px solid #000;transform:scaleY(.5);transform-origin:top left;pointer-events:none}
`;

export const paperPrintPageStyle = `@page{size:228.6mm 139.7mm;margin:9mm 24.3mm}
html,body{margin:0!important;padding:0!important;background:#fff;color:#000}
${paperPrintStyles}`;

export function PaperPrintSheet({
  record,
  factoryName,
  company,
  contentRef,
}: {
  record: PaperRecord;
  factoryName: string;
  company: string;
  contentRef?: Ref<HTMLDivElement>;
}) {
  const rows = Array.from({ length: 10 }, (_, index) =>
    record.lines.find((line) => line.lineNo === index + 1),
  );
  return (
    <div ref={contentRef} className="qc-print-sheet" lang="th">
      <svg className="sheet-frame" aria-hidden="true" focusable="false" xmlns="http://www.w3.org/2000/svg">
        <rect x="0" y="0" width="100%" height="100%" fill="none" stroke="#000" strokeWidth={0.5} />
      </svg>
      <div className="heading">
        {company && <p>{company}</p>}
        <p>{factoryName}</p>
        <h1>ใบตรวจรับวัตถุดิบ/รับเข้าวัตถุดิบ</h1>
      </div>
      <header className="metadata">
        <span>
          เอกสารเลขที่ <b>{record.number}</b>
        </span>
        <span>
          วันที่ <b>{formatThaiDate(record.date)}</b>
        </span>
      </header>
      <table>
        <colgroup>
          <col style={{ width: "6%" }} />
          <col style={{ width: "17%" }} />
          <col style={{ width: "11%" }} />
          <col style={{ width: "10%" }} />
          <col style={{ width: "7%" }} />
          {paperChecks.map((check) => (
            <col key={check.key} style={{ width: "9.5%" }} />
          ))}
          <col style={{ width: "11%" }} />
        </colgroup>
        <thead>
          <tr>
            <th rowSpan={2}>ลำดับ</th>
            <th rowSpan={2}>รหัสวัตถุดิบ</th>
            <th rowSpan={2}>รหัส Supplier</th>
            <th rowSpan={2}>จำนวน</th>
            <th rowSpan={2}>หน่วย</th>
            <th colSpan={4}>การตรวจสอบคุณภาพ</th>
            <th rowSpan={2}>หมายเหตุ</th>
          </tr>
          <tr>
            {paperChecks.map((check) => (
              <th key={check.key}>{check.label}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row, index) => (
            <tr key={index}>
              <td>{index + 1}</td>
              <td>
                {row ? (
                  <>
                    <div className="material-code">{row.materialCode}</div>
                    {row.materialName && (
                      <div className="material-name">{row.materialName}</div>
                    )}
                  </>
                ) : (
                  ""
                )}
              </td>
              <td>{row?.supplierCode ?? ""}</td>
              <td>{row ? formatPaperQuantity(row.quantity) : ""}</td>
              <td>{row?.unit ?? ""}</td>
              {paperChecks.map((check) => (
                <td key={check.key}>
                  {row
                    ? (paperResults.find(
                        (result) => result.value === row[check.key],
                      )?.symbol ?? "")
                    : ""}
                </td>
              ))}
              <td>{row?.note ?? ""}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <footer className="footer">
        <div className="legend">
          <span>/ &nbsp; = &nbsp; ผ่าน</span>
          <span>O &nbsp; = &nbsp; ยอมรับได้</span>
          <span>X &nbsp; = &nbsp; ไม่ผ่าน</span>
        </div>
        <div className="signatures">
          <span className="signature">
            ผู้รับ <i />
          </span>
          <span className="signature">
            ผู้ตรวจสอบ <i />
          </span>
        </div>
        <div className="form-code">FR-P2-03/Rev.02</div>
      </footer>
    </div>
  );
}