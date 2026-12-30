import "server-only";
import type { PoolClient } from "pg";
import {
  FactoryAuthError,
  type AuthenticatedFactoryUser,
} from "../auth/auth-service.ts";
import {
  assertFactoryIdentityReady,
  verifyFirebaseSessionCookie,
} from "../auth/firebase-admin.ts";
import { withPlatformTransaction } from "../platform-admin/database.ts";
import { activeFactory } from "./admin.ts";
import { withRuntimeTransaction } from "./membership.ts";
import { openFactorySession } from "./session.ts";

type Identity = { uid: string; email?: string; email_verified?: boolean };
type Factory = { id: string; code: string; name: string };
type Context = {
  factory: Factory;
  user: AuthenticatedFactoryUser;
  client: PoolClient;
  schema: string;
  canChangeOrders: boolean;
  jobId: string;
};

function requireIdentity(identity: Identity) {
  if (
    !identity.uid ||
    !identity.email?.trim() ||
    identity.email_verified !== true
  )
    throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  return identity.email.trim().toLowerCase();
}

async function withMember<T>(
  factoryId: string,
  identity: Identity,
  work: (context: Context) => Promise<T>,
  loginCode?: string,
  mode: "read" | "order-write" = "read",
) {
  const email = requireIdentity(identity);
  const active = await activeFactory(factoryId);
  const denied = loginCode
    ? new FactoryAuthError("INVALID_CREDENTIALS", 401)
    : new FactoryAuthError("ACCESS_DENIED", 403);
  if (!active || (loginCode && active.code !== loginCode)) throw denied;
  const connected = active.hubConnected && process.env.FACTORY_SERVICES_ENABLED === "true";
  if (mode === "order-write" && !connected) throw denied;
  const factory = { id: factoryId, code: active.code, name: active.name };

  return withRuntimeTransaction(
    factoryId,
    active.ref,
    mode === "order-write" ? "write" : "read",
    async (client, schema, role) => {
      // Serialize with incoming dispatches before checking the live membership.
      if (mode === "order-write") {
        await client.query(
          "SELECT pg_advisory_xact_lock(hashtextextended($1,0))",
          [schema + "/hub"],
        );
      }
      const result = await client.query<
        AuthenticatedFactoryUser & { canChangeOrders: boolean }
      >(
        `SELECT u.id::text, u.firebase_uid AS "firebaseUid", u.email, u.display_name AS "displayName",
              bool_or(r.is_system AND r.code='factory_admin' AND m.module_key='production_orders') IS TRUE AS "canChangeOrders",
              array_agg(DISTINCT r.code) AS roles,
              COALESCE(array_agg(DISTINCT m.module_key) FILTER (WHERE m.module_key IS NOT NULL),'{}') AS modules
       FROM "${schema}".app_users u
       JOIN "${schema}".app_user_roles ur ON ur.user_id=u.id
       JOIN "${schema}".app_roles r ON r.id=ur.role_id AND r.is_active
       LEFT JOIN "${schema}".app_role_modules rm ON rm.role_id=r.id
       LEFT JOIN "${schema}".app_modules m ON m.module_key=rm.module_key AND m.is_active
       WHERE current_user=$3 AND u.firebase_uid=$1 AND u.email=$2 AND u.is_active
       GROUP BY u.id`,
        [identity.uid, email, role],
      );
      if (result.rowCount !== 1) throw denied;
      const { canChangeOrders, ...user } = result.rows[0];
      // Scope only Hub-backed pages. Local production V1, stock and master data remain available.
      if (!connected) user.modules = user.modules.filter(key =>
        !["production_orders", "invoices", "delivery_orders", "products"].includes(key));
      if (
        mode === "order-write" &&
        (canChangeOrders !== true ||
          !user.modules.includes("production_orders"))
      )
        throw denied;
      return work({
        factory,
        user,
        client,
        schema,
        canChangeOrders: connected && canChangeOrders === true,
        jobId: active.jobId,
      });
    },
  );
}

export async function resolveFactoryLogin(code: unknown, identity: Identity) {
  assertFactoryIdentityReady();
  requireIdentity(identity);
  if (
    typeof code !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9-]{1,29}$/.test(code.trim())
  )
    throw new FactoryAuthError("INVALID_REQUEST", 400);
  const normalized = code.trim().toUpperCase();
  const id = await withPlatformTransaction(async (client) => {
    const result = await client.query<{ id: string }>(
      "SELECT id FROM platform_admin.factories WHERE code=$1 AND status='ACTIVE'",
      [normalized],
    );
    return result.rowCount === 1 ? result.rows[0].id : null;
  });
  if (!id) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  return withMember(
    id,
    identity,
    async ({ factory, user }) => ({ factory, user }),
    normalized,
  );
}

// The URL is only a consistency check. Credentials, schema and user all
// come from the authenticated session and the server's registry.
export async function withFactorySession<T>(
  session: string,
  expectedId: string | null,
  work: (context: Context) => Promise<T>,
  mode: "read" | "order-write" = "read",
) {
  const { factoryId, credential } = openFactorySession(session);
  if (expectedId !== null && expectedId !== factoryId)
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  assertFactoryIdentityReady();
  const identity = await verifyFirebaseSessionCookie(credential);
  if (mode === "order-write" && !expectedId)
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  return withMember(factoryId, identity, work, undefined, mode);
}
