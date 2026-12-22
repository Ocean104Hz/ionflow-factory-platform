import type { Ref } from "react";

import { formatThaiDate } from "@/src/lib/date/thai-date";

import type {
  FinishedGoodsItem,
  FinishedGoodsOrder,
  FinishedGoodsSigner,
} from "./finished-goods-order-domain";

const ROWS_PER_FORM = 7;
const FORM_CODE = "FR-P2-04/Rev.00";

type Props = {
  order: FinishedGoodsOrder;
  ref?: Ref<HTMLDivElement>;
};

type FormProps = {
  order: FinishedGoodsOrder;
  items: FinishedGoodsItem[];
  offset: number;
};

function PrintCheckbox({
  checked,
  label,
}: {
  checked: boolean;
  label: string;
}) {
  return (
    <span className="inline-flex shrink-0 items-center gap-1">
      <span
        className="inline-flex size-[3.5mm] shrink-0 items-center justify-center border border-black text-[11px] font-bold leading-none"
      >
        {checked ? "✓" : ""}
      </span>

      <span>{label}</span>
    </span>
  );
}

function PrintSigner({
  label,
  value,
}: {
  label: string;
  value: FinishedGoodsSigner;
}) {
  return (
    <div className="flex min-w-0 items-end gap-1">
      <span className="shrink-0 font-semibold">
        {label}
      </span>

      <span className="min-w-0 flex-1 border-b border-dotted border-black text-center wrap-break-word">
        {value.name || "\u00a0"}
      </span>

      <span className="shrink-0 whitespace-nowrap">
        {value.date
          ? formatThaiDate(value.date)
          : "...../...../....."}
      </span>
    </div>
  );
}

function FinishedGoodsOrderForm({
  order,
  items,
  offset,
}: FormProps) {
  const rows = Array.from(
    { length: ROWS_PER_FORM },
    (_, index) => items[index] ?? null,
  );

  const cellClass =
    "border border-black px-1 py-0.5 align-middle";

  const headClass =
    "border border-black px-1 py-1 text-center font-semibold";

  return (
    <section className="flex min-h-[130mm] flex-col border border-black text-[10px] leading-tight">
      {/* Document heading */}
      <header className="space-y-1.5 border-b border-black px-2 py-[3mm] text-center font-bold">
        <p className="text-[13px]">
          บริษัท ไอออนิค จำกัด
        </p>

        <p className="text-[12px]">
          โรงงานกาญจนบุรี 2
        </p>

        <h2 className="text-[12px]">
          ใบสั่งผลิตสินค้าสำเร็จรูป (Finish good)
        </h2>
      </header>

      {/* Document information */}
      <div className="space-y-1.5 px-2 py-[2mm]">
        <div className="grid grid-cols-2 gap-3">
          <div className="flex min-w-0 items-end gap-1">
            <span className="shrink-0 font-semibold">
              เอกสารเลขที่ :
            </span>

            <span className="min-w-0 flex-1 border-b border-dotted border-black wrap-break-word">
              {order.documentNumber}
            </span>
          </div>

          <div className="flex min-w-0 items-end gap-1">
            <span className="shrink-0 font-semibold">
              สถานที่ :
            </span>

            <span className="min-w-0 flex-1 border-b border-dotted border-black wrap-break-word">
              {order.locationName}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <div className="flex items-center gap-1">
            <span className="font-semibold">
              วันที่สั่งผลิต :
            </span>

            <span className="min-w-[23mm] border-b border-dotted border-black text-center">
              {formatThaiDate(order.date)}
            </span>
          </div>

          <span className="font-semibold">
            เหตุผล :
          </span>

          <PrintCheckbox
            checked={order.stock}
            label="เพื่อสต็อก"
          />

          <PrintCheckbox
            checked={order.order === true}
            label="มีออเดอร์"
          />

          <PrintCheckbox
            checked={order.other}
            label="อื่น ๆ คือ"
          />

          <span className="min-w-[15mm] flex-1 border-b border-dotted border-black wrap-break-word">
            {order.other ? order.otherReason : "\u00a0"}
          </span>
        </div>
      </div>

      {/* Product table */}
      <table className="w-full table-fixed border-collapse text-[10px]">
        <colgroup>
          <col className="w-[8%]" />
          <col className="w-[15%]" />
          <col className="w-[29%]" />
          <col className="w-[11%]" />
          <col className="w-[10%]" />
          <col className="w-[27%]" />
        </colgroup>

        <thead>
          <tr className="h-[8mm]">
            <th scope="col" className={headClass}>
              ลำดับ
            </th>

            <th scope="col" className={headClass}>
              รหัสสินค้า
            </th>

            <th scope="col" className={headClass}>
              รายการสินค้า
            </th>

            <th scope="col" className={headClass}>
              จำนวน
            </th>

            <th scope="col" className={headClass}>
              หน่วย
            </th>

            <th scope="col" className={headClass}>
              หมายเหตุ
            </th>
          </tr>
        </thead>

        <tbody>
          {rows.map((item, index) => (
            <tr
              key={offset + index}
              className="h-[8mm] break-inside-avoid"
            >
              <td className={`${cellClass} text-center`}>
                {item ? offset + index + 1 : ""}
              </td>

              <td
                className={`${cellClass} text-center wrap-break-word`}
              >
                {item?.code ?? ""}
              </td>

              <td
                className={`${cellClass} whitespace-pre-wrap wrap-break-word`}
              >
                {item?.name ?? ""}
              </td>

              <td
                className={`${cellClass} text-right tabular-nums wrap-break-word`}
              >
                {item?.quantity ?? ""}
              </td>

              <td
                className={`${cellClass} text-center wrap-break-word`}
              >
                {item
                  ? (order.unitNames[item.unit] ??
                    item.unit)
                  : ""}
              </td>

              <td
                className={`${cellClass} whitespace-pre-wrap wrap-break-word`}
              >
                {item?.note ?? ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {/* Signatures and form code */}
      <footer className="mt-auto space-y-[3mm] px-2 pb-1 pt-[4mm]">
        <div className="grid grid-cols-2 gap-4">
          <PrintSigner
            label="ผู้รับผิดชอบการผลิต"
            value={order.responsible}
          />

          <PrintSigner
            label="ผู้อนุมัติ"
            value={order.approver}
          />
        </div>

        <p className="text-right text-[11px] font-bold">
          {FORM_CODE}
        </p>
      </footer>
    </section>
  );
}

export function FinishedGoodsOrderPaper({
  order,
  ref,
}: Props) {
  const pageCount = Math.max(
    1,
    Math.ceil(order.items.length / ROWS_PER_FORM),
  );

  const pages = Array.from(
    { length: pageCount },
    (_, index) => {
      const offset = index * ROWS_PER_FORM;

      return {
        offset,
        items: order.items.slice(
          offset,
          offset + ROWS_PER_FORM,
        ),
      };
    },
  );

  return (
    <div
      ref={ref}
      className="space-y-5 text-black print:space-y-0"
    >
      {pages.map((page) => (
        <article
          key={page.offset}
          className="mx-auto box-border flex min-h-[297mm] w-[210mm] flex-col gap-[6mm] bg-white p-[10mm] shadow-md print:m-0 print:min-h-0 print:w-[190mm] print:break-after-page print:p-0 print:shadow-none last:print:break-after-auto"
        >
          {/* Top copy */}
          <FinishedGoodsOrderForm
            order={order}
            items={page.items}
            offset={page.offset}
          />


        </article>
      ))}
    </div>
  );
}