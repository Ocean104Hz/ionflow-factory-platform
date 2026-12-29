import { NextResponse, type NextRequest } from "next/server";
import { authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { isBioRow } from "@/src/features/stock_products_bio/stock_products_bio_client.ts";
import { recalcStockRow } from "@/src/features/stock_products_bio/stock_products_bio_totals.ts";
import { readPendingPackingMaterials } from "@/src/server/finished-goods-orders-pending-packing.ts";
import { todayInBangkok } from "@/src/lib/date/thai-date.ts";
import { withStockWriteTransaction } from "../../stock/_lib/stock-write-database.ts";

const headers = { "Cache-Control": "no-store" };

// Read-only list of finished goods: pending-packing products, then the stock_products_bio snapshots.
function str(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function GET(request: NextRequest) {
  // Read outside the try block: reading the request makes this handler dynamic, so `next build` bails out of
  // prerendering instead of running (and logging) the handler. The bail-out must not be caught.
  if (request.nextUrl.searchParams.size !== 0) return NextResponse.json({ ok: false, message: "คำขอไม่ถูกต้อง" }, { status: 400, headers });
  try {
    const user = await readCurrentFactoryUser();
    if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    requireFactoryModule(user, "finished_goods_orders");
    const data = await withStockWriteTransaction(async db => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      // Every period is listed (periods only group the BIO screen). A code that appears in several periods
      // is offered once, from the most recent period that has it.
      const bio = await db.query(
        `SELECT l.id::text AS id, to_char(d.document_date, 'YYYY-MM') AS period, l.source_data
         FROM foliar_fertilizer.m_stock_documents d
         JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
         WHERE d.document_type = 'SNAPSHOT' AND d.status = 'CONFIRMED' AND d.customer_id IS NULL
           AND d.source_group_code LIKE 'stock_products_bio:stock:%'
         ORDER BY d.document_date DESC, l.line_no, l.id`,
        [],
      );
      const seen = new Set<string>();
      const materials = [];
      for (const row of bio) {
        const raw = row.source_data;
        if (!isBioRow(raw) || raw.kind !== "stock") continue;
        const source = raw.origin === "manual" ? recalcStockRow(raw) : raw;
        const code = str(source.item.code.text), name = str(source.item.name.text);
        if (!code && !name) continue;
        const key = code || `row-${String(row.id)}`;
        if (seen.has(key)) continue;
        seen.add(key);
        materials.push({ id: `bio-${String(row.id)}`, source: "bio" as const, period: String(row.period), code, name, unit: str(source.item.unit.text), remaining: str(source.summary.remaining_quantity.text) });
      }
      return [...await readPendingPackingMaterials(db, todayInBangkok()), ...materials];
    });
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError) return authErrorResponse(error);
    console.error("Finished goods materials request failed", error);
    return NextResponse.json({ ok: false, message: "โหลดรายการวัสดุไม่สำเร็จ" }, { status: 503, headers });
  }
}
