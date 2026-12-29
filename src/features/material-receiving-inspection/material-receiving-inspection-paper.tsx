import { Fragment } from "react";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { INSPECTION_FORM_CODE, INSPECTION_GROUPS, INSPECTION_ROW_COUNT, INSPECTION_TITLE, inspectionQuantity, MEASUREMENT_LABELS, summarizeInspection, type GroupKey, type MaterialReceivingInspection } from "./material-receiving-inspection-domain";

/** Percent of the sheet: row number, each measurement, pass, fail, note. Groups are separated by a 1% gap. */
const columnWidths: Record<GroupKey, readonly [number, number, number, number, number]> = {
  carton: [3.6, 3.4, 3.1, 3.8, 6.5],
  bottle: [3.8, 3.7, 3.1, 3.8, 7.5],
  cap: [3.8, 3.9, 3.1, 3.8, 8],
};

export const inspectionPaperStyles = `
@page { size: A4 landscape; margin: 8mm; }
@media print { html, body { margin: 0 !important; padding: 0 !important; background: white; } }
.mri-paper { box-sizing: border-box; width: 281mm; margin: 0 auto; background: white; color: black; font-family: "TH Sarabun New", "Noto Serif Thai", Tahoma, serif; font-size: 11px; line-height: 1.25; }
.mri-paper h2 { margin: 0 0 1.5mm; text-align: center; font-size: 14px; font-weight: bold; }
.mri-meta { display: grid; grid-template-columns: 82mm 90mm; gap: 1.5mm 6mm; margin-bottom: 3mm; }
.mri-line { display: flex; align-items: flex-end; gap: 1.5mm; font-weight: bold; }
.mri-line > span { flex: 1; min-width: 0; min-height: 4.5mm; padding: 0 1mm; border-bottom: 1px dotted black; font-weight: normal; white-space: pre-wrap; overflow-wrap: anywhere; }
.mri-table { width: 100%; table-layout: fixed; border-collapse: collapse; }
.mri-table tr { break-inside: avoid; }
.mri-table th, .mri-table td { border: 0.7px solid black; padding: 0.4mm; text-align: center; vertical-align: middle; font-weight: normal; overflow-wrap: anywhere; }
.mri-table thead th { font-weight: bold; }
.mri-table thead tr:last-child th { padding: 0.4mm 0; font-size: 10px; white-space: nowrap; }
.mri-table tbody tr { height: 6.6mm; }
.mri-table .mri-gap, .mri-table .mri-none { border: 0; }
.mri-table .mri-title { border: 0; padding-bottom: 2mm; }
.mri-title span { margin-left: 5mm; font-weight: normal; }
.mri-table .mri-top { border-top: 2px solid black; }
.mri-table .mri-left { border-left: 2px solid black; }
.mri-table .mri-right { border-right: 2px solid black; }
.mri-table .mri-bottom { border-bottom: 2px solid black; }
.mri-table .mri-number { height: 22mm; padding: 2mm 0 1mm; vertical-align: top; }
.mri-table .mri-number-end { border-top: 0; }
.mri-table .mri-spec { height: 16mm; padding: 1mm 2mm; border-bottom: 2px solid black; vertical-align: middle; }
.mri-spec-more { min-height: 5mm; margin-top: 1.5mm; border-bottom: 1px solid black; font-weight: normal; white-space: pre-wrap; }
.mri-table .mri-note { text-align: left; white-space: pre-wrap; }
.mri-table .mri-total { font-weight: bold; }
.mri-footer { display: flex; align-items: flex-end; justify-content: space-between; margin-top: 5mm; font-weight: bold; break-inside: avoid; }
.mri-footer .mri-line { width: 100mm; margin-left: 60mm; }
`;

export function MaterialReceivingInspectionPaper({ record }: { record: MaterialReceivingInspection }) {
  const { company, factoryName } = useDocumentHeading();
  const groups = INSPECTION_GROUPS.map((config, position) => ({
    ...config, position, ...record.groups[config.key], totals: summarizeInspection(record.groups[config.key]), widths: columnWidths[config.key],
  }));
  const gap = (position: number) => position > 0 && <td className="mri-gap" />;
  return (
    <article className="mri-paper">
      <h2>{company ? `${company} (${factoryName})` : factoryName}</h2>
      <h2>{INSPECTION_TITLE}</h2>
      <div className="mri-meta">
        <div className="mri-line">วันที่รับ <span>{formatThaiDate(record.receive_date)}</span></div>
        <div className="mri-line">จำนวน <span>{inspectionQuantity(record)}</span></div>
        <div className="mri-line">เลขที่ PR/PO <span>{record.doc_no}</span></div>
        <div />
        <div className="mri-line">ผู้ส่งมอบ <span>{record.supplier}</span></div>
      </div>
      <table className="mri-table">
        <colgroup>
          {groups.map(({ key, position, fields, widths: [number, measurement, pass, fail, note] }) => (
            <Fragment key={key}>
              {position > 0 && <col style={{ width: "1%" }} />}
              {[number, ...fields.map(() => measurement), pass, fail, note].map((width, index) => <col key={index} style={{ width: `${width}%` }} />)}
            </Fragment>
          ))}
        </colgroup>
        <thead>
          <tr>
            {groups.map(({ key, position, title, fields, totals }) => (
              <Fragment key={key}>
                {gap(position)}
                <th className="mri-title" colSpan={fields.length + 4}>{title}{totals.checked > 0 && <span>ตรวจ {totals.checked} ชิ้น</span>}</th>
              </Fragment>
            ))}
          </tr>
          <tr>
            {groups.map(({ key, position, specLabel, spec, fields }) => {
              const [firstLine, ...otherLines] = spec.trim().split(/\r?\n/);
              return (
                <Fragment key={key}>
                  {gap(position)}
                  <th className="mri-number mri-top mri-left">ลำดับ</th>
                  <th className="mri-spec mri-top mri-right" colSpan={fields.length + 3}>
                    <div className="mri-line">{specLabel} <span>{firstLine}</span></div>
                    <div className="mri-spec-more">{otherLines.join("\n")}</div>
                  </th>
                </Fragment>
              );
            })}
          </tr>
          <tr>
            {groups.map(({ key, position, fields }) => (
              <Fragment key={key}>
                {gap(position)}
                <th className="mri-number-end mri-left">ที่</th>
                {fields.map((field) => <th key={field}>{MEASUREMENT_LABELS[field]}</th>)}
                <th>ผ่าน</th><th>ไม่ผ่าน</th><th className="mri-right">หมายเหตุ</th>
              </Fragment>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: INSPECTION_ROW_COUNT }, (_, index) => {
            const edge = index === INSPECTION_ROW_COUNT - 1 ? " mri-bottom" : "";
            return (
              <tr key={index}>
                {groups.map(({ key, position, fields, rows }) => {
                  const row = rows[index];
                  return (
                    <Fragment key={key}>
                      {gap(position)}
                      <td className={`mri-left${edge}`}>{index + 1}</td>
                      {fields.map((field) => <td key={field} className={edge}>{row?.measurements[field]}</td>)}
                      <td className={edge}>{row?.result === "pass" ? "✓" : ""}</td>
                      <td className={edge}>{row?.result === "fail" ? "✓" : ""}</td>
                      <td className={`mri-note mri-right${edge}`}>{row?.note}</td>
                    </Fragment>
                  );
                })}
              </tr>
            );
          })}
          <tr>
            {groups.map(({ key, position, fields, totals }) => (
              <Fragment key={key}>
                {gap(position)}
                <td className="mri-none" colSpan={fields.length - 1} />
                <td className="mri-total mri-left mri-bottom" colSpan={2}>สรุปผล</td>
                <td className="mri-total mri-bottom">{totals.pass || ""}</td>
                <td className="mri-total mri-right mri-bottom">{totals.fail || ""}</td>
                <td className="mri-none" />
              </Fragment>
            ))}
          </tr>
        </tbody>
      </table>
      <footer className="mri-footer">
        <div className="mri-line">ผู้ตรวจรับ <span>{record.inspector}</span></div>
        <div>{INSPECTION_FORM_CODE}</div>
      </footer>
    </article>
  );
}
