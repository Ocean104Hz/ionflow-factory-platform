
import "server-only";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import { isFactorySession } from "../factory-runtime/session.ts";
import { PLATFORM_SESSION_COOKIE } from "../auth/auth-http.ts";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { verifyFirebaseSessionCookie } from "../auth/firebase-admin.ts";

import { withPlatformTransaction } from "./database.ts";

export type AuthenticatedPlatformAdmin = {
  firebaseUid: string;
  email: string;
  displayName: string | null;
};

type PlatformAdminRow = {
  firebase_uid: string;
  email: string;
  display_name: string | null;
};

export class PlatformAuthError extends Error {
  constructor(
    public readonly status: 401 | 403,
    message: string,
  ) {
    super(message);
    this.name = "PlatformAuthError";
  }
}

async function requirePlatformIdentity(): Promise<string> {
  await connection();

  const session = (await cookies())
    .get(PLATFORM_SESSION_COOKIE)?.value;

  if (!session || isFactorySession(session)) {
    throw new PlatformAuthError(
      401,
      "Authentication required",
    );
  }

  try {
    const decoded =
      await verifyFirebaseSessionCookie(session);

    // A copied legacy Remember Me credential must not extend admin access.
    if (!Number.isSafeInteger(decoded.iat) || !Number.isSafeInteger(decoded.exp) ||
        decoded.exp <= decoded.iat || decoded.exp - decoded.iat > 8 * 3600 ||
        !decoded.email || !decoded.email_verified) {
      throw new PlatformAuthError(
        401,
        "Invalid or unverified platform identity",
      );
    }

    return decoded.uid;
  } catch (error: unknown) {
    if (
      error instanceof FactoryAuthError &&
      error.status === 401
    ) {
      throw new PlatformAuthError(
        401,
        "Invalid or expired session",
      );
    }

    throw error;
  }
}

export async function requirePlatformAdmin():
  Promise<AuthenticatedPlatformAdmin> {

  const uid = await requirePlatformIdentity();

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
          [uid],
        );

      const row = rows[0];

      if (!row) {
        return null;
      }

      return {
        firebaseUid: row.firebase_uid,
        email: row.email,
        displayName: row.display_name,
      };
    },
    "read",
  );

  if (!admin) {
    throw new PlatformAuthError(
      403,
      "Platform administrator access required",
    );
  }

  return admin;
}

export async function readCurrentPlatformAdmin():
  Promise<AuthenticatedPlatformAdmin | null> {

  try {
    return await requirePlatformAdmin();
  } catch (error: unknown) {
    if (error instanceof PlatformAuthError) {
      return null;
    }

    throw error;
  }
}

export async function requireAuthenticatedPlatformAdmin():
  Promise<AuthenticatedPlatformAdmin> {

  const admin = await readCurrentPlatformAdmin();

  if (!admin) {
    redirect("/admin/login");
  }

  return admin;
}
