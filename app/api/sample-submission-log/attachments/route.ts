import { type NextRequest, NextResponse } from "next/server";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http";
import { FactoryAuthError, requireFactoryModule } from "@/src/server/auth/auth-service";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth";
import { getFactoryDatabasePool } from "@/src/server/auth/access-repository";
import { QcError, writeQcDocument } from "@/src/server/qc-documents";
import { openSampleLogAttachment } from "@/src/server/sample-log-attachments";

const headers = { "Cache-Control": "no-store" };
const maxBytes = 29 * 1024 * 1024;
async function currentUser() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS",401);
  requireFactoryModule(user,"sample_submission_log");
  return user;
}
function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  const known = error instanceof QcError;
  if (!known) console.error("Sample log attachment request failed", { name: error instanceof Error ? error.name : "UnknownError" });
  return NextResponse.json({ ok: false, message: known ? error.message : "จัดการไฟล์แนบไม่สำเร็จ กรุณาลองใหม่" }, { headers, status: known ? error.status : 503 });
}
async function readBoundedJson(request: NextRequest): Promise<unknown> {
  const reader = request.body?.getReader();
  if (!reader) throw new QcError(400,"ไม่พบข้อมูลเอกสาร");
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > maxBytes) { await reader.cancel(); throw new QcError(413,"ไฟล์แนบมีขนาดเกินกำหนด"); }
      chunks.push(value);
    }
  } finally { reader.releaseLock(); }
  try { return JSON.parse(Buffer.concat(chunks).toString("utf8")); }
  catch { throw new QcError(400,"ข้อมูลเอกสารไม่ถูกต้อง"); }
}
export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request,maxBytes);
    assertCsrf(request);
    const user = await currentUser();
    const body = await readBoundedJson(request);
    if (typeof body !== "object" || body === null || Array.isArray(body)) throw new QcError(400,"ข้อมูลเอกสารไม่ถูกต้อง");
    const { action, document, version, files, numberReservationId } = body as Record<string,unknown>;
    if (action !== "save" || !Array.isArray(files)) throw new QcError(400,"คำสั่งไฟล์แนบไม่ถูกต้อง");
    if (Buffer.byteLength(JSON.stringify(document) ?? "") > 512 * 1024) throw new QcError(413,"เอกสารมีขนาดเกินกำหนด");
    return NextResponse.json({ ok: true, data: await writeQcDocument(user,"sample_submission_log",{ action, document, version, numberReservationId },undefined,files) }, { headers });
  } catch (error) { return failure(error); }
}
export async function GET(request: NextRequest) {
  try {
    await currentUser();
    const documentId = request.nextUrl.searchParams.get("documentId") ?? "";
    const attachmentId = request.nextUrl.searchParams.get("attachmentId") ?? "";
    const file = await openSampleLogAttachment(getFactoryDatabasePool(),documentId,attachmentId);
    return new Response(file.bytes, { headers: { ...headers, "Content-Type": file.mime, "Content-Disposition": `${file.mime === "application/pdf" ? "attachment" : "inline"}; filename="attachment"; filename*=UTF-8''${encodeURIComponent(file.name).replace(/['()*]/g, char => `%${char.charCodeAt(0).toString(16)}`)}`, "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "sandbox; default-src 'none'", "Cross-Origin-Resource-Policy": "same-origin" } });
  } catch (error) { return failure(error); }
}
