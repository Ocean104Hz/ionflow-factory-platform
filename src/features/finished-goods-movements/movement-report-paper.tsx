"use client";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";

import { useEffect, useRef, type Ref } from "react";
import { useReactToPrint } from "react-to-print";
import { Printer } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/src/components/ui/dialog";
import { formatThaiDate } from "@/src/lib/date/thai-date";
import { formatQuantity, paperPages, productTypes, type MovementReport, type ProductType } from "./movement-report-domain";

export const formCode = "FR-P2-07/Rev.01";
const columns = [["NO.", 4.5], ["รหัส", 10.5], ["รายการ", 40], ["หน่วย", 5.5], ["ยอดยกมา", 7], ["ผลิต (+)", 7], ["จ่าย (-)", 7], ["คงเหลือ", 7], ["หมายเหตุ", 11.5]] as const;
const cell = "border border-black px-1 align-middle leading-tight";

function PaperCheckbox({ type, selected }: { type: ProductType; selected: ProductType }) {
  return <span className="inline-flex items-center gap-2">{productTypes[type]}
    <span className="inline-flex h-[3.5mm] w-[6mm] items-center justify-center border border-black text-[11px] leading-none">{type === selected ? "✓" : ""}</span></span>;
}

export function MovementReportPaper({ report, ref }: { report: MovementReport; ref?: Ref<HTMLDivElement> }) {
  const { company, factoryName } = useDocumentHeading();
  return (
    <div ref={ref} className="space-y-5 text-black print:space-y-0">
      {paperPages(report.lines).map((rows, page) => (
        <article key={page} className="mx-auto box-border flex min-h-[297mm] w-[210mm] flex-col bg-white p-[8mm] text-[10px] shadow-md print:m-0 print:min-h-[280mm] print:w-[194mm] print:break-after-page print:p-0 print:shadow-none last:print:break-after-auto">
          <header className="space-y-1 text-center text-[12px] font-bold">
            {company && <p>{company}</p>}
            <p>{factoryName}</p>
            <h2>ใบรายงานการบันทึก รับ-จ่าย สินค้าสำเร็จรูป</h2>
            <div className="grid grid-cols-[1fr_auto_1fr] items-end pb-2">
              <span />
              <span className="flex gap-10"><PaperCheckbox type="FACTORY" selected={report.productType} /><PaperCheckbox type="ODM" selected={report.productType} /></span>
              <span className="text-right">วันที่ <span className="inline-block min-w-[24mm] border-b border-black text-center font-normal">{formatThaiDate(report.date)}</span></span>
            </div>
          </header>
          <table className="w-full table-fixed border-collapse border-2 border-black">
            <colgroup>{columns.map(([label, width]) => <col key={label} style={{ width: `${width}%` }} />)}</colgroup>
            <thead><tr className="h-[6mm]">{columns.map(([label]) => <th key={label} scope="col" className={`${cell} text-center font-bold`}>{label}</th>)}</tr></thead>
            <tbody>
              {rows.map((row, index) => row.kind === "group" ? (
                <tr key={index} className="h-[6mm] break-inside-avoid">
                  <td className={cell} /><td className={cell} /><td className={`${cell} font-bold`}>{row.name}</td>
                  {columns.slice(3).map(([label]) => <td key={label} className={cell} />)}
                </tr>
              ) : (
                <tr key={index} className="h-[6mm] break-inside-avoid">
                  <td className={`${cell} text-center`}>{row.no}</td>
                  <td className={`${cell} text-center wrap-break-word`}>{row.line?.code}</td>
                  <td className={`${cell} wrap-break-word`}>{row.line?.name}</td>
                  <td className={`${cell} text-center wrap-break-word`}>{row.line?.unit}</td>
                  {(["opening", "produced", "issued", "remaining"] as const).map((key) =>
                    <td key={key} className={`${cell} text-center tabular-nums wrap-break-word`}>{row.line ? formatQuantity(row.line[key]) : ""}</td>)}
                  <td className={`${cell} wrap-break-word`}>{row.line?.remark}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <footer className="mt-auto grid grid-cols-[1fr_1fr_auto] items-end gap-6 pt-[6mm] text-center">
            {[["ผู้จัดทำ", report.preparedBy], ["ผู้ตรวจสอบ", report.checkedBy]].map(([label, name]) => (
              <div key={label}><p className="mx-auto min-h-[5mm] w-[40mm] border-b border-dashed border-black">{name}</p><p className="pt-1">{label}</p></div>
            ))}
            <p className="font-bold">{formCode}</p>
          </footer>
        </article>
      ))}
    </div>
  );
}

export function MovementReportDialog({ report, onClose, onPrint }: { report: MovementReport | null; onClose: () => void; onPrint: (report: MovementReport) => void }) {
  return (
    <Dialog open={report !== null} onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="factory-itech-theme flex max-h-[90dvh] flex-col sm:max-w-5xl">
        {report && <>
          <DialogHeader>
            <DialogTitle>ใบรายงานรับ-จ่ายสินค้าสำเร็จรูป · {report.documentNumber}</DialogTitle>
            <DialogDescription>{formCode} · {productTypes[report.productType]} · {formatThaiDate(report.date)}</DialogDescription>
          </DialogHeader>
          <div className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/40 p-4" tabIndex={0} role="region" aria-label="ตัวอย่างใบรายงาน">
            <MovementReportPaper report={report} />
          </div>
          <DialogFooter><Button type="button" className="factory-itech-button-primary" onClick={() => onPrint(report)}><Printer />พิมพ์เอกสาร</Button></DialogFooter>
        </>}
      </DialogContent>
    </Dialog>
  );
}

/** Mount to print once; onDone receives a message only when printing could not start. */
export function MovementReportPrint({ report, onDone }: { report: MovementReport; onDone: (error?: string) => void }) {
  const { factoryName } = useDocumentHeading();
  const paper = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const print = useReactToPrint({
    contentRef: paper,
    documentTitle: `${report.documentNumber}-${report.productType}`,
    pageStyle: "@page { size: A4 portrait; margin: 8mm; } @media print { html, body { margin: 0 !important; padding: 0 !important; background: white !important; } }",
    onAfterPrint: () => onDone(),
    onPrintError: () => onDone("ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง"),
  });
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;
      if (!factoryName) return onDone("ข้อมูลโรงงานยังไม่พร้อมพิมพ์");
      print();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [factoryName, onDone, print]);
  return <div hidden><MovementReportPaper ref={paper} report={report} /></div>;
}
