"use client";
import { useRef, useState, type ReactNode } from "react";
import { useReactToPrint } from "react-to-print";
import { Printer } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Dialog, DialogTrigger, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter, DialogClose } from "@/src/components/ui/dialog";
import { useBranding } from "@/src/components/factory/branding-provider";
import { PaperPrintSheet, paperPrintStyles, paperPrintPageStyle } from "./paper-print-sheet";
import type { PaperRecord } from "./paper-domain";

export function PaperPrintDialog({ record, open, onOpenChange, title, trigger }: {
  record: PaperRecord;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  trigger?: ReactNode;
}) {
  const { branding } = useBranding();
  const contentRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");
  const [printing, setPrinting] = useState(false);
  const print = useReactToPrint({
    contentRef,
    pageStyle: paperPrintPageStyle,
    ignoreGlobalStyles: true,
    documentTitle: `QC-${record.number.replace(/[^a-zA-Z0-9_-]/g, "_")}`,
    onAfterPrint: () => setPrinting(false),
    onPrintError: () => {
      setError("ไม่สามารถเปิดหน้าต่างพิมพ์ได้");
      setPrinting(false);
    },
  });
  return (
    <Dialog open={open} onOpenChange={next => { if (next) setError(""); onOpenChange(next); }}>
      {trigger && <DialogTrigger asChild>{trigger}</DialogTrigger>}
      <DialogContent variant="preview">
        <DialogHeader className="pr-8"><DialogTitle>{title}</DialogTitle><DialogDescription>กระดาษต่อเนื่อง 9 × 5.5 นิ้ว · ข้อมูลจากเอกสารที่บันทึกแล้ว</DialogDescription></DialogHeader>
        <style>{paperPrintStyles}</style>
        <div className="min-h-0 w-full flex-1 overflow-auto rounded-md border bg-white p-4" role="region" aria-label="ตัวอย่างก่อนพิมพ์">
          <PaperPrintSheet record={record} factoryName={branding.factoryName} contentRef={contentRef}/>
        </div>
        {error && <p role="alert" className="text-danger">{error}</p>}
        <DialogFooter><DialogClose asChild><Button type="button" variant="outline">ปิด</Button></DialogClose><Button type="button" disabled={printing} onClick={() => {
          if (!contentRef.current) { setError("เอกสารยังไม่พร้อมพิมพ์"); return; }
          setError(""); setPrinting(true); print();
        }}><Printer/>พิมพ์ / บันทึก PDF</Button></DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function PaperPrintPreview({ record }: { record: PaperRecord }) {
  const [open, setOpen] = useState(false);
  return <PaperPrintDialog record={record} open={open} onOpenChange={setOpen} title="ตัวอย่างใบตรวจสอบคุณภาพวัตถุดิบก่อนพิมพ์" trigger={<Button type="button" variant="outline"><Printer/>พิมพ์ใบตรวจสอบ</Button>}/>;
}
