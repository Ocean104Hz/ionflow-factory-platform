import { after, type NextRequest, NextResponse } from "next/server";
import {
  SESSION_COOKIE,
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
} from "@/src/server/auth/auth-http";
import {
  FactoryAuthError,
  requireFactoryModule,
} from "@/src/server/auth/auth-service";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth";
import { readHubJson } from "@/src/server/sales-hub/contract";
import { HubIntegrationError } from "@/src/server/sales-hub/errors";
import {
  changeFactoryOrder,
  changeHubProduction,
  readHubOrders,
} from "@/src/server/sales-hub/production";

import { isFactorySession } from "@/src/server/factory-runtime/session.ts";
import { flushFactoryOutbox } from "@/src/server/sales-hub/outbox.ts";
import {
  legacyReadSource,
  withFactoryRead,
} from "@/src/server/factory-runtime/read.ts";

const headers = { "Cache-Control": "no-store" };
async function access() {
  const user = await readCurrentFactoryUser();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  requireFactoryModule(user, "production_orders");
  return user;
}

function failure(error: unknown) {
  if (error instanceof FactoryAuthError) return authErrorResponse(error);
  const known = error instanceof HubIntegrationError;
  if (!known) console.error("HUB_PRODUCTION_REQUEST_FAILED");
  return NextResponse.json(
    {
      ok: false,
      error: known
        ? error.message
        : "เชื่อมข้อมูลคำสั่งผลิตจาก Sales Hub ไม่สำเร็จ",
    },
    { headers, status: known ? error.status : 503 },
  );
}

export async function GET(request: NextRequest) {
  try {
    const data = await withFactoryRead(request, "production_orders", (_, db) =>
      readHubOrders(db),
    );
    return NextResponse.json({ ok: true, data }, { headers });
  } catch (error) {
    return failure(error);
  }
}

export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request, 8192);
    assertCsrf(request);
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    const ids = request.nextUrl.searchParams.getAll("factoryId");
    if (isFactorySession(session)) {
      if (ids.length !== 1) throw new FactoryAuthError("ACCESS_DENIED", 403);
      const result = await changeFactoryOrder(
        session,
        ids[0],
        request.headers.get("idempotency-key"),
        await readHubJson(request, 8192),
      );
      // The transaction has committed. A failed delivery leaves its durable event for retry.
      after(async () => {
        try {
          await flushFactoryOutbox(ids[0], result.id);
        } catch {
          console.error("FACTORY_ORDER_DELIVERY_DEFERRED");
        }
      });
      return NextResponse.json({ ok: true, ...result }, { headers });
    }
    if (ids.length || request.headers.has("idempotency-key"))
      throw new FactoryAuthError("ACCESS_DENIED", 403);
    const user = await access();
    await changeHubProduction(await readHubJson(request, 8192), user.email);
    return NextResponse.json(
      { ok: true, data: await readHubOrders(legacyReadSource()) },
      { headers },
    );
  } catch (error) {
    return failure(error);
  }
}
