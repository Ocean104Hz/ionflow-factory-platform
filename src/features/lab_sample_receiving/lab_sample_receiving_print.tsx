"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { LabSampleReceivingPaper } from "./lab_sample_receiving_paper";
import type { LabSampleReceivingSheet } from "./lab_sample_receiving_domain";

// Only the saved paper is copied to the print iframe. Do not copy the
// application's global styles or its scrollable table/modal containers.
export const labReceivingPrintPageStyle = `
@page { size: A4 landscape; margin: 10mm; }
html,body { margin:0 !important; padding:0 !important; background:#fff; color:#000; }
.lab-receiving-print, .lab-receiving-print * { box-sizing:border-box; }
.lab-receiving-print { width:277mm; max-width:100%; margin:0 auto; color:#000; background:#fff; font-family:"TH Sarabun New","Sarabun",Tahoma,Arial,sans-serif; font-size:9px; line-height:1.25; }
.lab-receiving-print article { width:100%; margin:0; padding:3mm 4mm 2mm; break-after:page; }
.lab-receiving-print article:last-child { break-after:auto; }
.lab-receiving-print header { position:relative; min-height:13mm; margin-bottom:3mm; text-align:center; break-after:avoid; }
.lab-receiving-print header p, .lab-receiving-print header h2 { margin:0; font-weight:700; line-height:1.5; }
.lab-receiving-print header p:first-child { font-size:12px; }
.lab-receiving-print header h2 { font-size:13px; }
.lab-receiving-print header p:last-child { position:absolute; right:0; top:0; text-align:right; font-size:9px; font-weight:400; }
.lab-receiving-print [data-slot="table-container"] { width:100%; overflow:visible; }
.lab-receiving-print table { width:100%; table-layout:fixed; border-collapse:collapse; border-spacing:0; color:#000; text-indent:0; }
.lab-receiving-print col:nth-child(1),.lab-receiving-print col:nth-child(2) { width:5%; }
.lab-receiving-print col:nth-child(3) { width:13%; }
.lab-receiving-print col:nth-child(4) { width:9%; }
.lab-receiving-print col:nth-child(5),.lab-receiving-print col:nth-child(11) { width:8%; }
.lab-receiving-print col:nth-child(6) { width:20%; }
.lab-receiving-print col:nth-child(7),.lab-receiving-print col:nth-child(8) { width:7%; }
.lab-receiving-print col:nth-child(9),.lab-receiving-print col:nth-child(10),.lab-receiving-print col:nth-child(12) { width:6%; }
.lab-receiving-print thead { display:table-header-group; }
.lab-receiving-print tr { break-inside:avoid; }
.lab-receiving-print th,.lab-receiving-print td { border:0.5px solid #555; padding:0.8mm 0.9mm; vertical-align:middle; color:#000; background:#fff; overflow-wrap:anywhere; white-space:pre-wrap; font-size:9px; line-height:1.2; }
.lab-receiving-print th { font-weight:600; text-align:center; }
.lab-receiving-print td { height:6mm; text-align:left; }
.lab-receiving-print td:nth-child(1),.lab-receiving-print td:nth-child(2),.lab-receiving-print td:nth-child(4),.lab-receiving-print td:nth-child(9) { text-align:center; }
.lab-receiving-print footer { margin-top:2mm; text-align:right; font-size:9px; break-inside:avoid; }
`;

type Props = {
  sheet: LabSampleReceivingSheet;
  onFinish: (error?: string) => void;
};

export function LabSampleReceivingPrint({ sheet, onFinish }: Props) {
  const contentRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const finished = useRef(false);
  const finish = useCallback((error?: string) => {
    if (finished.current) return;
    finished.current = true;
    onFinish(error);
  }, [onFinish]);
  const print = useReactToPrint({
    contentRef,
    pageStyle: labReceivingPrintPageStyle,
    ignoreGlobalStyles: true,
    documentTitle: `${(sheet.doc_no || `LAB-${sheet.id}`).replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    onAfterPrint: () => finish(),
    onPrintError: () => finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"),
  });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;
      if (!contentRef.current) { finish("เอกสารยังไม่พร้อมพิมพ์"); return; }
      try { print(); }
      catch { finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [print, finish]);

  return (
    <div hidden>
      <div ref={contentRef} className="lab-receiving-print">
        <LabSampleReceivingPaper sheet={sheet} />
      </div>
    </div>
  );
}
