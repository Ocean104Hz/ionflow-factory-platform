"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import type { SubmissionLog } from "./submission_log_domain";
import { SubmissionLogPrintSheet, submissionLogPrintPageStyle } from "./submission_log_print_sheet";

export function SubmissionLogPrintRequest({ row, onFinish }: {
  row: SubmissionLog;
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
    contentRef,
    pageStyle: submissionLogPrintPageStyle,
    ignoreGlobalStyles: true,
    documentTitle: `LAB-${row.doc_no.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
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
  return <div hidden><SubmissionLogPrintSheet row={row} contentRef={contentRef}/></div>;
}
