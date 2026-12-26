"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { ProductionOrderPaper } from "./production-order-paper";
import type { ProductionOrderV1 } from "./types";

const pageStyle = `
@page { size: A4 portrait; margin: 9mm 11.5mm 10mm; }
@media print {
  html, body { margin: 0 !important; padding: 0 !important; background: white; color: black; }
  .prd-print-root { width: 187mm; margin: 0 auto; font-family: "TH Sarabun New", "Noto Serif Thai", Tahoma, serif; font-size: 17px; line-height: 1.2; color: black; }
  .prd-print-root * { box-sizing: border-box; }
  .prd-print-page { width: 100%; min-height: 275mm; display: flex; flex-direction: column; break-after: page; }
  .prd-print-page:last-child { break-after: auto; }
  .prd-print-header { position: relative; padding: 0 45mm; }
  .prd-print-header h1 { margin: 0; text-align: center; font-size: 18px; font-weight: normal; }
  .prd-print-number { position: absolute; right: 0; top: 0; }
  .prd-print-meta { display: grid; grid-template-columns: 15% 46% 19% 20%; row-gap: 3mm; align-items: center; margin: 5mm 0 2mm; text-align: center; }
  .prd-print-meta > div { min-width: 0; overflow-wrap: anywhere; }
  .prd-print-amount { font-size: 20px; }
  .prd-print-table { border-collapse: collapse; table-layout: fixed; width: 100%; border: 1px solid black; }
  .prd-print-table th, .prd-print-table td { border-left: 1px solid black; border-right: 1px solid black; height: 8mm; padding: 0 1mm; text-align: center; vertical-align: middle; overflow-wrap: anywhere; }
  .prd-print-table th { border-bottom: 1px solid black; font-weight: normal; }
  .prd-print-table tbody tr + tr td { border-top: 1px dotted black; }
  .prd-print-table tr { break-inside: avoid; }
  .prd-print-table td.prd-print-name { text-align: left; }
  .prd-print-table td.prd-print-quantity { text-align: right; }
  .prd-print-footer { margin-top: auto; padding-top: 6mm; break-inside: avoid; }
  .prd-print-signer { display: flex; justify-content: flex-end; align-items: flex-end; margin-right: 13mm; }
  .prd-print-signer span { min-width: 40mm; min-height: 6mm; border-bottom: 1px dotted black; text-align: center; }
  .prd-print-iso { text-align: right; margin-top: 7mm; }
  .prd-print-page-number { text-align: right; margin-bottom: 3mm; }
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
