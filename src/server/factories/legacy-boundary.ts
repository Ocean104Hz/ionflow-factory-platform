import "server-only";
import { Client } from "pg";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { masterPreviewEnabled } from "./master-actions.ts";

type Resource = "masters" | "branding" | "access";
const deny = (): never => {
  throw new FactoryAuthError("ACCESS_DENIED", 403);
};

// This boundary can authorize fixture reads only. Never connect it to a production pool.
export async function legacyRead(
  verifiedUid: () => Promise<string | null>,
  resource: Resource,
  mutation: boolean,
  body?: Record<string, unknown>,
) {
  if (
    !masterPreviewEnabled() ||
    process.env.TEST_CUTOVER !== "1" ||
    !process.env.LEGACY_REHEARSAL_PASSWORD
  )
    return deny();
  const uid = await verifiedUid();
  if (!uid) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  const db = new Client({
    host: "127.0.0.1",
    port: 59637,
    database: "factory_preview",
    user: "preview_legacy",
    password: process.env.LEGACY_REHEARSAL_PASSWORD,
    ssl: false,
    connectionTimeoutMillis: 3000,
    options:
      "-c search_path=pg_catalog,foliar_fertilizer -c default_transaction_read_only=on -c statement_timeout=5000",
  });
  try {
    await db.connect();
    await db.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    const target = await db.query(
      `SELECT 1 FROM pg_roles WHERE current_user=session_user AND rolname=current_user AND current_user='preview_legacy'
AND current_database()='factory_preview' AND current_setting('cluster_name')=$1 AND inet_server_port()=59637 AND inet_server_addr()='127.0.0.1'::inet
AND NOT (rolsuper OR rolbypassrls OR rolcreaterole OR rolcreatedb) AND NOT pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER')
AND NOT has_any_column_privilege('settings_masters','INSERT,UPDATE')`,
      [process.env.FACTORY_PREVIEW_CLUSTER],
    );
    if (!target.rowCount) return deny();
    const access = await db.query(
      `SELECT 1 FROM app_users u JOIN rehearsal_entitlements e ON e.user_id=u.id
WHERE u.firebase_uid=$1 AND u.is_active AND e.approved AND e.operation=$2`,
      [uid, resource + (mutation ? ".write" : ".read")],
    );
    if (!access.rowCount) return deny();
    if (resource === "access" && mutation) {
      const impact = await administrationImpact(db, body ?? {});
      if (impact !== "unprotected") return deny();
    }
    // No identity, role, branding or unscoped master writes are approved in this adapter.
    if (mutation || resource === "access") return deny();
    if (resource === "branding")
      return (
        await db.query(
          "SELECT payload,version::text FROM factory_branding WHERE id",
        )
      ).rows;
    return (
      await db.query(`SELECT id,kind,code,payload,version::text FROM settings_masters
WHERE kind NOT IN ('sites','warehouses') OR (SELECT phase='legacy' FROM rehearsal_state WHERE singleton) ORDER BY id`)
    ).rows;
  } finally {
    await db.end();
  }
}

export async function administrationImpact(
  db: Client,
  body: Record<string, unknown>,
) {
  const { action, id, email, firebaseUid, roleIds } = body;
  if (action === "saveRole") {
    const hit = await db.query(
      `SELECT FROM app_roles r WHERE (r.id::text=$1 OR lower(r.code)=lower(trim($2))) AND
(r.is_system OR EXISTS(SELECT FROM user_factory_roles f WHERE f.role_id=r.id)
OR EXISTS(SELECT FROM app_user_roles g JOIN protected_users p ON g.user_id=p.id WHERE g.role_id=r.id))`,
      [String(id ?? ""), String(body.code ?? "")],
    );
    return hit.rowCount ? "protected-role" : "unreviewed";
  }
  if (action !== "saveUser" && action !== "sendPasswordSetup")
    return "unreviewed";
  const targets = await db.query(
    `SELECT u.id,p.id IS NOT NULL protected FROM app_users u LEFT JOIN protected_users p ON p.id=u.id
 WHERE u.id::text=$1 OR lower(u.email)=lower(trim($2)) OR u.firebase_uid=$3`,
    [String(id ?? ""), String(email ?? ""), String(firebaseUid ?? "")],
  );
  if (targets.rows.some((r) => r.protected)) return "protected-user";
  if (targets.rowCount !== 1) return "unreviewed";
  if (action === "saveUser") {
    if (
      !Array.isArray(roleIds) ||
      roleIds.some((r) => typeof r !== "string" || !/^[1-9]\d*$/.test(r))
    )
      return "unreviewed";
    const roles = await db.query(
      "SELECT FROM app_roles r WHERE r.id::text=ANY($1::text[]) AND NOT r.is_system AND NOT EXISTS(SELECT FROM user_factory_roles f WHERE f.role_id=r.id)",
      [roleIds],
    );
    if (roles.rowCount !== roleIds.length) return "protected-role";
    return "unreviewed";
  }
  return "unprotected";
}
