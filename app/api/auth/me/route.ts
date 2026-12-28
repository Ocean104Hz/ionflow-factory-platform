import { isFactorySession } from "@/src/server/factory-runtime/session.ts";
import { withFactorySession } from "@/src/server/factory-runtime/routing.ts";
import { NextResponse, type NextRequest } from "next/server";
import { FactoryAuthError } from "@/src/server/auth/auth-service.ts";
import {
  authErrorResponse,
  publicUser,
  SESSION_COOKIE,
} from "@/src/server/auth/auth-http.ts";
import { readCurrentFactoryUser } from "@/src/server/auth/server-auth.ts";

export async function GET(request: NextRequest) {
  try {
    if (request.nextUrl.searchParams.has("factoryId"))
      throw new FactoryAuthError("INVALID_REQUEST", 400);
    const session = request.cookies.get(SESSION_COOKIE)?.value;
    if (isFactorySession(session)) {
      const result = await withFactorySession(
        session,
        null,
        async ({ factory, user }) => ({
          ok: true,
          factory,
          user: publicUser(user),
        }),
      );
      return NextResponse.json(result, {
        headers: { "Cache-Control": "no-store" },
      });
    }
    const user = await readCurrentFactoryUser();
    if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
    return NextResponse.json(
      { ok: true, user: publicUser(user) },
      { headers: { "Cache-Control": "no-store" } },
    );
  } catch (error) {
    return authErrorResponse(error);
  }
}
