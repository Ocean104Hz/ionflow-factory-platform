import { formatThaiDate } from "@/src/lib/date/thai-date";

import {
  EFFERVESCENT_MATERIAL_LEDGER_DOCUMENT,
  type EffervescentMaterialLedgerRow,
  type EffervescentMaterialLedgerSheet,
} from "./effervescent_material_ledger_domain";

/**
 * แสดงแบบฟอร์มรับ - จ่ายวัตถุดิบเม็ดฟู่สำหรับพรีวิวและพิมพ์
 * ใช้ข้อความปริมาณที่บันทึกไว้โดยตรง ไม่คำนวณยอดคงเหลือ
 * และไม่กำหนดความหมายของช่องปรับค่า
 *
 * ขนาดกระดาษ A4 แนวตั้ง 210 × 297 มม.
 * ระยะขอบกระดาษ 10 มม.
 * พื้นที่พิมพ์ 190 × 277 มม.
 */

type Props = {
  sheet: EffervescentMaterialLedgerSheet;
};

const DOCUMENT = EFFERVESCENT_MATERIAL_LEDGER_DOCUMENT;

const headerClass =
  "border border-black bg-white px-0.5 py-1 " +
  "text-center align-middle text-[10px] " +
  "font-semibold leading-tight whitespace-normal " +
  "wrap-break-word text-black";

const cellClass =
  "h-[5.8mm] border border-black px-0.5 py-0.5 " +
  "align-middle text-[10px] leading-tight " +
  "whitespace-pre-wrap wrap-break-word text-black";

const numericCellClass = `${cellClass} text-right tabular-nums`;

function formatRecordDate(value: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    return "";
  }

  const date = new Date(`${value}T00:00:00.000Z`);

  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  ) {
    return "";
  }

  return formatThaiDate(value);
}

function splitPaperRows(
  rows: readonly EffervescentMaterialLedgerRow[],
): EffervescentMaterialLedgerRow[][] {
  const pageSize = DOCUMENT.paper_row_count;
  const pages: EffervescentMaterialLedgerRow[][] = [];

  for (let index = 0; index < rows.length; index += pageSize) {
    pages.push(rows.slice(index, index + pageSize));
  }

  return pages.length > 0 ? pages : [[]];
}

export function EffervescentMaterialLedgerPaper({
  sheet,
}: Props) {
  const pages = splitPaperRows(sheet.rows);

  return (
    <div className="space-y-5 print:space-y-0">
      {pages.map((pageRows, pageIndex) => {
        const paddedRows: (
          EffervescentMaterialLedgerRow | null
        )[] = [...pageRows];

        while (
          paddedRows.length < DOCUMENT.paper_row_count
        ) {
          paddedRows.push(null);
        }

        const isLastPage =
          pageIndex === pages.length - 1;

        return (
          <article
            key={`${sheet.id || "draft"}-page-${pageIndex + 1}`}
            aria-label={`${DOCUMENT.title} หน้า ${pageIndex + 1} จาก ${pages.length}`}
            className={
              "mx-auto box-border min-h-[297mm] w-[210mm] " +
              "bg-white p-[10mm] text-black shadow-md " +
              "print:m-0 print:min-h-0 print:w-[190mm] " +
              "print:p-0 print:shadow-none " +
              "print:break-after-page last:print:break-after-auto"
            }
          >
            {/* ส่วนหัวเอกสาร */}
            <header className="mb-[3mm] text-black">
              <p className="text-center text-[14px] font-bold leading-5">
                {DOCUMENT.company_name}
              </p>

              <h2 className="text-center text-[14px] font-bold leading-5">
                {DOCUMENT.title}
              </h2>

              <div className="mt-[2mm] flex items-end justify-end gap-2 text-[11px]">
                <span className="mr-auto">{sheet.doc_no ? `เลขที่เอกสาร ${sheet.doc_no}` : ""}</span>
                <span>วันที่</span>

                <span className="inline-block min-w-[30mm] border-b border-black px-1 text-center tabular-nums">
                  {formatRecordDate(sheet.record_date)}
                </span>
              </div>
            </header>

            {/* ตารางรับ - จ่ายวัตถุดิบ */}
            <table className="w-full table-fixed border-collapse text-black">
              <colgroup>
                <col className="w-[4%]" />
                <col className="w-[11%]" />
                <col className="w-[21%]" />
                <col className="w-[6%]" />
                <col className="w-[9%]" />
                <col className="w-[8%]" />
                <col className="w-[8%]" />
                <col className="w-[7%]" />
                <col className="w-[7%]" />
                <col className="w-[10%]" />
                <col className="w-[9%]" />
              </colgroup>

              <thead className="table-header-group">
                <tr>
                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    No.
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    CODE
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    รายชื่อวัตถุดิบ
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    หน่วย
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    ยอดยกมา
                  </th>

                  <th
                    scope="col"
                    className={headerClass}
                  >
                    รับเข้า
                  </th>

                  <th
                    colSpan={3}
                    scope="colgroup"
                    className={headerClass}
                  >
                    จ่าย (-)
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    ยอดคงเหลือ
                  </th>

                  <th
                    rowSpan={2}
                    scope="col"
                    className={headerClass}
                  >
                    หมายเหตุ
                  </th>
                </tr>

                <tr>
                  <th
                    scope="col"
                    className={headerClass}
                  >
                    (+)
                  </th>

                  <th
                    scope="col"
                    className={headerClass}
                  >
                    ใช้ผลิต
                  </th>

                  <th
                    scope="col"
                    className={headerClass}
                  >
                    ปรับค่า
                  </th>

                  <th
                    scope="col"
                    className={headerClass}
                  >
                    ทิ้ง (เสีย)
                  </th>
                </tr>
              </thead>

              <tbody>
                {paddedRows.map((row, rowIndex) => (
                  <tr
                    key={
                      row?.id ??
                      `empty-${pageIndex}-${rowIndex}`
                    }
                    className="break-inside-avoid"
                  >
                    <td
                      className={`${cellClass} text-center tabular-nums`}
                    >
                      {row?.no ?? ""}
                    </td>

                    <td className={cellClass}>
                      {row?.code ?? ""}
                    </td>

                    <td className={cellClass}>
                      {row?.material_name ?? ""}
                    </td>

                    <td
                      className={`${cellClass} text-center`}
                    >
                      {row?.unit ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.opening_balance ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.received ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.production_use ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.adjustment ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.discarded ?? ""}
                    </td>

                    <td className={numericCellClass}>
                      {row?.closing_balance ?? ""}
                    </td>

                    <td className={cellClass}>
                      {row?.remark ?? ""}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>

            {/* ส่วนท้ายเอกสาร */}
            <div className="break-inside-avoid">
              {isLastPage && (
                <div className="mt-[3mm] text-[11px] leading-5">
                  {/* รายการผลิต */}
                  <div className="flex items-start gap-2">
                    <span className="shrink-0 font-semibold">
                      รายการผลิต
                    </span>

                    <div className="min-h-[10mm] min-w-0 flex-1 whitespace-pre-wrap wrap-break-word border-b border-black px-1">
                      {sheet.production_list}
                    </div>
                  </div>

                  {/* ผู้จัดทำและผู้ตรวจสอบ */}
                  <div className="mt-[5mm] grid grid-cols-2 gap-[6mm]">
                    <div className="flex min-w-0 items-end gap-2">
                      <span className="shrink-0">
                        ผู้จัดทำ
                      </span>

                      <span className="min-h-[6mm] min-w-0 flex-1 whitespace-pre-wrap wrap-break-word border-b border-dotted border-black px-1 text-center">
                        {sheet.prepared_by}
                      </span>
                    </div>

                    <div className="flex min-w-0 items-end gap-2">
                      <span className="shrink-0">
                        ผู้ตรวจสอบ
                      </span>

                      <span className="min-h-[6mm] min-w-0 flex-1 whitespace-pre-wrap wrap-break-word border-b border-dotted border-black px-1 text-center">
                        {sheet.checked_by}
                      </span>
                    </div>
                  </div>
                </div>
              )}

              {/* รหัสเอกสาร */}
              <footer className="mt-[4mm] text-right text-[10px] text-black">
                {DOCUMENT.form_code}
              </footer>
            </div>
          </article>
        );
      })}
    </div>
  );
}