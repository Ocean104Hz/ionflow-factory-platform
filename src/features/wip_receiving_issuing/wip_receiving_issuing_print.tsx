"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { WipReceivingIssuingPaper } from "./wip_receiving_issuing_paper";
import type { WipReceivingIssuingSheet } from "./wip_receiving_issuing_domain";


const pageStyle = `
@page {
  size: A5 landscape;
  margin: 5mm;
}

@media print {
  html, body {
    margin: 0 !important;
    padding: 0 !important;
    background: white;
    color: black;
  }

  .wip-print-root {
    width: 200mm;
    margin: 0 auto;
    color: black;
    font-family: "TH Sarabun New", "Noto Serif Thai", Tahoma, serif;
    font-size: 10px;
    line-height: 1.2;
  }

  .wip-print-page {
    box-sizing: border-box;
    width: 100%;
    padding: 3mm 5mm 0;
    break-after: page;
  }

  .wip-print-page:last-child {
    break-after: auto;
  }

  .wip-print-header h2 {
    margin: 0 0 1.5mm;
    text-align: center;
    font-size: 13px;
    font-weight: bold;
  }

  .wip-print-meta {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    gap: 2mm;
    margin: 0 0 1.5mm;
    overflow-wrap: anywhere;
  }

  .wip-print-date {
    text-align: right;
    flex-shrink: 0;
  }

  .wip-print-date span {
    display: inline-block;
    min-width: 35mm;
    border-bottom: 1px dotted black;
    text-align: center;
  }

  .wip-print-table {
    width: 100%;
    table-layout: fixed;
    border-collapse: collapse;
    border: 0.7px solid black;
  }

  .wip-print-table thead {
    display: table-header-group;
  }

  .wip-print-table th {
    border: 0.7px solid black;
    padding: 1mm 0.5mm;
    font-weight: bold;
    text-align: center;
    vertical-align: bottom;
    overflow-wrap: anywhere;
  }

  .wip-print-table td {
    height: 6mm;
    padding: 0.4mm;
    border-left: 0.7px solid black;
    border-right: 0.7px solid black;
    border-bottom: 0.7px dotted black;
    text-align: center;
    vertical-align: middle;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .wip-print-table tbody tr:last-child td {
    border-bottom: 0.7px solid black;
  }

  .wip-print-table tr {
    break-inside: avoid;
  }

  .wip-print-table td.wip-number {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  .wip-print-footer {
    margin-top: 3mm;
    break-inside: avoid;
  }

  .wip-print-signatures {
    display: flex;
    justify-content: space-between;
    gap: 5mm;
  }

  .wip-print-signatures > div {
    display: flex;
    align-items: baseline;
    gap: 1.5mm;
    width: 43%;
  }

  .wip-print-signatures span {
    flex: 1;
    border-bottom: 1px dotted black;
    text-align: center;
    overflow-wrap: anywhere;
  }

  .wip-print-footer p {
    text-align: right;
    font-weight: bold;
    margin: 2mm 0 0;
  }
}
`;

export function WipReceivingIssuingPrint({ sheet, onFinish }: {
  sheet: WipReceivingIssuingSheet;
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
    documentTitle: `WIP-${sheet.document_date}`,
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
  return <div hidden><div ref={contentRef} className="wip-print-root"><WipReceivingIssuingPaper sheet={sheet} /></div></div>;
}
