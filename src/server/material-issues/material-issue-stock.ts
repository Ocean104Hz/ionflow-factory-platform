import "server-only";
import type { MaterialIssueStock, MaterialIssueStockItem } from "../../features/material-issues/material-issue-domain.ts";
import type { DatabaseRow, SqlValue } from "../database/database.ts";
import type { WipStockProjection } from "../stock/wip-stock-service.ts";

type Queries = { query(sql: string, values?: readonly SqlValue[]): Promise<DatabaseRow[]> };

const text = (value: unknown) => (typeof value === "string" ? value.trim() : "");

/** Lines of the newest confirmed month on a stock page; a month after `today` is not stock on hand yet. */
async function latestMonth(db: Queries, group: string, itemType: string, balance: string, today: string): Promise<MaterialIssueStock> {
  const rows = await db.query(
    `SELECT l.id::text AS id, to_char(d.document_date,'YYYY-MM') AS period, i.item_code AS code, i.name, i.stock_unit AS unit,
       l.source_data->'summary'->>$4 AS remaining
     FROM foliar_fertilizer.m_stock_documents d
     JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id=d.id
     JOIN foliar_fertilizer.m_stock_items i ON i.id=l.item_id
     WHERE d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND d.source_group_code=$1
       AND i.item_type=$2 AND i.is_active=true AND l.owner_kind='COMPANY'
       AND d.document_date=(SELECT max(m.document_date) FROM foliar_fertilizer.m_stock_documents m
         WHERE m.document_type='SNAPSHOT' AND m.status='CONFIRMED' AND m.source_group_code=$1 AND m.document_date<=$3::date)
     ORDER BY l.id`,
    [group, itemType, today, balance],
  );
  return {
    period: text(rows[0]?.period),
    items: rows.map((row): MaterialIssueStockItem => ({
      id: text(row.id), materialCode: text(row.code), materialName: text(row.name), unit: text(row.unit), remainingQuantity: text(row.remaining),
    })),
  };
}

/** Stock on /stock_remaining_materials_ff. An issue line needs a code, so materials without one are left out. */
export async function readIssueMaterials(db: Queries, today: string): Promise<MaterialIssueStock> {
  const stock = await latestMonth(db, "stock_remaining_materials_ff", "PACKAGING", "closing_quantity", today);
  return { ...stock, items: stock.items.filter((item) => item.materialCode) };
}

/**
 * Products on /stock_wip_ff. The WIP ledger owns the current balance once it has started;
 * products it does not track yet keep the balance of the newest month.
 */
export async function readIssueProducts(db: Queries, today: string, ledger: WipStockProjection | null): Promise<MaterialIssueStock> {
  const month = await latestMonth(db, "stock_wip_ff_month", "WIP", "closing_balance", today);
  if (!ledger) return month;
  // The ledger keeps short names such as "B เงิน"; the document uses the full name of the stock page.
  const names = new Map(month.items.map((item) => [item.materialCode.toUpperCase(), item.materialName]));
  const items = ledger.balances
    .filter((balance) => balance.status === "CALCULATED" && balance.stock_item_id)
    .map((balance): MaterialIssueStockItem => ({
      id: `wip-${balance.wip_item_id}`, materialCode: text(balance.code_new), materialName: names.get(text(balance.code_new).toUpperCase()) || text(balance.wip_name),
      unit: text(balance.unit), remainingQuantity: text(balance.closing_balance),
    }));
  const tracked = new Set(items.map((item) => item.materialCode.toUpperCase()));
  return {
    period: today,
    items: [...items, ...month.items.filter((item) => !tracked.has(item.materialCode.toUpperCase()))]
      .sort((left, right) => left.materialCode.localeCompare(right.materialCode)),
  };
}
