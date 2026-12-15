import type { ReactNode, Ref } from "react";
import {
  analysisItems, typeOptions, formOptions, logDate, labSampleNote,
  type SubmissionLog,
} from "./submission_log_domain";

export const submissionLogPrintPageStyle = `
@page { size: A4 portrait; margin: 4mm; }
html,body { margin:0; padding:0; background:white; color:black; }
.submission-log-print, .submission-log-print * { box-sizing:border-box; }
.submission-log-print { width:202mm; max-width:100%; margin:0 auto; color:#000; background:#fff; font-family:"TH Sarabun New", "Sarabun", Tahoma, Arial, sans-serif; font-size:9pt; line-height:1.28; overflow-wrap:break-word; }
.submission-log-print h1 { margin:0 0 2mm; text-align:center; font-size:14pt; line-height:1.3; }
.submission-log-print h2 { margin:0 0 1mm; font-size:10pt; break-after:avoid; }
.submission-log-print .section { border:1px solid #555; padding:2mm 2.5mm; margin-top:1.5mm; }
.submission-log-print .grid { display:grid; grid-template-columns:minmax(0,1fr) minmax(0,1fr); gap:1mm 3mm; }
.submission-log-print .sender-grid { grid-template-columns:minmax(0,1.65fr) minmax(0,1fr); }
.submission-log-print .line { display:flex; align-items:baseline; gap:2mm; margin:0.6mm 0; }
.submission-log-print .label { flex:none; font-weight:500; }
.submission-log-print .value { flex:1; min-width:0; min-height:4mm; border-bottom:1px solid #777; white-space:pre-wrap; overflow-wrap:break-word; }
.submission-log-print .choices { display:flex; gap:1mm 3mm; align-items:flex-start; flex-wrap:wrap; margin:1mm 0; }
.submission-log-print .choice { display:inline-flex; align-items:flex-start; gap:1mm; min-width:0; }
.submission-log-print .box { width:3mm; height:3mm; border:1px solid #555; flex:none; text-align:center; line-height:2.7mm; font-size:9pt; margin-top:.3mm; }
.submission-log-print .analysis { width:100%; table-layout:fixed; border-collapse:collapse; font-size:8.5pt; }
.submission-log-print .analysis td { width:33.333%; vertical-align:top; padding:.45mm 1mm; }
.submission-log-print .analysis tr { break-inside:avoid; }
.submission-log-print .note { margin:1mm 0; font-size:8pt; line-height:1.25; }
.submission-log-print .sign { margin-top:1.5mm; }
.submission-log-print .subhead { font-weight:600; margin:1mm 0; }
.submission-log-print p { margin:0; }
`;

function Line({ label, children }: { label: string; children?: ReactNode }) {
  return <div className="line"><span className="label">{label}</span><span className="value">{children}</span></div>;
}
function Choice({ checked, children }: { checked: boolean; children: ReactNode }) {
  return <span className="choice"><span className="box" aria-hidden="true">{checked ? "✓" : ""}</span><span>{children}</span></span>;
}
function dateText(value?: string) {
  return value ? logDate(value) : "";
}

export function SubmissionLogPrintSheet({ row, contentRef }: {
  row: SubmissionLog;
  contentRef?: Ref<HTMLDivElement>;
}) {
  const staff = row.staff_section;
  const receive = row.quantity.receive_result;
  return (
    <div className="submission-log-print" ref={contentRef}>
      <h1>แบบบันทึกการนำส่งตัวอย่างวิเคราะห์</h1>
      <section className="section">
        <h2>รายละเอียดผู้นำส่งตัวอย่าง</h2>
        <div className="grid sender-grid">
          <div>
            <Line label="ชื่อผู้ส่ง">{row.requester_name}</Line>
            <Line label="ที่อยู่">{row.requester_address}</Line>
            <Line label="โทรศัพท์">{row.requester_phone}</Line>
            <Line label="อีเมล">{row.requester_email}</Line>
          </div>
          <div>
            <Line label="เลขที่คำขอ">{row.doc_no}</Line>
            <Line label="วันที่เอกสาร">{dateText(row.doc_date)}</Line>
            <Line label="รหัสตัวอย่าง">{row.sample_code}</Line>
          </div>
        </div>
      </section>
      <section className="section">
        <h2>รายละเอียดตัวอย่าง</h2>
        <Line label="ชื่อตัวอย่าง">{row.sample_name}</Line>
        <Line label="ลักษณะตัวอย่าง">{row.sample_characteristics}</Line>
        <div className="choices"><span className="label">ประเภทตัวอย่าง</span>
          {typeOptions.map(([key, label]) => <Choice key={key} checked={key === "other" ? row.sample_type.other_detail !== null : row.sample_type[key]}>{label}{key === "other" && row.sample_type.other_detail !== null ? ` ${row.sample_type.other_detail}` : ""}</Choice>)}
        </div>
        <div className="choices"><span className="label">ชนิด</span>
          {formOptions.map(([key, label]) => <Choice key={key} checked={key === "other" ? row.sample_form.other_detail !== null : row.sample_form[key]}>{label}{key === "other" && row.sample_form.other_detail !== null ? ` ${row.sample_form.other_detail}` : ""}</Choice>)}
        </div>
      </section>
      <section className="section">
        <h2>รายการตรวจวิเคราะห์</h2>
        <table className="analysis"><tbody>
          {Array.from({ length: 11 }, (_, index) => (
            <tr key={index}>
              {[index, index + 11, index + 22].map((position) => {
                const item = analysisItems[position];
                return <td key={position}>{item && <Choice checked={row.requested_items[item[0]]}>{position + 1}. {item[1]}{item[0] === "other" && row.requested_items.other ? ` ${row.requested_items.other_detail}` : ""}</Choice>}</td>;
              })}
            </tr>
          ))}
        </tbody></table>
      </section>
      <section className="section">
        <h2>ปริมาณและการรับผลทดสอบ</h2>
        <div className="grid">
          <Line label="ปริมาณ">{row.quantity.amount} (กิโลกรัม / กรัม)</Line>
          <Line label="ภาชนะบรรจุ">{row.quantity.packaging}</Line>
        </div>
        <p className="note">{labSampleNote}</p>
        <div className="choices"><Choice checked={receive.sample_return}>ขอรับคืนตัวอย่าง</Choice><Choice checked={receive.not_return}>ไม่รับคืนตัวอย่าง</Choice></div>
        <div className="choices"><span className="label">วิธีรับผลทดสอบ</span><Choice checked={receive.pick_up}>มารับด้วยตัวเอง</Choice><Choice checked={receive.mail}>ไปรษณีย์</Choice></div>
        <p className="note">รายงานผลการทดสอบจัดทำเป็นฉบับภาษาไทยเท่านั้น เว้นแต่รายการวิเคราะห์เป็นภาษาอังกฤษ</p>
        <div className="grid sign"><Line label="ลงชื่อผู้ส่งตัวอย่าง">{row.sender_sign.signer_name}</Line><Line label="วันที่">{dateText(row.sender_sign.signed_date)}</Line></div>
      </section>
      <section className="section">
        <h2>สำหรับเจ้าหน้าที่</h2>
        <div className="choices"><span className="label">สภาพตัวอย่าง</span><Choice checked={staff.sample_condition.normal}>ปกติ</Choice><Choice checked={staff.sample_condition.abnormal}>ผิดปกติ</Choice></div>
        {staff.sample_condition.abnormal && <Line label="รายละเอียดความผิดปกติ">{staff.sample_condition.abnormal_detail}</Line>}
        <div className="grid sign"><Line label="ลงชื่อผู้รับตัวอย่าง">{staff.received_by}</Line><Line label="วันที่">{dateText(staff.received_date)}</Line></div>
        <div className="choices"><span className="label">การรับงาน</span><Choice checked={staff.job_acceptance.accepted}>พร้อมรับงาน</Choice><Choice checked={staff.job_acceptance.rejected}>ไม่พร้อมรับงาน</Choice></div>
        {staff.job_acceptance.rejected && <Line label="เหตุผลที่ไม่พร้อมรับงาน">{staff.job_acceptance.reject_reason}</Line>}
        <div className="grid sign"><Line label="ลงชื่อผู้ทบทวน">{staff.accepted_by}</Line><Line label="วันที่">{dateText(staff.accepted_date)}</Line></div>
      </section>
    </div>
  );
}
