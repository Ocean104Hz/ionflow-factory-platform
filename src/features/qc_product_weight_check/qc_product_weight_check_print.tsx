"use client";

import { useCallback, useEffect, useRef } from "react";
import { useReactToPrint } from "react-to-print";
import { QcProductWeightCheckPaper } from "./qc_product_weight_check_paper";
import type { QcProductWeightCheckDocument } from "./qc_product_weight_check_domain";

const pageStyle = `
  @page {
    size: A4 landscape;
    margin: 10mm;
  }

  @media print {
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      background: white;
      color: black;
      print-color-adjust: exact;
      -webkit-print-color-adjust: exact;
    }

    .qc-weight-print {
      width: 277mm;
      margin: 0 auto;
    }

    .qc-weight-print article {
      box-sizing: border-box;
      width: 277mm !important;
      min-height: 0 !important;
      margin: 0 auto !important;
      padding: 4mm 7mm !important;
      box-shadow: none !important;
      break-inside: avoid;
      break-after: page;
    }

    .qc-weight-print article:last-child {
      break-after: auto;
    }

    .qc-weight-print article section {
      margin-top: 2mm !important;
    }

    .qc-weight-print table th {
      height: auto !important;
      padding-top: 1mm !important;
      padding-bottom: 1mm !important;
    }

    .qc-weight-print table td {
      height: 4.5mm !important;
      padding-top: 0.3mm !important;
      padding-bottom: 0.3mm !important;
    }

    .qc-weight-print table td.leading-none {
      height: 2.8mm !important;
      padding-top: 0 !important;
      padding-bottom: 0 !important;
    }

    .qc-weight-print footer {
      margin-top: 2mm !important;
      padding-top: 1mm !important;
      break-inside: avoid;
    }

    .qc-weight-print footer > * + * {
      margin-top: 1.5mm !important;
    }
  }
`;

export function QcProductWeightCheckPrint({
  document,
  onFinish,
}: {
  document: QcProductWeightCheckDocument;
  onFinish: (error?: string) => void;
}) {
  const contentRef = useRef<HTMLDivElement>(null);
  const started = useRef(false);
  const finished = useRef(false);

  const finish = useCallback(
    (error?: string) => {
      if (finished.current) return;
      finished.current = true;
      onFinish(error);
    },
    [onFinish],
  );

  const print = useReactToPrint({
    contentRef,
    pageStyle,
    ignoreGlobalStyles: false,
    documentTitle: "QC-Product-Weight-Check",
    onAfterPrint: () => finish(),
    onPrintError: () =>
      finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้"),
  });

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      if (started.current) return;
      started.current = true;

      if (!contentRef.current) {
        finish("เอกสารยังไม่พร้อมพิมพ์");
        return;
      }

      try {
        print();
      } catch {
        finish("ไม่สามารถเปิดหน้าต่างพิมพ์ได้");
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [print, finish]);

  return (
    <div hidden>
      <div ref={contentRef} className="qc-weight-print">
        <QcProductWeightCheckPaper document={document} />
      </div>
    </div>
  );
}