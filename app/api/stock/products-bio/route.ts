import { createHash } from "node:crypto";
import { NextResponse, type NextRequest } from "next/server";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service.ts";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { MODULE_KEY, validPeriod, type PreviewWorkbook, type StockRow } from "@/src/features/stock_products_bio/stock_products_bio_domain";
import { previewBioExcel } from "@/src/server/stock-products-bio/excel-preview";
import { parseStoredRows } from "@/src/features/stock_products_bio/stock_products_bio_client";
import { isStockTotalRow } from "@/src/features/stock_products_bio/stock_products_bio_totals";
import { readBioReport } from "@/src/server/stock-products-bio/repository";
import { BioImportError, candidates, periodOccupied, previewFingerprint, saveFirstImport, verifyPeriod } from "@/src/server/stock-products-bio/import-service";
import { withStockWriteTransaction } from "../_lib/stock-write-database.ts";
const headers = { "Cache-Control": "no-store" };
const maxBytes = 4 * 1024 * 1024;
async function authorize() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, MODULE_KEY);
  return user;
}
function fail(code: string, status: number) { return NextResponse.json({ ok: false, code }, { status, headers }); }
export async function GET(request: NextRequest) {
  try {
    await authorize(); const p = request.nextUrl.searchParams; const period = p.get("period");
    // Yearly summary: every month of one year, aggregated per product. Read-only.
    const year = p.get("year");
    if (year !== null) {
      if (p.size !== 1 || !/^\d{4}$/.test(year) || Number(year) < 1900) return fail("INVALID_PERIOD", 400);
      const months = await withStockWriteTransaction(async db => {
        await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY");
        const found: { period: string; rows: { item: StockRow["item"]; summary: StockRow["summary"] }[] }[] = [];
        for (let month = 1; month <= 12; month++) {
          const monthPeriod = `${year}-${String(month).padStart(2, "0")}`;
          const stored = await readBioReport(db, monthPeriod);
          const rows = parseStoredRows({ ok: true, rows: stored }, monthPeriod)
            .filter((row): row is StockRow => row.kind === "stock" && !isStockTotalRow(row))
            .map(row => ({ item: row.item, summary: row.summary }));
          if (rows.length > 0) found.push({ period: monthPeriod, rows });
        }
        return found;
      });
      return NextResponse.json({ ok: true, year, months }, { headers });
    }
    if (p.size !== 1 || !period || !validPeriod(period)) return fail("INVALID_PERIOD", 400);
    const rows = await withStockWriteTransaction(async db => { await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); return readBioReport(db, period); });
    return NextResponse.json({ ok: true, rows }, { headers });
  } catch (e) { if (e instanceof FactoryAuthError) return authErrorResponse(e); return fail("BIO_READ_FAILED", 503); }
}
export async function POST(request: NextRequest) {
  try {
    const user = await authorize();
    assertTrustedAuthRequest(request, maxBytes); assertCsrf(request);
    if (!request.headers.get("content-type")?.toLowerCase().startsWith("multipart/form-data")) return fail("INVALID_CONTENT_TYPE", 400);
    const data = await request.formData();
    const action = data.get("action");
    if (action !== "import_preview" && action !== "import_confirm") return fail("INVALID_ACTION", 400);
    const allowed = action === "import_confirm" ? ["action", "file", "period", "preview_token", "selected_rows", "confirm"] : ["action", "file", "period"];
    if ([...data.keys()].some(k => !allowed.includes(k)) || allowed.some(k => data.getAll(k).length > 1)) return fail("INVALID_FIELDS", 400);
    const file = data.get("file");
    if (!file || typeof file === "string" || !/\.(xls|xlsx)$/i.test(file.name) || file.size === 0 || file.size > maxBytes || file.name.length > 255 || file.name.includes("\0")) return fail("XLSX_REQUIRED", 400);
    const period = data.get("period");
    if ((period !== null && (typeof period !== "string" || !validPeriod(period))) || (action === "import_confirm" && period === null)) return fail("INVALID_PERIOD", 400);
    let workbook: PreviewWorkbook;
    try { workbook = await previewBioExcel(file); } catch (error) {
      // Do not return workbook contents or arbitrary exception text to the browser.
      const code = error instanceof Error ? error.message.split(":", 1)[0] : "";
      if (["HEADER_MISMATCH", "SHEET_LAYOUT_MISMATCH", "SHEET_SIZE_UNSUPPORTED", "BIO_XLS_SIGNATURE_INVALID"].includes(code)) return fail(code, 400);
      return fail("BIO_PREVIEW_FAILED_XLSX_OR_LAYOUT", 400);
    }
    // Keep the existing preview UI contract. Without a selected period no confirm token is returned.
    if (action === "import_preview" && period === null) return NextResponse.json({ ok: true, workbook }, { headers });
    if (typeof period !== "string") return fail("INVALID_PERIOD", 400);
    verifyPeriod(workbook, period);
    const digest = createHash("sha256").update(Buffer.from(await file.arrayBuffer())).digest("hex");
    const token = previewFingerprint(workbook, period, user.id, digest);
    if (action === "import_preview") {
      const occupied = await withStockWriteTransaction(async db => { await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); return periodOccupied(db, period); });
      return NextResponse.json({ ok: true, workbook, candidates: candidates(workbook), preview_token: token, import_available: !occupied }, { headers });
    }
    if (data.get("confirm") !== "true" || data.get("preview_token") !== token) return fail("BIO_CONFIRM_OR_PREVIEW_MISMATCH", 409);
    const raw = data.get("selected_rows");
    if (typeof raw !== "string" || raw.length > 200000) return fail("INVALID_SELECTION", 400);
    let selection: unknown;
    try { selection = JSON.parse(raw); } catch { return fail("INVALID_SELECTION", 400); }
    if (!Array.isArray(selection)) return fail("INVALID_SELECTION", 400);
    const entries: unknown[] = selection;
    if (!entries.every((v): v is string => typeof v === "string" && v.length <= 200)) return fail("INVALID_SELECTION", 400);
    const result = await withStockWriteTransaction(db => saveFirstImport(db, workbook, period, entries));
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (e) {
    if (e instanceof FactoryAuthError) return authErrorResponse(e);
    if (e instanceof BioImportError) return fail(e.code, e.status);
    return fail("BIO_IMPORT_UNAVAILABLE", 503);
  }
}
