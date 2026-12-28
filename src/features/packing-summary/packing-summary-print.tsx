"use client";

import {
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";

import { formatThaiDate } from "@/src/lib/date/thai-date";

import { packingSizeUnit, type PackingItem, type PackingSummary } from "./packing-summary-domain";

type Props = {
  record: PackingSummary;
  /** Called once every page fits, so printing never captures a clipped page. */
  onReady?: () => void;
  ref?: Ref<HTMLDivElement>;
};

type PrintRow = { itemNo: number; item: PackingItem };
/** Shorter pages are filled up to ROWS_PER_PAGE with blank rows. */
type PrintPage = { rows: PrintRow[]; blanks: number };

const FORM_CODE = "FR-P1-43/Rev.01";
const NBSP = "\u00A0";
const ROWS_PER_PAGE = 12;
const BORDER = "1px solid #000";

const COLUMNS = [
  { header: "ลำดับ", width: "6%" },
  { header: "รายการสินค้า", width: "32%" },
  { header: "ขนาด", width: "14%" },
  { header: "จำนวน", width: "15%" },
  { header: "หน่วยนับ", width: "13%" },
  { header: "หมายเหตุ", width: "20%" },
] as const;

const SIGNER_ROWS = [
  [
    { key: "packer", label: "ผู้สั่งแพ็ค / ผู้จ่ายกระสอบ" },
    { key: "supervisor", label: "เจ้าหน้าที่ QC" },
  ],
  [
    { key: "packingHead", label: "หัวหน้าแพ็ค / ผู้เบิกกระสอบ" },
    { key: "approver", label: "ผู้อนุมัติ" },
  ],
] as const;

/** Continuous-form paper used by i-Tech: 23 x 15 cm. */
export const PACKING_SUMMARY_PAGE_STYLE = `
  @page {
    size: 23cm 15cm;
    margin: 0;
  }

  @media print {
    html,
    body {
      margin: 0 !important;
      padding: 0 !important;
      background: #ffffff !important;
    }

    .packing-summary-print-page {
      break-inside: avoid-page;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }

    .packing-summary-print-page:not(:last-child) {
      break-after: page;
    }
  }
`;

const pageStyle: CSSProperties = {
  width: "21.6cm",
  height: "14.4cm",
  margin: "0.3cm auto",
  overflow: "hidden",
  boxSizing: "border-box",
  background: "#ffffff",
  color: "#000000",
  fontFamily:
    'Tahoma, "Noto Sans Thai", "TH Sarabun New", Arial, sans-serif',
  fontWeight: 500,
  textRendering: "geometricPrecision",
};

const tableStyle: CSSProperties = {
  width: "100%",
  borderCollapse: "collapse",
  borderSpacing: 0,
  tableLayout: "fixed",
};

const cellStyle: CSSProperties = {
  border: BORDER,
  height: "5.5mm",
  padding: "0.2mm 1.5mm",
  fontSize: "12pt",
  fontWeight: 500,
  lineHeight: 1.05,
  verticalAlign: "middle",
};

const centerCellStyle: CSSProperties = {
  ...cellStyle,
  textAlign: "center",
  whiteSpace: "nowrap",
};

const textCellStyle: CSSProperties = {
  ...cellStyle,
  paddingLeft: "2.5mm",
  textAlign: "left",
  overflowWrap: "anywhere",
};

const headerCellStyle: CSSProperties = {
  ...cellStyle,
  height: "6mm",
  padding: "0.2mm 1mm",
  textAlign: "center",
  fontSize: "13pt",
  fontWeight: 600,
};

function formatQuantity(value: string | number): string {
  const quantity = Number(value);

  if (!Number.isFinite(quantity) || quantity === 0) return NBSP;

  return quantity.toLocaleString("th-TH", { maximumFractionDigits: 3 });
}

function createPage(rows: PrintRow[]): PrintPage {
  return { rows, blanks: Math.max(0, ROWS_PER_PAGE - rows.length) };
}

function buildPages(items: readonly PackingItem[]): PrintPage[] {
  const rows = items.map((item, index) => ({ itemNo: index + 1, item }));
  const pages: PrintPage[] = [];

  for (let index = 0; index < rows.length; index += ROWS_PER_PAGE) {
    pages.push(createPage(rows.slice(index, index + ROWS_PER_PAGE)));
  }

  return pages.length > 0 ? pages : [createPage([])];
}

export function PackingSummaryPrint({ record, onReady, ref }: Props) {
  const [pages, setPages] = useState(() => buildPages(record.items));
  const pageRefs = useRef<Array<HTMLElement | null>>([]);
  const readyRef = useRef(false);

  const total = record.items.reduce(
    (sum, item) => sum + (Number(item.quantity) || 0),
    0,
  );

  // Long names can wrap: drop blank rows first, then move the last row on,
  // until every page fits the paper.
  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const overflowIndex = pages.findIndex(({ rows }, index) => {
        const page = pageRefs.current[index];

        return (
          rows.length > ROWS_PER_PAGE ||
          Boolean(page && page.scrollHeight > page.clientHeight + 1)
        );
      });

      const overflowPage = pages[overflowIndex];

      if (
        overflowPage &&
        (overflowPage.blanks > 0 || overflowPage.rows.length > 1)
      ) {
        setPages((current) => {
          const next = [...current];
          const { rows, blanks } = next[overflowIndex];

          if (blanks > 0) {
            next[overflowIndex] = { rows, blanks: blanks - 1 };
            return next;
          }

          next[overflowIndex] = { rows: rows.slice(0, -1), blanks: 0 };
          next[overflowIndex + 1] = createPage([
            ...rows.slice(-1),
            ...(next[overflowIndex + 1]?.rows ?? []),
          ]);
          return next;
        });
        return;
      }

      if (!readyRef.current) {
        readyRef.current = true;
        onReady?.();
      }
    });

    return () => window.cancelAnimationFrame(frame);
  }, [onReady, pages]);

  return (
    <div ref={ref} style={{ width: "23cm" }}>
      {pages.map(({ rows, blanks }, pageIndex) => (
        <section
          key={pageIndex}
          ref={(element) => {
            pageRefs.current[pageIndex] = element;
          }}
          className="packing-summary-print-page"
          style={pageStyle}
        >
          <table style={{ ...tableStyle, border: BORDER }}>
            <colgroup>
              {COLUMNS.map(({ header, width }) => (
                <col key={header} style={{ width }} />
              ))}
            </colgroup>

            <tbody>
              <tr>
                <td
                  colSpan={6}
                  style={{
                    border: BORDER,
                    height: "9mm",
                    padding: "1.5mm 2mm",
                    textAlign: "center",
                    verticalAlign: "middle",
                    fontSize: "18pt",
                    fontWeight: 700,
                    lineHeight: 1,
                  }}
                >
                  ใบแจ้ง สั่งแพ็คสินค้า / ใบเบิกกระสอบ
                </td>
              </tr>

              <tr>
                <td
                  colSpan={6}
                  style={{
                    border: BORDER,
                    height: "7mm",
                    padding: "0 4mm",
                    verticalAlign: "middle",
                  }}
                >
                  <div
                    style={{
                      display: "grid",
                      gridTemplateColumns: "1fr auto 28mm auto 1fr",
                      alignItems: "center",
                      columnGap: "3mm",
                      fontSize: "12pt",
                      whiteSpace: "nowrap",
                    }}
                  >
                    <span />
                    <span>วันที่</span>
                    <span style={{ textAlign: "center" }}>
                      {formatThaiDate(record.date) || NBSP}
                    </span>
                    <span>เลขที่เอกสาร</span>
                    <span>{record.documentNo || NBSP}</span>
                  </div>
                </td>
              </tr>

              <tr>
                {COLUMNS.map(({ header }) => (
                  <th key={header} scope="col" style={headerCellStyle}>
                    {header}
                  </th>
                ))}
              </tr>

              {rows.map(({ itemNo, item }) => (
                <tr key={item.id}>
                  <td style={centerCellStyle}>{itemNo}</td>
                  <td style={textCellStyle}>{item.productName || NBSP}</td>
                  <td style={centerCellStyle}>{item.sizeKg ? `${item.sizeKg} ${packingSizeUnit(item)}`.trim() : NBSP}</td>
                  <td style={centerCellStyle}>
                    {formatQuantity(item.quantity)}
                  </td>
                  <td style={centerCellStyle}>{item.unit || NBSP}</td>
                  <td style={textCellStyle}>{item.remark || NBSP}</td>
                </tr>
              ))}

              {Array.from({ length: blanks }, (_, index) => (
                <tr key={`blank-${index}`}>
                  {COLUMNS.map(({ header }) => (
                    <td key={header} style={cellStyle}>
                      {NBSP}
                    </td>
                  ))}
                </tr>
              ))}

              <tr>
                <td
                  colSpan={3}
                  style={{
                    ...cellStyle,
                    height: "6mm",
                    paddingRight: "4mm",
                    textAlign: "right",
                  }}
                >
                  ยอดรวมทั้งหมด
                </td>
                <td style={{ ...centerCellStyle, height: "6mm" }}>
                  {formatQuantity(total)}
                </td>
                <td style={{ ...centerCellStyle, height: "6mm" }}>กระสอบ</td>
                <td style={{ ...cellStyle, height: "6mm" }}>{NBSP}</td>
              </tr>

              <tr>
                <td colSpan={6} style={{ border: BORDER, padding: 0 }}>
                  <table style={tableStyle}>
                    <tbody>
                      {SIGNER_ROWS.map((signers, rowIndex) => (
                        <tr key={rowIndex}>
                          {signers.map(({ key, label }, columnIndex) => (
                            <td
                              key={key}
                              style={{
                                width: "50%",
                                height: "13mm",
                                padding: "0.4mm 2mm",
                                borderRight:
                                  columnIndex === 0 ? BORDER : undefined,
                                borderBottom:
                                  rowIndex === 0 ? BORDER : undefined,
                                fontSize: "10.5pt",
                                lineHeight: 1,
                                textAlign: "center",
                                verticalAlign: "bottom",
                              }}
                            >
                              <div
                                style={{
                                  minHeight: "4mm",
                                  fontSize: "12pt",
                                  lineHeight: 1.05,
                                }}
                              >
                                {record.signers[key] || NBSP}
                              </div>
                              <div
                                style={{
                                  marginTop: "0.1mm",
                                  letterSpacing: "0.2px",
                                  whiteSpace: "nowrap",
                                }}
                              >
                                ........................................
                              </div>
                              <div
                                style={{
                                  minHeight: "2.5mm",
                                  marginTop: "0.2mm",
                                }}
                              >
                                {label}
                              </div>
                            </td>
                          ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </td>
              </tr>
            </tbody>
          </table>

          <div
            style={{
              display: "flex",
              justifyContent: pages.length > 1 ? "space-between" : "flex-end",
              marginTop: "1mm",
              paddingRight: "1mm",
              fontSize: "10pt",
              lineHeight: 1,
            }}
          >
            {pages.length > 1 && (
              <span>
                หน้า {pageIndex + 1} / {pages.length}
              </span>
            )}
            <span>{FORM_CODE}</span>
          </div>
        </section>
      ))}
    </div>
  );
}
