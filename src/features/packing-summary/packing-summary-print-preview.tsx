"use client";

import { useCallback, useRef } from "react";
import { useReactToPrint } from "react-to-print";

import type { PackingSummary } from "./packing-summary-domain";
import {
  PACKING_SUMMARY_PAGE_STYLE,
  PackingSummaryPrint,
} from "./packing-summary-print";

type Props = {
  record: PackingSummary;
  onClose: () => void;
};

/** Mount to open the browser print dialog directly, as i-Tech does. */
export function PackingSummaryPrintPreview({ record, onClose }: Props) {
  const contentRef = useRef<HTMLDivElement>(null);

  const print = useReactToPrint({
    contentRef,
    documentTitle: `PackingSummary_${record.documentNo || "Document"}`,
    pageStyle: PACKING_SUMMARY_PAGE_STYLE,
    onAfterPrint: onClose,
    onPrintError: () => {
      window.alert("ไม่สามารถพิมพ์เอกสารได้ กรุณาลองใหม่อีกครั้ง");
      onClose();
    },
  });

  const handleReady = useCallback(() => print(), [print]);

  // Off-screen rather than hidden: page fitting needs real element heights.
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none invisible fixed top-0 left-[-10000px] w-[23cm] bg-white"
    >
      <PackingSummaryPrint
        ref={contentRef}
        record={record}
        onReady={handleReady}
      />
    </div>
  );
}
