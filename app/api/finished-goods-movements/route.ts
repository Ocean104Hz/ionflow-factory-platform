import { NextResponse, type NextRequest } from "next/server";
import { assertCsrf, assertTrustedAuthRequest, authErrorResponse } from "@/src/server/auth/auth-http.ts";
import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";
import { DocumentNumberError } from "@/src/server/document-number/service.ts";
import { deleteMovementReport, listMovementProducts, listMovementReports, MovementReportError, saveMovementReport } from "@/src/server/finished-goods-movements.ts";

const headers = { "Cache-Control": "no-store" };
const maxBody = 1_000_000;

async function access() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  return user;
}

function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  const known = error instanceof MovementReportError || error instanceof DocumentNumberError;
  if (!known) console.error("Finished goods movement request failed", error);
  return NextResponse.json({ ok: false, message: known ? error.message : "เปิดหรือบันทึกใบรายงานรับ-จ่ายสินค้าสำเร็จรูปไม่สำเร็จ" },
    { status: known ? error.status : 503, headers });
}

export async function GET(request: NextRequest) {
  // Read outside try so the prerender bail-out of next build is not caught.
  const view = request.nextUrl.searchParams.get("view");
  try {
    const user = await access();
    if (view !== null && view !== "products") throw new MovementReportError(400, "คำขอไม่ถูกต้อง");
    const data = view === "products" ? await listMovementProducts(user) : await listMovementReports(user);
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) { return failure(error); }
}

export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request, maxBody);
    assertCsrf(request);
    const user = await access();
    const raw = await request.text();
    if (Buffer.byteLength(raw) > maxBody) throw new MovementReportError(413, "เอกสารมีขนาดเกินกำหนด");
    let body: unknown;
    try { body = JSON.parse(raw); } catch { throw new MovementReportError(400, "ข้อมูลเอกสารไม่ถูกต้อง"); }
    const action = (body as { action?: unknown } | null)?.action;
    if (action !== "save" && action !== "delete") throw new MovementReportError(400, "คำขอไม่ถูกต้อง");
    const data = action === "save" ? await saveMovementReport(user, body) : await deleteMovementReport(user, body);
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) { return failure(error); }
}
