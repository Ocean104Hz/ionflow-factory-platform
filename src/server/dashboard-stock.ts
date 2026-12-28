import "server-only";
import type { ReadSource as Database } from "./factory-runtime/read.ts";
import type { DateRange } from "../features/dashboard/dashboard-domain.ts";
import type { SalesOrderLine, StockLine, UsageLine } from "../features/dashboard/dashboard-stock.ts";
import { STOCK_PRODUCTS_SO_SHEET_NAMES } from "../features/stock_products/stock_products_domain.ts";

export type Movement = { date: string; name: string; unit: string; quantity: string };

// Same rows as each stock page: confirmed snapshots only, because a re-import cancels the old ones.
const lines = (db: Database) => `"${db.schema}".m_stock_documents d
  JOIN "${db.schema}".r_stock_document_lines l ON l.document_id=d.id
  LEFT JOIN "${db.schema}".m_stock_items i ON i.id=l.item_id`;
const company = (type: string, group: string) =>
  `d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND ${group} AND i.item_type='${type}' AND i.is_active AND l.owner_kind='COMPANY'`;
const scopes = {
  raw: company("RM", "d.source_group_code='stock_rm_ff_month'"),
  wip: company("WIP", "d.source_group_code='stock_wip_ff_month'"),
  packaging: company("PACKAGING", "d.source_group_code='stock_remaining_materials_ff'"),
  products: company("FG", "d.source_group_code IS NULL"),
  customer: "d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND d.source_group_code LIKE 'stock\\_customer\\_materials:%'",
  // The footer row of the imported sheet has no code, name or number.
  bio: `d.document_type='SNAPSHOT' AND d.status='CONFIRMED' AND d.source_group_code LIKE 'stock\\_products\\_bio:stock:%'
    AND coalesce(l.source_data#>>'{item,name,text}',l.source_data#>>'{item,code,text}','')<>''`,
};
const newest = (db: Database, scope: string) =>
  `d.document_date=(SELECT max(d.document_date) FROM ${lines(db)} WHERE ${scope} AND d.document_date<=$1::date)`;
const day = "to_char(d.document_date,'YYYY-MM-DD')";

async function position(db: Database, scope: string, columns: string, today: string, onlyNewest = true) {
  const { rows } = await db.client.query<StockLine>(
    `SELECT ${day} AS period, ${columns} FROM ${lines(db)}
     LEFT JOIN "${db.schema}".m_stock_raw_material_codes c ON c.code='RM-'||i.item_code
     WHERE ${scope} AND ${onlyNewest ? newest(db, scope) : "d.document_date<=$1::date"}`, [today]);
  return rows;
}
const item = "coalesce(i.item_code,'') AS code, coalesce(i.name,'') AS name, coalesce(i.stock_unit,'') AS unit";

export const readRawStock = (db: Database, today: string) => position(db, scopes.raw,
  `i.item_code AS code, coalesce(c.name,i.name) AS name, 'กก.' AS unit,
   l.source_data#>>'{summary,closing_weight}' AS quantity, l.source_data#>>'{summary,closing_average_price}' AS price`, today);
export const readWipStock = (db: Database, today: string) =>
  position(db, scopes.wip, `${item}, l.source_data#>>'{summary,closing_balance}' AS quantity`, today);
export const readPackagingStock = (db: Database, today: string) => position(db, scopes.packaging,
  `${item}, l.source_data#>>'{summary,closing_quantity}' AS quantity, l.source_data->>'safety_stock' AS safety`, today);
export const readProductStock = (db: Database, today: string) =>
  position(db, scopes.products, `${item}, l.source_data->>'remaining_quantity' AS quantity`, today);
export const readCustomerMaterialStock = (db: Database, today: string) => position(db, scopes.customer,
  `l.id::text AS code, '' AS name, '' AS unit, l.source_data#>>'{summary,remaining_quantity}' AS quantity`, today);
/** Every month, so the caller can keep the newest row of each product. */
export const readBioStock = (db: Database, today: string) => position(db, scopes.bio,
  `coalesce(l.source_data#>>'{item,code,text}','') AS code, coalesce(l.source_data#>>'{item,name,text}','') AS name,
   coalesce(l.source_data#>>'{item,unit,text}','') AS unit, l.source_data#>>'{summary,remaining_quantity,text}' AS quantity`, today, false);

export async function readRawUsage(db: Database, today: string) {
  const { rows } = await db.client.query<UsageLine>(
    `SELECT i.item_code AS code, ${day} AS period, l.source_data#>>'{summary,total_issued_for_production}' AS used
     FROM ${lines(db)} WHERE ${scopes.raw} AND d.document_date<=$1::date AND d.document_date>$1::date-interval '7 months'`, [today]);
  return rows;
}

const filled = (value: string) => `coalesce(btrim(${value}),'') NOT IN ('','0')`;
async function movements(db: Database, sql: { scope: string; date: string; value: string; name: string; unit: string }, range: DateRange, today: string) {
  const from = `FROM ${lines(db)} CROSS JOIN LATERAL json_array_elements(l.source_data->'daily') x WHERE ${sql.scope} AND ${filled(sql.value)}`;
  const { rows } = await db.client.query<Movement>(
    `SELECT ${sql.date} AS date, ${sql.name} AS name, ${sql.unit} AS unit, ${sql.value} AS quantity ${from}
       AND d.document_date BETWEEN date_trunc('month',$1::text::date) AND $2::text::date AND ${sql.date} BETWEEN $1::text AND $2::text`, [range.from, range.to]);
  const { rows: [last] } = await db.client.query<{ latest: string | null }>(`SELECT max(${sql.date}) AS latest ${from} AND ${sql.date}<=$1::text`, [today]);
  return { rows, latest: last?.latest ?? null };
}
export const readRawUsed = (db: Database, range: DateRange, today: string) => movements(db, {
  scope: scopes.raw, date: "(x->>'date')", value: "(x#>>'{values,issued_for_production}')", name: "i.item_code", unit: "'กก.'",
}, range, today);
/** Goods entering the finished-goods stock. */
export const readProductsIn = (db: Database, range: DateRange, today: string) => movements(db, {
  scope: scopes.products, date: "(x->>'date')", value: "(x#>>'{values,received_in}')", name: "i.name", unit: "coalesce(i.stock_unit,'')",
}, range, today);
export const readBioProductsIn = (db: Database, range: DateRange, today: string) => movements(db, {
  scope: scopes.bio, date: "(to_char(d.document_date,'YYYY-MM-')||lpad(x->>'day',2,'0'))", value: "(x#>>'{values,received_in,text}')",
  name: "coalesce(l.source_data#>>'{item,name,text}','')", unit: "coalesce(l.source_data#>>'{item,unit,text}','')",
}, range, today);

/** Sales orders (SO) of the finished-goods stock page. */
export async function readSalesOrders(db: Database, range: DateRange, today: string) {
  const scope = `d.document_type='SO' AND d.status='CONFIRMED' AND d.source_group_code=ANY($1::text[])
    AND l.owner_kind='COMPANY' AND (i.item_type='FG' OR (l.item_id IS NULL AND l.source_data->>'import_kind'='FF_EXCEL_SO'))`;
  const { rows } = await db.client.query<SalesOrderLine>(
    `SELECT coalesce(nullif(btrim(d.document_no),''),d.id::text) AS document, ${day} AS date, l.quantity::text AS quantity,
       coalesce(l.unit,i.stock_unit,'') AS unit, coalesce(l.source_data->>'product_name',i.name,'') AS product,
       coalesce(l.source_data->>'customer_name','') AS customer
     FROM ${lines(db)} WHERE ${scope} AND d.document_date BETWEEN $2::date AND $3::date`,
    [[...STOCK_PRODUCTS_SO_SHEET_NAMES], range.from, range.to]);
  const { rows: [last] } = await db.client.query<{ latest: string | null; undated: number }>(
    `SELECT to_char(max(d.document_date) FILTER (WHERE d.document_date<=$2::date),'YYYY-MM-DD') AS latest,
       (count(DISTINCT btrim(d.document_no)) FILTER (WHERE d.document_date IS NULL))::int AS undated
     FROM ${lines(db)} WHERE ${scope}`, [[...STOCK_PRODUCTS_SO_SHEET_NAMES], today]);
  return { rows, latest: last?.latest ?? null, undated: last?.undated ?? 0 };
}
