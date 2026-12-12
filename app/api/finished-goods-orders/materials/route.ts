import { NextResponse } from "next/server";
import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { withStockWriteTransaction } from "../../stock/_lib/stock-write-database.ts";

const headers = { "Cache-Control": "no-store" };

// Read-only list of materials from the two stock reports (latest snapshot period of each):
//   stock_customer_materials  -> วัสดุลูกค้า
//   stock_remaining_materials_ff -> วัสดุคงเหลือ FF
function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

function obj(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export async function GET() {
  try {
    const user = await readCurrentFactoryUser();
    if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    requireFactoryModule(user, "finished_goods_orders");
    const data = await withStockWriteTransaction(async db => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      const customer = await db.query(
        `SELECT l.id::text AS id, l.source_data
         FROM foliar_fertilizer.m_stock_documents d
         JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
         WHERE d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
           AND (d.source_group_code = 'stock_customer_materials' OR d.source_group_code LIKE 'stock_customer_materials:%')
           AND d.document_date = (
             SELECT max(x.document_date) FROM foliar_fertilizer.m_stock_documents x
             WHERE x.document_type = 'SNAPSHOT' AND x.status = 'CONFIRMED'
               AND (x.source_group_code = 'stock_customer_materials' OR x.source_group_code LIKE 'stock_customer_materials:%'))
         ORDER BY l.id`,
        [],
      );
      const ff = await db.query(
        `SELECT l.id::text AS id, i.item_code AS code, i.name, NULLIF(i.stock_unit, '') AS unit, l.source_data
         FROM foliar_fertilizer.m_stock_documents d
         JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
         JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
         WHERE d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED'
           AND (d.source_group_code = 'stock_remaining_materials_ff' OR d.source_group_code LIKE 'stock_remaining_materials_ff:%')
           AND i.item_type = 'PACKAGING' AND i.is_active = true AND l.owner_kind = 'COMPANY'
           AND d.document_date = (
             SELECT max(x.document_date) FROM foliar_fertilizer.m_stock_documents x
             WHERE x.document_type = 'SNAPSHOT' AND x.status = 'CONFIRMED'
               AND (x.source_group_code = 'stock_remaining_materials_ff' OR x.source_group_code LIKE 'stock_remaining_materials_ff:%'))
         ORDER BY l.id`,
        [],
      );
      const materials = [
        ...customer.map(row => {
          const source = obj(row.source_data);
          const item = obj(source.item);
          return { id: `customer-${String(row.id)}`, source: "customer" as const, code: str(item.code), name: str(item.description), unit: str(item.unit), remaining: str(obj(source.summary).remaining_quantity) };
        }),
        ...ff.map(row => {
          const source = obj(row.source_data);
          return { id: `ff-${String(row.id)}`, source: "ff" as const, code: str(row.code), name: str(row.name), unit: str(row.unit), remaining: str(obj(source.summary).closing_quantity) };
        }),
      ].filter(item => item.code || item.name);
      return materials;
    });
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError) return authErrorResponse(error);
    console.error("Finished goods materials request failed", error);
    return NextResponse.json({ ok: false, message: "โหลดรายการวัสดุไม่สำเร็จ" }, { status: 503, headers });
  }
}
