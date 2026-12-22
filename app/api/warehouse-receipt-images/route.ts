import { type NextRequest, NextResponse } from "next/server";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth";
import { getFactoryDatabasePool } from "@/src/server/auth/access-repository";
import { WarehouseDocumentError } from "@/src/server/warehouse-documents";
import { listReceivingImages, openReceivingImage, syncReceivingImages } from "@/src/server/warehouse-receipt-images";

const headers = { "Cache-Control": "no-store" };
const maxBytes = 29 * 1024 * 1024;
async function currentUser() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, "raw_material_receiving");
  return user;
}
function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  if (error instanceof WarehouseDocumentError) return NextResponse.json({ ok: false, message: error.message }, { headers, status: error.status });
  console.error("Receiving image request failed", { name: error instanceof Error ? error.name : "UnknownError" });
  return NextResponse.json({ ok: false, message: "จัดการรูปภาพไม่สำเร็จ กรุณาลองใหม่" }, { headers, status: 503 });
}
async function readBoundedJson(request: NextRequest): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new WarehouseDocumentError(400, "ไม่พบข้อมูลรูปภาพ");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new WarehouseDocumentError(413, "รูปภาพมีขนาดเกินกำหนด"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown; }
  catch { throw new WarehouseDocumentError(400, "ข้อมูลรูปภาพไม่ถูกต้อง"); }
}
export async function GET(request: NextRequest) {
  try {
    await currentUser();
    const documentNo = request.nextUrl.searchParams.get("documentNo") ?? "";
    const imageId = request.nextUrl.searchParams.get("imageId");
    const database = getFactoryDatabasePool();
    if (!imageId) return NextResponse.json({ ok: true, data: await listReceivingImages(database, documentNo) }, { headers });
    const file = await openReceivingImage(database, documentNo, imageId);
    return new Response(file.bytes, { headers: { ...headers, "Content-Type": file.mime, "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)}`, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin" } });
  } catch (error) { return failure(error); }
}
export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request, maxBytes);
    assertCsrf(request);
    await currentUser();
    const body = await readBoundedJson(request);
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new WarehouseDocumentError(400, "ข้อมูลรูปภาพไม่ถูกต้อง");
    const data = body as Record<string, unknown>;
    if (data.action !== "sync") throw new WarehouseDocumentError(400, "คำสั่งรูปภาพไม่ถูกต้อง");
    const client = await getFactoryDatabasePool().connect();
    try {
      await client.query("BEGIN");
      const result = await syncReceivingImages(client, data.documentNo as string, data.selection, data.files);
      await client.query("COMMIT");
      return NextResponse.json({ ok: true, data: result }, { headers });
    } catch (error) {
      try { await client.query("ROLLBACK"); } catch { /* connection is released below */ }
      throw error;
    } finally { client.release(); }
  } catch (error) { return failure(error); }
}
