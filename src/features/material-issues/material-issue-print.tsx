"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { MaterialIssuePaper } from "./material-issue-paper";
import type { MaterialIssueRecord } from "./material-issue-domain";

const pageStyle = `
@page { size: A5 landscape; margin: 5mm; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: white; color: black; }
  .mi-print-root { width: 200mm; margin: 0 auto; color: black; font-family: "TH Sarabun New", "Noto Serif Thai", Tahoma, serif; font-size: 10px; line-height: 1.2; }
  .mi-print-page { box-sizing: border-box; width: 100%; padding: 3mm 5mm 0; break-after: page; }
  .mi-print-page:last-child { break-after: auto; }
  .mi-print-header h2 { margin: 0 0 1.5mm; text-align: center; font-size: 13px; font-weight: bold; }
  .mi-print-meta { display: grid; grid-template-columns: 1fr 1fr; gap: 1mm 3mm; margin-bottom: 1.5mm; overflow-wrap: anywhere; }
  .mi-print-table { width: 100%; table-layout: fixed; border-collapse: collapse; border: 0.7px solid black; }
  .mi-print-table thead { display: table-header-group; }
  .mi-print-table th { border: 0.7px solid black; padding: 1mm 0.5mm; text-align: center; vertical-align: middle; overflow-wrap: anywhere; }
  .mi-print-table td { height: 6mm; padding: 0.4mm; border-left: 0.7px solid black; border-right: 0.7px solid black; border-bottom: 0.7px dotted black; text-align: center; vertical-align: middle; white-space: pre-wrap; overflow-wrap: anywhere; }
  .mi-print-table tbody tr:last-child td { border-bottom: 0.7px solid black; }
  .mi-print-table tr { break-inside: avoid; }
  .mi-print-table td.mi-print-name { text-align: left; }
  .mi-print-table td.mi-print-number { text-align: right; font-variant-numeric: tabular-nums; }
  .mi-print-footer { margin-top: 3mm; break-inside: avoid; }
  .mi-print-signatures { display: flex; justify-content: space-between; gap: 3mm; }
  .mi-print-signatures > div { display: flex; align-items: baseline; gap: 1mm; min-width: 0; flex: 1; }
  .mi-print-signatures span { flex: 1; min-width: 0; border-bottom: 1px dotted black; text-align: center; overflow-wrap: anywhere; }
  .mi-print-footer p { text-align: right; margin: 2mm 0 0; }
}
`;

export function MaterialIssuePrint({ record, onFinish }: {
  record: MaterialIssueRecord;
  onFinish: (error?: string) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const finished = useRef(false);
  const finish = useCallback((error?: string) => {
    if (finished.current) return;
    finished.current = true;
    onFinish(error);
  }, [onFinish]);
  const print = useReactToPrint({
    contentRef, pageStyle, ignoreGlobalStyles: true,
    documentTitle: `Material-Issue-${record.documentNo}`,
    onAfterPrint: () => finish(),
    onPrintError: () => finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"),
  });
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;
      if (!contentRef.current) { finish("เอกสารยังไม่พร้อมพิมพ์"); return; }
      try { print(); } catch { finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [print, finish]);
  return <div hidden><div ref={contentRef} className="mi-print-root"><MaterialIssuePaper record={record} /></div></div>;
}
