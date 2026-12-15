import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import {
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
  SESSION_COOKIE,
} from "../auth/auth-http.ts";
import { verifyFirebaseSessionCookie } from "../auth/firebase-admin.ts";
import { legacyRead } from "./legacy-boundary.ts";
export async function rehearsalResponse(
  request: NextRequest,
  resource: "masters" | "branding" | "access",
) {
  try {
    const write = request.method !== "GET";
    if (write) {
      assertTrustedAuthRequest(request);
      assertCsrf(request);
    }
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const data = await legacyRead(
      async () =>
        session ? (await verifyFirebaseSessionCookie(session)).uid : null,
      resource,
      write,
      write ? await request.json().catch(() => null) : undefined,
    );
    return NextResponse.json(
      { ok: true, data },
      { headers: { "Cache-Control": "private, no-store" } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
