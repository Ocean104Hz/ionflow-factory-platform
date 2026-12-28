import type { NextRequest } from "next/server";
import {
  SESSION_COOKIE,
  assertCsrf,
  assertTrustedAuthRequest,
} from "@/src/server/auth/auth-http";
import { FactoryAuthError } from "@/src/server/auth/auth-service";
import { isFactorySession } from "@/src/server/factory-runtime/session.ts";
import { readHubJson } from "@/src/server/sales-hub/contract";
import { HubIntegrationError } from "@/src/server/sales-hub/errors";
import {
  inspectOutbox,
  retryOutbox,
} from "@/src/server/sales-hub/outbox-recovery.ts";

type Context = { params: Promise<{ factoryId: string }> };
const headers = { "Cache-Control": "private, no-store" };
function session(request: NextRequest) {
  const value = request.cookies.get(SESSION_COOKIE)?.value;
  if (!isFactorySession(value))
    throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  return value;
}
function failure(error: unknown) {
  const status =
    error instanceof FactoryAuthError || error instanceof HubIntegrationError
      ? error.status
      : 503;
  return Response.json({ ok: false }, { status, headers });
}
export async function GET(request: NextRequest, { params }: Context) {
  try {
    const data = await inspectOutbox(
      session(request),
      (await params).factoryId,
      request.nextUrl.searchParams,
    );
    return Response.json({ ok: true, ...data }, { headers });
  } catch (error) {
    return failure(error);
  }
}
export async function POST(request: NextRequest, { params }: Context) {
  try {
    assertTrustedAuthRequest(request, 2048);
    assertCsrf(request);
    if (request.nextUrl.search)
      throw new FactoryAuthError("INVALID_REQUEST", 400);
    const data = await retryOutbox(
      session(request),
      (await params).factoryId,
      request.headers.get("idempotency-key"),
      await readHubJson(request, 2048),
    );
    return Response.json({ ok: true, ...data }, { status: 202, headers });
  } catch (error) {
    return failure(error);
  }
}
