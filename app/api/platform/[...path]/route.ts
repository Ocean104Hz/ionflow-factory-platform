import { NextResponse, type NextRequest } from "next/server";
import {
  assertCsrf,
  assertTrustedAuthRequest,
  SESSION_COOKIE,
  authErrorResponse,
} from "@/src/server/auth/auth-http";
import { verifyFirebaseSessionCookie } from "@/src/server/auth/firebase-admin";
import {
  manage,
  managementEnabled,
  ManagementError,
} from "@/src/server/factories/management";
const headers = { "Cache-Control": "private, no-store" };
async function handle(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> },
) {
  try {
    if (!managementEnabled()) throw new ManagementError(404, "ไม่พบหน้า");
    let body: unknown;
    if (request.method !== "GET") {
      assertTrustedAuthRequest(request);
      assertCsrf(request);
      const raw = await request.text();
      if (
        !/^application\/json(?:;|$)/i.test(
          request.headers.get("content-type") ?? "",
        ) ||
        Buffer.byteLength(raw) > 12000
      )
        throw new ManagementError(400, "ข้อมูลไม่ถูกต้อง");
      try {
        body = JSON.parse(raw);
      } catch {
        throw new ManagementError(400, "ข้อมูลไม่ถูกต้อง");
      }
    }
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const data = await manage(
      async () =>
        session ? (await verifyFirebaseSessionCookie(session)).uid : null,
      request.method,
      (await params).path,
      body,
    );
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (e) {
    if (e instanceof ManagementError)
      return NextResponse.json(
        { ok: false, message: e.message },
        { status: e.status, headers },
      );
    return authErrorResponse(e);
  }
}
export { handle as GET, handle as POST, handle as PATCH };
