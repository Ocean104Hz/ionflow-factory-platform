import { createHash } from "node:crypto";
import { masterPreviewEnabled } from "./master-actions.ts";
import "server-only";
import { selectMasters, type MasterResult } from "./master-pilot.ts";
import { workspaceModules } from "./modules.ts";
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
export function workspaceView(uid: string, factory: string) {
  return createHash("sha256")
    .update(JSON.stringify([uid, factory]))
    .digest("hex");
}
export type PreviewData = {
  viewKey?: string;
  displayName: string;
  factories: FactoryOption[];
  current?: string;
  canReadMasters?: boolean;
  canManageMasters?: boolean;
  canUseWarehouse?: boolean;
  masters?: MasterResult[];
  modules?: Awaited<ReturnType<typeof workspaceModules>>;
};
type Outcome =
  | { state: "disabled" | "signedOut" | "denied" | "error" }
  | { state: "ready"; data: PreviewData };

// Only the disposable harness provisions this local database and a per-run cluster ID.
// No fallback to the legacy connection, including on lookup failure.
export async function loadPreview(
  verifiedUid: () => Promise<string | null>,
  selector?: string,
  view: "workspace" | "site_warehouse_master.read" = "workspace",
  lookup?: {
    kind: "sites" | "warehouses";
    id?: string;
    code?: string;
    active?: boolean;
    search?: string;
  },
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
    if (view !== "workspace" && view !== "site_warehouse_master.read")
      return { state: "denied" };
    const uid = await verifiedUid();
    if (!uid) return { state: "signedOut" };
    await db.connect();
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const check = await db.query(
      `SELECT 1 FROM pg_roles WHERE rolname=current_user
      AND current_user='foliar_fertilizer_app' AND session_user=current_user AND NOT rolsuper AND NOT rolbypassrls
      AND NOT pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER')
      AND current_setting('transaction_read_only')='on'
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
    const modules = current
      ? await workspaceModules(
          db,
          async () => ({ id: user.id, firebaseUid: uid }),
          current,
        )
      : undefined;
    // This operation is separate from business module availability. No role is supplied by the client.
    const serving =
      process.env.TEST_CUTOVER !== "1" ||
      (
        await db.query(
          "SELECT FROM foliar_fertilizer.rehearsal_state WHERE singleton AND phase='scoped'",
        )
      ).rowCount === 1;
    const canReadMasters =
      serving &&
      !!current &&
      authorized.some(
        (row) =>
          row.factoryId === current && row.roles.includes("factory_admin"),
      ) &&
      (
        await db.query(`SELECT 1 FROM foliar_fertilizer.app_roles r
      JOIN pg_class t ON t.oid=to_regclass('foliar_fertilizer.factory_scoped_masters')
      WHERE r.code='factory_admin' AND r.is_system AND r.is_active AND t.relrowsecurity AND t.relforcerowsecurity
      AND has_table_privilege(t.oid,'SELECT') AND NOT has_any_column_privilege(t.oid,'INSERT,UPDATE')
      AND NOT has_table_privilege(t.oid,'DELETE,TRUNCATE')`)
      ).rowCount === 1;
    let masters: MasterResult[] | undefined;
    if (view === "site_warehouse_master.read") {
      if (!current || !canReadMasters) return { state: "denied" };
      const scope = await guards.requireScopedFactoryRole(
        current,
        "factory_admin",
      );
      const installed = await db.query(
        `SELECT set_config('ionflow.factory_id',$1,true),
        set_config('ionflow.company_id',$2,true),set_config('ionflow.user_id',$3,true)
        FROM foliar_fertilizer.user_factory_roles fr JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id
        WHERE fr.factory_id=$1::text::uuid AND fr.user_id=$3::text::bigint AND r.code='factory_admin' AND r.is_system AND r.is_active`,
        [scope.factoryId, scope.companyId, scope.userId],
      );
      if (installed.rowCount !== 1) return { state: "denied" };
      // Reuse this verified REPEATABLE READ READ ONLY transaction. Never expose the client or scope.
      const reader: Parameters<typeof selectMasters>[0] = {
        userId: scope.userId,
        companyId: scope.companyId,
        factoryId: scope.factoryId,
        async query(parts, ...values) {
          const text = parts.reduce((s, part, i) => s + "$" + i + part);
          return (await db.query(text, values)).rows;
        },
      };
      if (lookup) {
        if (
          !["sites", "warehouses"].includes(lookup.kind) ||
          (lookup.id !== undefined &&
            !/^[a-zA-Z0-9_-]{1,100}$/.test(lookup.id)) ||
          (lookup.code !== undefined &&
            !/^[a-zA-Z0-9_-]{1,30}$/.test(lookup.code)) ||
          (lookup.search !== undefined &&
            (typeof lookup.search !== "string" ||
              lookup.search.length > 100)) ||
          (lookup.active !== undefined && typeof lookup.active !== "boolean")
        )
          return { state: "denied" };
        masters = await selectMasters(
          reader,
          lookup.kind,
          lookup,
          lookup.id ?? null,
          lookup.code ?? null,
        );
      } else {
        masters = [
          ...(await selectMasters(reader, "sites", {}, null, null)),
          ...(await selectMasters(reader, "warehouses", {}, null, null)),
        ];
      }
    }
    if (masters && masterPreviewEnabled()) {
      const revisions = await db.query<{ id: string; revision: string }>(
        "SELECT id,revision::text FROM foliar_fertilizer.factory_scoped_masters WHERE factory_id=$1",
        [current],
      );
      const map = new Map(revisions.rows.map((r) => [r.id, r.revision]));
      masters = masters.map((m) => ({ ...m, revision: map.get(m.id) }));
    }
    await db.query("COMMIT");
    return {
      state: "ready",
      data: {
        displayName: user.display_name,
        ...(current ? { viewKey: workspaceView(uid, current) } : {}),
        factories,
        current,
        ...(canReadMasters ? { canReadMasters: true } : {}),
        ...(masterPreviewEnabled() && canReadMasters
          ? { canManageMasters: true }
          : {}),
        ...(serving &&
        masterPreviewEnabled() &&
        modules?.some((m) => m.key === "pr")
          ? { canUseWarehouse: true }
          : {}),
        ...(masters ? { masters } : {}),
        ...(modules ? { modules } : {}),
      },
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
