"use client";
import { useCallback, useEffect, useRef, useState, type Ref } from "react";
import { useReactToPrint } from "react-to-print";
import { Printer } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { useDocumentHeading } from "@/src/components/factory/branding-provider";
import { PaperPrintSheet, paperPrintPageStyle } from "./paper-print-sheet";
import type { PaperRecord } from "./paper-domain";

type PrintFinished = (message?: string) => void;

function usePaperPrint(record: PaperRecord, onFinish: PrintFinished) {
  const { factoryName, company } = useDocumentHeading();
  const contentRef = useRef<HTMLDivElement>(null);
  const print = useReactToPrint({
    contentRef,
    pageStyle: paperPrintPageStyle,
    ignoreGlobalStyles: true,
    documentTitle: `QC-${record.number.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    onAfterPrint: () => onFinish(),
    onPrintError: () => onFinish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"),
  });
  const startPrint = useCallback(() => {
    if (!contentRef.current || !factoryName) {
      onFinish("เอกสารยังไม่พร้อมพิมพ์");
      return;
    }
    try { print(); }
    catch { onFinish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"); }
  }, [print, onFinish, factoryName]);
  return { contentRef, factoryName, company, startPrint };
}

// The hidden wrapper is not copied by react-to-print; only the sheet is.
function HiddenPaperPrintSheet({ record, factoryName, company, contentRef }: {
  record: PaperRecord;
  factoryName: string;
  company: string;
  contentRef: Ref<HTMLDivElement>;
}) {
  return (
    <div hidden>
      <PaperPrintSheet record={record} factoryName={factoryName} company={company} contentRef={contentRef}/>
    </div>
  );
}

// The history action mounts this request with the selected saved document.
// Start after the ref is committed, and only once even under Strict Mode.
export function PaperPrintRequest({ record, onFinish }: {
  record: PaperRecord;
  onFinish: PrintFinished;
}) {
  const { contentRef, factoryName, company, startPrint } = usePaperPrint(record, onFinish);
  const started = useRef(false);
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;
      startPrint();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [startPrint]);
  return <HiddenPaperPrintSheet record={record} factoryName={factoryName} company={company} contentRef={contentRef}/>;
}

// Keep the existing detail-view button, but open the browser print dialog directly.
export function PaperPrintPreview({ record }: { record: PaperRecord }) {
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const finish = useCallback((message?: string) => {
    setPrinting(false);
    setError(message ?? "");
  }, []);
  const { contentRef, factoryName, company, startPrint } = usePaperPrint(record, finish);
  return (
    <>
      <Button type="button" variant="outline" disabled={printing} onClick={() => {
        setError("");
        setPrinting(true);
        startPrint();
      }}><Printer/>พิมพ์ใบตรวจสอบ</Button>
      <HiddenPaperPrintSheet record={record} factoryName={factoryName} company={company} contentRef={contentRef}/>
      {error && <p role="alert" className="text-danger">{error}</p>}
    </>
  );
}
