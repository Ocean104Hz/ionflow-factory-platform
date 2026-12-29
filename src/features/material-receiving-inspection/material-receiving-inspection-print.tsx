"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";
import type { MaterialReceivingInspection } from "./material-receiving-inspection-domain";
import { inspectionPaperStyles, MaterialReceivingInspectionPaper } from "./material-receiving-inspection-paper";

/** Mount to print once; onFinish receives a message only when printing could not start. */
export function MaterialReceivingInspectionPrint({ record, onFinish }: {
  record: MaterialReceivingInspection;
  onFinish: (error?: string) => void;
}) {
  const { factoryName } = useDocumentHeading();
  const contentRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const finished = useRef(false);
  const finish = useCallback((error?: string) => {
    if (finished.current) return;
    finished.current = true;
    onFinish(error);
  }, [onFinish]);
  const print = useReactToPrint({
    contentRef, pageStyle: inspectionPaperStyles, ignoreGlobalStyles: true,
    documentTitle: `Material-Receiving-Inspection-${record.document_no || record.doc_no}`,
    onAfterPrint: () => finish(),
    onPrintError: () => finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"),
  });
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;
      if (!factoryName) { finish("ข้อมูลโรงงานยังไม่พร้อมพิมพ์"); return; }
      try { print(); } catch { finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"); }
    });
    return () => window.cancelAnimationFrame(frame);
  }, [factoryName, finish, print]);
  return <div hidden><div ref={contentRef}><MaterialReceivingInspectionPaper record={record} /></div></div>;
}
