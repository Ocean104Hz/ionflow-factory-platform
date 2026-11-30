import type { ReceiptDocumentV1 } from "./production-receipt-v1-types";

export type ReceiptHistoryFilters = { search: string; from: string; to: string };

type ReceiptHistoryRecord = Pick<ReceiptDocumentV1, "documentNumber" | "documentDate" | "location" | "productionOrderNumber">;

export function filterReceiptHistory<T extends ReceiptHistoryRecord>(
  records: readonly T[],
  { search, from, to }: ReceiptHistoryFilters,
): T[] {
  if (from && to && to < from) return [];
  const query = search.trim().toLowerCase();
  return records.filter((row) => {
    const date = row.documentDate.slice(0, 10);
    if ((from || to) && !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
    return (!from || date >= from) && (!to || date <= to) &&
      [row.documentNumber, row.location, row.productionOrderNumber]
        .join(" ")
        .toLowerCase()
        .includes(query);
  });
}

export function paginateReceiptHistory<T>(rows: readonly T[], requestedPage: number, pageSize: number) {
  const size = Number.isFinite(pageSize) ? Math.max(1, Math.floor(pageSize)) : 10;
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const page = Number.isFinite(requestedPage) ? Math.min(pages, Math.max(1, Math.floor(requestedPage))) : 1;
  return { page, total: rows.length, rows: rows.slice((page - 1) * size, page * size) };
}
