import "server-only";
import { Client } from "pg";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { createMembershipGuards } from "./membership.ts";
import { factoryRegistry } from "./repository.ts";

export type FactoryOption = {
  id: string;
  name: string;
  code: string;
  company: string;
  companyId: string;
  roles: readonly string[];
};
export type PreviewData = {
  displayName: string;
  factories: FactoryOption[];
  current?: string;
};
type Outcome =
  | { state: "disabled" | "signedOut" | "denied" | "error" }
  | { state: "ready"; data: PreviewData };

// Only the disposable harness provisions this local database and a per-run cluster ID.
// No fallback to the legacy connection, including on lookup failure.
export async function loadPreview(
  verifiedUid: () => Promise<string | null>,
  selector?: string,
): Promise<Outcome> {
  const cluster = process.env.FACTORY_PREVIEW_CLUSTER;
  const password = process.env.FACTORY_PREVIEW_PASSWORD;
  if (
    (process.env.NODE_ENV !== "development" &&
      process.env.NODE_ENV !== "test") ||
    process.env.FACTORY_PREVIEW !== "enabled" ||
    process.env.K_SERVICE ||
    !cluster ||
    !/^preview-[a-f0-9]{32}$/.test(cluster) ||
    !password
  )
    return { state: "disabled" };

  const db = new Client({
    host: "127.0.0.1",
    port: 59637,
    database: "factory_preview",
    user: "foliar_fertilizer_app",
    password,
    ssl: false,
    connectionTimeoutMillis: 3000,
    options:
      "-c search_path=pg_catalog -c statement_timeout=5000 -c default_transaction_read_only=on",
  });
  try {
    const uid = await verifiedUid();
    if (!uid) return { state: "signedOut" };
    await db.connect();
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const check = await db.query(
      `SELECT 1 FROM pg_roles WHERE rolname=current_user
      AND current_user='foliar_fertilizer_app' AND NOT rolsuper AND NOT rolbypassrls
      AND current_database()='factory_preview' AND current_setting('cluster_name')=$1
      AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=59637`,
      [cluster],
    );
    if (check.rowCount !== 1) return { state: "disabled" };

    // Same active user / global login prerequisite as findFactoryUserByUid.
    // A global role never contributes to the scoped roles below.
    const {
      rows: [user],
    } = await db.query<{ id: string; display_name: string }>(
      `
      SELECT u.id::text, u.display_name FROM foliar_fertilizer.app_users u
      WHERE u.firebase_uid=$1 AND u.is_active AND EXISTS (
        SELECT 1 FROM foliar_fertilizer.app_user_roles ur
        JOIN foliar_fertilizer.app_roles r ON r.id=ur.role_id AND r.is_active WHERE ur.user_id=u.id
      )`,
      [uid],
    );
    if (!user) return { state: "signedOut" };
    const guards = createMembershipGuards(
      async () => ({ id: user.id, firebaseUid: uid }),
      db,
    );
    const current =
      selector === undefined
        ? undefined
        : (await guards.requireFactoryAccess(selector)).factoryId;
    const authorized = await guards.listAuthorizedFactories();
    const registry = factoryRegistry(db);
    const factories: FactoryOption[] = [];
    for (const row of authorized) {
      const factory = await registry.factoryById(row.factoryId);
      const company = await registry.companyById(row.companyId);
      if (
        factory?.status !== "ACTIVE" ||
        company?.status !== "ACTIVE" ||
        factory.company_id !== company.id
      )
        return { state: "denied" };
      factories.push({
        id: factory.id,
        name: factory.name,
        code: factory.code,
        company: company.name,
        companyId: company.id,
        roles: row.roles,
      });
    }
    await db.query("COMMIT");
    return {
      state: "ready",
      data: { displayName: user.display_name, factories, current },
    };
  } catch (error) {
    if (error instanceof FactoryAuthError && error.status === 401)
      return { state: "signedOut" };
    if (error instanceof FactoryAuthError && error.status === 403)
      return { state: "denied" };
    return { state: "error" };
  } finally {
    // Dedicated disposable connection. Closing also aborts any incomplete read.
    await db.end().catch(() => undefined);
  }
}
