import { NextResponse, type NextRequest } from "next/server";
import { todayInBangkok } from "@/src/lib/date/thai-date";
import { authErrorResponse } from "@/src/server/auth/auth-http";
import { FactoryAuthError } from "@/src/server/auth/auth-service";
import { requireMaterialIssueUser } from "@/src/server/material-issues/material-issue-service";
import { readIssueMaterials, readIssueProducts } from "@/src/server/material-issues/material-issue-stock";
import { readConfiguredWipStockOpening } from "@/src/server/organic-documents";
import { readWipStockLedgerProjection } from "@/src/server/stock/wip-stock-service";
import { withStockWriteTransaction } from "../../stock/_lib/stock-write-database";

const headers = { "Cache-Control": "no-store" };

/** Read-only stock for the pickers of the material issue form: ?type=materials or ?type=products. */
export async function GET(request: NextRequest) {
  const type = request.nextUrl.searchParams.get("type");
  if (type !== "materials" && type !== "products")
    return NextResponse.json({ ok: false, message: "คำขอไม่ถูกต้อง" }, { status: 400, headers });
  try {
    await requireMaterialIssueUser();
    const today = todayInBangkok();
    const data = await withStockWriteTransaction(async (db) => {
      await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
      if (type === "materials") return readIssueMaterials(db, today);
      const opening = await readConfiguredWipStockOpening(db);
      const ledger = opening && opening.opening_date <= today
        ? await readWipStockLedgerProjection(db, { ...opening, through_date: today })
        : null;
      return readIssueProducts(db, today, ledger);
    });
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    if (error instanceof FactoryAuthError) return authErrorResponse(error);
    console.error("MATERIAL_ISSUE_STOCK_READ_FAILED", error instanceof Error ? error.message : "");
    return NextResponse.json({ ok: false, message: "โหลดข้อมูลสต็อกไม่สำเร็จ กรุณาลองใหม่" }, { status: 503, headers });
  }
}
