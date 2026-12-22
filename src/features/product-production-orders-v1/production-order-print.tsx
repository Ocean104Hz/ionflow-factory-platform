"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { ProductionOrderPaper } from "./production-order-paper";
import type { ProductionOrderV1 } from "./types";

const pageStyle = `
@page { size: A4 portrait; margin: 9mm 11.5mm 12mm; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: white; color: black; }
  .prd-print-root { width: 187mm; margin: 0 auto; font-family: "TH Sarabun New", "Noto Sans Thai", Tahoma, sans-serif; font-size: 10px; line-height: 1.15; color: black; }
  .prd-print-root * { box-sizing: border-box; }
  .prd-print-page { width: 100%; break-after: page; }
  .prd-print-page:last-child { break-after: auto; }
  .prd-print-header { position: relative; min-height: 7mm; display: grid; grid-template-columns: 1fr 1fr 1fr; align-items: start; }
  .prd-print-header h1 { grid-column: 2; margin: 0; text-align: center; font-size: 16px; font-weight: bold; }
  .prd-print-number { text-align: right; }
  .prd-print-number span, .prd-print-meta span { display: inline-block; min-width: 24mm; border-bottom: 0.7px solid black; text-align: center; overflow-wrap: anywhere; }
  .prd-print-meta { display: grid; grid-template-columns: 1.35fr 0.8fr 1fr; gap: 2mm; align-items: end; margin: 1mm 0 3mm; }
  .prd-print-meta > div { min-width: 0; }
  .prd-print-meta > div:nth-child(2) { text-align: center; }
  .prd-print-meta > div:last-child { text-align: right; }
  .prd-print-table { border-collapse: collapse; table-layout: fixed; width: 100%; font-size: 9px; }
  .prd-print-table th, .prd-print-table td { border: 0.7px solid black; text-align: center; vertical-align: middle; overflow-wrap: anywhere; padding: 0.3mm; white-space: pre-wrap; }
  .prd-print-table th { font-weight: normal; height: 4mm; }
  .prd-print-table tbody td { height: 6mm; }
  .prd-print-table tfoot td { height: 6mm; }
  .prd-print-table tr { break-inside: avoid; }
  .prd-print-table thead { display: table-header-group; }
  .prd-print-table tfoot { display: table-row-group; }
  .prd-print-footer { margin-top: 3mm; break-inside: avoid; }
  .prd-print-note { min-height: 9mm; border-bottom: 0.7px solid black; white-space: pre-wrap; overflow-wrap: anywhere; }
  .prd-print-note > span:first-child { font-weight: bold; }
  .prd-print-signers { display: grid; grid-template-columns: 1fr 1fr; column-gap: 32mm; row-gap: 2mm; margin: 3mm 15mm 0; text-align: center; }
  .prd-print-signature { min-height: 5mm; border-bottom: 0.7px solid black; overflow-wrap: anywhere; white-space: pre-wrap; }
  .prd-print-iso { text-align: right; margin-top: 1mm; }
  .prd-print-page-number { text-align: right; font-size: 9px; }
}
`;

export function ProductionOrderPrint({ order, onFinish }: { order: ProductionOrderV1; onFinish: (error?: string) => void }) {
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
    documentTitle: order.documentNumber,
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
  return <div hidden><div ref={contentRef} className="prd-print-root"><ProductionOrderPaper order={order} /></div></div>;
}
