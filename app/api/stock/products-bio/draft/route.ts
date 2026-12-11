import { NextResponse, type NextRequest } from "next/server";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service.ts";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { MODULE_KEY, validPeriod } from "@/src/features/stock_products_bio/stock_products_bio_domain";
import { parseStoredRows } from "@/src/features/stock_products_bio/stock_products_bio_client";
import { readBioReport } from "@/src/server/stock-products-bio/repository";
import { draftRevision, parseDraftRequest, saveBioDraft } from "@/src/server/stock-products-bio/draft-service";
import { BioImportError } from "@/src/server/stock-products-bio/import-service";
import { withStockWriteTransaction } from "../../_lib/stock-write-database.ts";
const headers = { "Cache-Control": "no-store" };
const MAX_BYTES = 4 * 1024 * 1024;
async function authorize() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, MODULE_KEY);
  return user;
}
function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof BioImportError) return NextResponse.json({ ok: false, code: error.code }, { status: error.status, headers });
  return NextResponse.json({ ok: false, code: "BIO_DRAFT_UNAVAILABLE" }, { status: 503, headers });
}
export async function GET(request: NextRequest) {
  try {
    const user = await authorize(); const p = request.nextUrl.searchParams; const period = p.get("period");
    if (p.size !== 1 || !period || !validPeriod(period)) throw new BioImportError("INVALID_PERIOD");
    const rows = await withStockWriteTransaction(async db => { await db.query("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ, READ ONLY"); return readBioReport(db, period); });
    parseStoredRows({ ok: true, rows }, period);
    return NextResponse.json({ ok: true, rows, revision: draftRevision(rows, period, user.id) }, { headers });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    const user = await authorize(); assertTrustedAuthRequest(request, MAX_BYTES); assertCsrf(request);
    if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") throw new BioImportError("INVALID_CONTENT_TYPE");
    const reader = request.body?.getReader();
    if (!reader) throw new BioImportError("BIO_INVALID_DRAFT");
    const decoder = new TextDecoder("utf-8", { fatal: true }); let size = 0; let raw = "";
    try { for (;;) { const { value, done } = await reader.read(); if (done) break; size += value.byteLength; if (size > MAX_BYTES) { await reader.cancel(); throw new BioImportError("BIO_INVALID_DRAFT"); } raw += decoder.decode(value, { stream: true }); } raw += decoder.decode(); }
    finally { reader.releaseLock(); }
    let value: unknown; try { value = JSON.parse(raw); } catch { throw new BioImportError("BIO_INVALID_DRAFT"); }
    const input = parseDraftRequest(value);
    const result = await withStockWriteTransaction(db => saveBioDraft(db, input, user.id, readBioReport));
    return NextResponse.json({ ok: true, ...result }, { headers });
  } catch (error) { return failure(error); }
}
