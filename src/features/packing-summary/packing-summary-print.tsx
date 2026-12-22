"use client";

import type { Ref } from "react";

import { formatThaiDate } from "@/src/lib/date/thai-date";

import type { PackingSummary } from "./packing-summary-domain";

type Props = {
  record: PackingSummary;
  reportNumbers: string[];
  ref?: Ref<HTMLDivElement>;
};

const FORM_CODE = "FR-P1-43/Rev.01";

const SIGNER_FIELDS = [
  {
    key: "packer",
    label: "ผู้สั่งแพ็ค / ผู้จ่ายกระสอบ",
  },
  {
    key: "supervisor",
    label: "เจ้าหน้าที่ QC",
  },
  {
    key: "packingHead",
    label: "หัวหน้าแพ็ค / ผู้เบิกกระสอบ",
  },
  {
    key: "approver",
    label: "ผู้อนุมัติ",
  },
] as const;

const TABLE_HEADERS = [
  "ลำดับ",
  "รายการสินค้า",
  "ขนาด",
  "จำนวน",
  "หน่วยนับ",
  "หมายเหตุ",
] as const;

const HEADER_CLASS =
  "border border-black px-1 py-0.5 text-center font-bold";

const CELL_CLASS =
  "border border-black px-1.5 py-0.5 align-middle wrap-break-word";

function formatNumber(value: string | number): string {
  if (typeof value === "string" && !value.trim()) {
    return "";
  }

  const number = Number(value);

  if (!Number.isFinite(number)) {
    return String(value);
  }

  return number.toLocaleString("th-TH", {
    maximumFractionDigits: 20,
  });
}

function getTotalsByUnit(items: PackingSummary["items"]) {
  const totals = new Map<string, number>();

  for (const item of items) {
    const quantity = Number(item.quantity);

    if (!Number.isFinite(quantity) || quantity <= 0) {
      continue;
    }

    const unit = item.unit.trim();

    totals.set(
      unit,
      (totals.get(unit) ?? 0) + quantity,
    );
  }

  if (totals.size === 0) {
    return [{ unit: "", quantity: 0 }];
  }

  return Array.from(
    totals,
    ([unit, quantity]) => ({
      unit,
      quantity,
    }),
  );
}

export function PackingSummaryPrint({
  record,
  ref,
}: Props) {
  const totals = getTotalsByUnit(record.items);

  return (
    <div
      ref={ref}
      className="
        mx-auto box-border min-h-[297mm]
        w-[210mm] bg-white
        px-[12mm] pt-[22mm] pb-[12mm]
        text-[12px] leading-tight text-black
        print:m-0 print:min-h-0
        print:w-full print:px-0
        print:pt-[10mm] print:pb-0
      "
    >
      <div className="mx-auto w-full max-w-[160mm]">
        {/* Document header and product table */}
        <table className="w-full table-fixed border-collapse border border-black">
          <colgroup>
            <col className="w-[6%]" />
            <col className="w-[36%]" />
            <col className="w-[10%]" />
            <col className="w-[15%]" />
            <col className="w-[13%]" />
            <col className="w-[20%]" />
          </colgroup>

          <thead className="table-header-group">
            {/* Document title */}
            <tr>
              <th
                colSpan={6}
                className="border border-black px-2 py-1.5"
              >
                <h1 className="text-center text-[18px] leading-tight font-bold">
                  ใบแจ้ง สั่งแพ็คสินค้า / ใบเบิกกระสอบ
                </h1>
              </th>
            </tr>

            {/* Document information */}
            <tr>
              <td
                colSpan={6}
                className="border border-black px-2 py-1"
              >
                <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1">
                  <div className="flex items-center gap-2">
                    <span>วันที่</span>

                    <span>
                      {formatThaiDate(record.date)}
                    </span>
                  </div>

                  <div className="flex items-center gap-2">
                    <span>เลขที่เอกสาร</span>

                    <span>
                      {record.documentNo}
                    </span>
                  </div>
                </div>
              </td>
            </tr>

            {/* Table column headings */}
            <tr>
              {TABLE_HEADERS.map((header) => (
                <th
                  key={header}
                  scope="col"
                  className={HEADER_CLASS}
                >
                  {header}
                </th>
              ))}
            </tr>
          </thead>

          <tbody>
            {/* Product rows */}
            {record.items.map((item, index) => (
              <tr
                key={item.id}
                className="break-inside-avoid"
              >
                <td className={`${CELL_CLASS} text-center`}>
                  {index + 1}
                </td>

                <td className={`${CELL_CLASS} text-left`}>
                  {item.productName}
                </td>

                <td className={`${CELL_CLASS} text-center tabular-nums`}>
                  {formatNumber(item.sizeKg)}
                </td>

                <td className={`${CELL_CLASS} text-center tabular-nums`}>
                  {formatNumber(item.quantity)}
                </td>

                <td className={`${CELL_CLASS} text-center`}>
                  {item.unit}
                </td>

                <td className={`${CELL_CLASS} whitespace-pre-wrap`}>
                  {item.remark}
                </td>
              </tr>
            ))}

            {/* Empty document */}
            {record.items.length === 0 && (
              <tr>
                <td
                  colSpan={6}
                  className="border border-black py-2 text-center"
                >
                  ไม่มีรายการสินค้า
                </td>
              </tr>
            )}

            {/* Totals grouped by unit */}
            {totals.map(({ unit, quantity }) => (
              <tr
                key={unit}
                className="break-inside-avoid"
              >
                <td
                  colSpan={3}
                  className="border border-black px-2 py-0.5 text-right font-semibold"
                >
                  ยอดรวมทั้งหมด
                </td>

                <td className="border border-black px-1.5 py-0.5 text-center tabular-nums">
                  {formatNumber(quantity)}
                </td>

                <td className="border border-black px-1.5 py-0.5 text-center">
                  {unit}
                </td>

                <td className="border border-black" />
              </tr>
            ))}
          </tbody>
        </table>

        {/* Signature section and form code */}
        <div className="break-inside-avoid">
          <div className="grid grid-cols-2 border-x border-black">
            {SIGNER_FIELDS.map(
              ({ key, label }, index) => (
                <div
                  key={key}
                  className={`
                    flex min-h-[10mm] flex-col
                    items-center justify-end
                    border-b border-black
                    px-2 pt-2 pb-0.5
                    text-center text-[11px]
                    ${index % 2 === 0 ? "border-r" : ""}
                  `}
                >
                  <div className="flex min-h-4 w-full max-w-[38mm] items-end justify-center border-b border-dotted border-black">
                    <span className="wrap-break-word">
                      {record.signers[key] || ""}
                    </span>
                  </div>

                  <p className="mt-0.5">
                    {label}
                  </p>
                </div>
              ),
            )}
          </div>

          {/* Document revision */}
          <footer className="mt-0.5 text-right text-[10px]">
            {FORM_CODE}
          </footer>
        </div>
      </div>
    </div>
  );
}