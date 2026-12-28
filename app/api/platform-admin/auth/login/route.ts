
import { NextResponse, type NextRequest } from "next/server";

import {
  FactoryAuthError,
  createCsrfToken,
} from "@/src/server/auth/auth-service.ts";

import {
  CSRF_COOKIE,
  PLATFORM_SESSION_COOKIE,
  SESSION_COOKIE,
  assertCsrf,
  assertTrustedAuthRequest,
  authErrorResponse,
  csrfCookieOptions,
  sessionCookieOptions,
} from "@/src/server/auth/auth-http.ts";

import {
  createFirebaseSessionCookie,
  verifyFirebaseIdToken,
} from "@/src/server/auth/firebase-admin.ts";

import {
  withPlatformTransaction,
} from "@/src/server/platform-admin/database.ts";

const EIGHT_HOURS = 8 * 60 * 60 * 1000;

type PlatformAdminRow = {
  firebase_uid: string;
  email: string;
  display_name: string | null;
};

export async function POST(request: NextRequest) {
  try {
    assertTrustedAuthRequest(request);
    assertCsrf(request);

    if (
      !request.headers
        .get("content-type")
        ?.startsWith("application/json")
    ) {
      throw new FactoryAuthError(
        "INVALID_REQUEST",
        400,
      );
    }

    const body = await request.json().catch(() => null);
    const idToken = body?.idToken;

    const decoded = await verifyFirebaseIdToken(idToken);

    if (!decoded.email || !decoded.email_verified) {
      throw new FactoryAuthError(
        "INVALID_CREDENTIALS",
        401,
      );
    }

    const admin = await withPlatformTransaction(
      async (client) => {
        const { rows } =
          await client.query<PlatformAdminRow>(
            `
            SELECT
              firebase_uid,
              email,
              display_name
            FROM platform_admin.platform_admins
            WHERE firebase_uid = $1
              AND is_active = true
            LIMIT 1
            `,
            [decoded.uid],
          );

        return rows[0] ?? null;
      },
      "read",
    );

    if (!admin) {
      throw new FactoryAuthError(
        "INVALID_CREDENTIALS",
        401,
      );
    }

    const expiresIn = EIGHT_HOURS;

    const sessionCookie =
      await createFirebaseSessionCookie(
        idToken,
        expiresIn,
      );

    const csrfToken = createCsrfToken();

    const response = NextResponse.json(
      {
        ok: true,
        user: {
          firebaseUid: admin.firebase_uid,
          email: admin.email,
          displayName: admin.display_name,
          role: "SUPER_ADMIN",
        },
        redirectTo: "/admin/factories",
      },
      {
        headers: {
          "Cache-Control": "no-store",
        },
      },
    );

    response.cookies.set(SESSION_COOKIE, "", { ...sessionCookieOptions, maxAge: 0 });
    response.cookies.set(
      PLATFORM_SESSION_COOKIE,
      sessionCookie,
      {
        ...sessionCookieOptions,
        expires: new Date(Date.now() + expiresIn),
      },
    );

    response.cookies.set(
      CSRF_COOKIE,
      csrfToken,
      {
        ...csrfCookieOptions,
        expires: new Date(Date.now() + expiresIn),
      },
    );

    return response;
  } catch (error) {
    return authErrorResponse(error);
  }
}
