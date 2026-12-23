
"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";

import type { FinishedGoodsOrder } from "./finished-goods-order-domain";
import { FinishedGoodsOrderPaper } from "./finished-goods-order-paper";

const PRINT_PAGE_STYLE = `
  @page {
    size: A5 landscape;
    margin: 5mm;
  }

  @media print {
    html,
    body {
      margin: 0 !important;
      padding: 0 !important;
      background: white !important;
      color: black !important;
    }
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
  const startedRef = useRef(false);
  const finishedRef = useRef(false);

  const finishPrint = useCallback(
    (error?: string) => {
      if (finishedRef.current) return;

      finishedRef.current = true;

      if (error) {
        window.alert(error);
      }

      onOpenChange(false);
    },
    [onOpenChange],
  );

  const handlePrint = useReactToPrint({
    contentRef: paperRef,

    documentTitle: `ใบสั่งผลิตสินค้าสำเร็จรูป-${order.documentNumber}`,

    pageStyle: PRINT_PAGE_STYLE,

    onAfterPrint: () => {
      finishPrint();
    },

    onPrintError: () => {
      finishPrint(
        "ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง",
      );
    },
  });

  useEffect(() => {
    if (!open) return;

    const frame = window.requestAnimationFrame(() => {
      if (startedRef.current) return;

      startedRef.current = true;

      if (!paperRef.current) {
        finishPrint("เอกสารยังไม่พร้อมพิมพ์");
        return;
      }

      try {
        handlePrint();
      } catch {
        finishPrint("ไม่สามารถเปิดหน้าต่างพิมพ์ได้");
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [open, handlePrint, finishPrint]);

  return (
    <div hidden>
      <FinishedGoodsOrderPaper
        ref={paperRef}
        order={order}
      />
    </div>
  );
}
