
import "server-only";
import { businessContext } from "../factory-runtime/business-context.ts";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { connection } from "next/server";

import {
  FactoryAuthError,
  requireFactoryModule,
  requireFactoryRole,
  type AuthenticatedFactoryUser,
} from "./auth-service.ts";

import { isFactorySession } from "../factory-runtime/session.ts";
import { SESSION_COOKIE } from "./auth-http.ts";
import { verifyFirebaseSessionCookie } from "./firebase-admin.ts";
import { findFactoryUserByUid } from "./access-repository.ts";

export async function readCurrentFactoryUser():
  Promise<AuthenticatedFactoryUser | null> {
  const scoped = businessContext();
  if (scoped) return scoped.user;
  await connection();

  const session = (await cookies()).get(SESSION_COOKIE)?.value;

  // Unmigrated modules may only use the original database and session.
  if (isFactorySession(session)) return null;
  if (!session) {
    console.warn("FACTORY_AUTH_SESSION_MISSING");
    return null;
  }

  try {
    const decoded = await verifyFirebaseSessionCookie(session);
    const user = await findFactoryUserByUid(decoded.uid);

    if (!user) {
      console.warn("FACTORY_AUTH_USER_UNAVAILABLE");
      return null;
    }

    return user;
  } catch (error: unknown) {
    if (
      error instanceof FactoryAuthError &&
      error.status === 401
    ) {
      return null;
    }

    throw error;
  }
}

export async function requireAuthenticatedFactoryUser():
  Promise<AuthenticatedFactoryUser> {
  const user = await readCurrentFactoryUser();

  if (user) return user;

  redirect("/login");
}

export async function requireAuthenticatedFactoryModule(
  moduleKey: string,
) {
  const user = await requireAuthenticatedFactoryUser();

  requireFactoryModule(user, moduleKey);

  return user;
}

export async function requireAuthenticatedFactoryRole(
  roleCode: string,
) {
  const user = await requireAuthenticatedFactoryUser();

  requireFactoryRole(user, roleCode);

  return user;
}
