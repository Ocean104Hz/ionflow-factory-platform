"use client";
import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { useBranding } from "@/src/components/factory/branding-provider";
import { NCReportPrintSheet, ncPrintPageStyle } from "./nc-report-print-sheet";
import type { NCReport } from "./nc-report-types";

type PrintFinish = (message?: string) => void;

function NCPrintRequest({ report, onClose, isSample }: {
  report: NCReport;
  onClose: PrintFinish;
  isSample: boolean;
}) {
  const { branding } = useBranding();
  const contentRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const finished = useRef(false);
  const finish = useCallback((message?: string) => {
    if (finished.current) return;
    finished.current = true;
    onClose(message);
  }, [onClose]);
  const print = useReactToPrint({
    contentRef,
    pageStyle: ncPrintPageStyle,
    ignoreGlobalStyles: true,
    documentTitle: `${isSample ? "SAMPLE-" : ""}NC-${report.doc_no.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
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
      <NCReportPrintSheet report={report} factoryName={branding.factoryName} logoDataUrl={branding.logoDataUrl} isSample={isSample} contentRef={contentRef} />
    </div>
  );
}

// Retain the existing call site; there is no application preview dialog.
export function NCReportPrintPreview({ report, onClose, isSample = false }: {
  report: NCReport | null;
  onClose: PrintFinish;
  isSample?: boolean;
}) {
  return report ? <NCPrintRequest key={report.id} report={report} onClose={onClose} isSample={isSample} /> : null;
}
