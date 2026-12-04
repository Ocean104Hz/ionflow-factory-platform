import type { PR } from "../purchase-requisitions/pr-domain";
import type { PurchaseOrder } from "../purchase-orders/po-domain";

export function inspectionReferenceRows(
  prs: readonly Pick<PR, "id" | "number" | "date">[],
  pos: readonly Pick<PurchaseOrder, "id" | "po_no" | "po_date">[],
  kind: "pr" | "po",
) {
  const rows = kind === "pr"
    ? prs.map(row => ({ id: row.id, code: row.number, name: "PR", detail: row.date }))
    : pos.map(row => ({ id: row.id, code: row.po_no, name: "PO", detail: row.po_date }));
  return rows.filter(row => row.code.trim() && row.code.length <= 100);
}
