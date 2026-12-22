"use client";

import { useRef, useState } from "react";
import { Printer } from "lucide-react";
import { useReactToPrint } from "react-to-print";

import { Button } from "@/src/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/src/components/ui/dialog";

import type { PackingSummary } from "./packing-summary-domain";
import { PackingSummaryPrint } from "./packing-summary-print";

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  record: PackingSummary;
  reportNumbers: string[];
};

const PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 12mm;
  }
`;

export function PackingSummaryPrintPreview({
  open,
  onOpenChange,
  record,
  reportNumbers,
}: Props) {
  const contentRef = useRef<HTMLDivElement>(null);

  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");

  const handlePrint = useReactToPrint({
    contentRef,

    documentTitle: `ใบแจ้งสั่งแพ็คสินค้า-${record.documentNo}`,

    pageStyle: PRINT_PAGE_STYLE,

    onBeforePrint: async () => {
      setPrintError("");
      setPrinting(true);
    },

    onAfterPrint: () => {
      setPrinting(false);
    },

    onPrintError: () => {
      setPrinting(false);
      setPrintError(
        "ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง",
      );
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    if (printing) return;

    if (!nextOpen) {
      setPrintError("");
    }

    onOpenChange(nextOpen);
  }

  function handlePrintClick() {
    if (printing) return;

    if (!contentRef.current) {
      setPrintError(
        "ไม่พบข้อมูลเอกสารสำหรับพิมพ์",
      );

      return;
    }

    setPrintError("");
    setPrinting(true);

    handlePrint();
  }

  return (
    <Dialog
      open={open}
      onOpenChange={handleOpenChange}
    >
      <DialogContent
        variant="preview"
        showCloseButton={!printing}
        onEscapeKeyDown={(event) => {
          if (printing) {
            event.preventDefault();
          }
        }}
        onInteractOutside={(event) => {
          if (printing) {
            event.preventDefault();
          }
        }}
      >
        {/* Preview header */}
        <DialogHeader className="shrink-0 pr-8">
          <DialogTitle>
            ตัวอย่างก่อนพิมพ์ใบแจ้งสั่งแพ็คสินค้า
          </DialogTitle>

          <DialogDescription>
            เลขที่เอกสาร {record.documentNo} ·
            กระดาษ A4 แนวตั้ง
          </DialogDescription>
        </DialogHeader>

        {/* Document preview */}
        <div
          role="region"
          tabIndex={0}
          aria-label="ตัวอย่างเอกสารก่อนพิมพ์"
          className="
            min-h-0 flex-1 overflow-auto
            rounded-lg border border-border
            bg-muted/50 p-3 sm:p-6
          "
        >
          <div className="mx-auto w-max min-w-full">
            <div className="mx-auto w-fit shadow-sm">
              <PackingSummaryPrint
                ref={contentRef}
                record={record}
                reportNumbers={reportNumbers}
              />
            </div>
          </div>
        </div>

        {/* Print error */}
        {printError && (
          <p
            role="alert"
            className="shrink-0 text-sm text-destructive"
          >
            {printError}
          </p>
        )}

        {/* Preview actions */}
        <DialogFooter className="shrink-0 border-t pt-4">
          <Button
            type="button"
            variant="outline"
            disabled={printing}
            onClick={() => handleOpenChange(false)}
          >
            ปิดพรีวิว
          </Button>

          <Button
            type="button"
            disabled={printing}
            onClick={handlePrintClick}
          >
            <Printer
              className="size-4"
              aria-hidden="true"
            />

            {printing
              ? "กำลังเตรียมเอกสาร..."
              : "พิมพ์เอกสาร"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}