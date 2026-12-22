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

import type { FinishedGoodsOrder } from "./finished-goods-order-domain";

import { FinishedGoodsOrderPaper } from "./finished-goods-order-paper";

const PRINT_PAGE_STYLE = `
  @page {
    size: A4 portrait;
    margin: 10mm;
  }
`;

type Props = {
  order: FinishedGoodsOrder;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function FinishedGoodsOrderPrintPreview({
  order,
  open,
  onOpenChange,
}: Props) {
  const paperRef = useRef<HTMLDivElement>(null);

  const [printing, setPrinting] = useState(false);
  const [printError, setPrintError] = useState("");

  const handlePrint = useReactToPrint({
    contentRef: paperRef,

    documentTitle: `ใบสั่งผลิตสินค้าสำเร็จรูป-${order.documentNumber}`,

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

      setPrintError("ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง");
    },
  });

  function handleOpenChange(nextOpen: boolean) {
    if (printing) {
      return;
    }

    if (!nextOpen) {
      setPrintError("");
    }

    onOpenChange(nextOpen);
  }

  function handlePrintClick() {
    if (printing || !paperRef.current) {
      return;
    }

    setPrintError("");
    setPrinting(true);

    handlePrint();
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        variant="preview"
        showCloseButton={false}
        className="factory-itech-theme sm:max-w-5xl"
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
        <DialogHeader className="shrink-0">
          <DialogTitle>ตัวอย่างเอกสารก่อนพิมพ์</DialogTitle>

          <DialogDescription>FR-P2-04/Rev.00 · A4 แนวตั้ง</DialogDescription>
        </DialogHeader>

        <div
          role="region"
          tabIndex={0}
          aria-label="ตัวอย่างใบสั่งผลิตสินค้าสำเร็จรูป"
          className="min-h-0 flex-1 overflow-auto rounded-lg border border-border bg-muted/20 p-3"
        >
          <div className="min-w-max">
            <FinishedGoodsOrderPaper ref={paperRef} order={order} />
          </div>
        </div>

        {printError && (
          <p role="alert" className="shrink-0 text-sm text-destructive">
            {printError}
          </p>
        )}

        <DialogFooter className="shrink-0 gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={printing}
            onClick={() => handleOpenChange(false)}
          >
            ปิด
          </Button>

          <Button type="button" disabled={printing} onClick={handlePrintClick}>
            <Printer className="size-4" aria-hidden="true" />

            {printing ? "กำลังเตรียมเอกสาร..." : "พิมพ์เอกสาร"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
