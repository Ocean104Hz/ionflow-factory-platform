import { resolveWarehouse } from "./master-reference.ts";
import { installTransactionContext } from "../database/transaction-context.ts";
import "server-only";
import { randomUUID } from "node:crypto";
import { Client } from "pg";
import {
  blankMaster,
  saveMaster,
  type MasterRow,
} from "../../features/master-data/master-domain.ts";
import { createMembershipGuards, type FactoryContext } from "./membership.ts";
import { ManagementError } from "./management.ts";
import { FactoryAuthError } from "../auth/auth-service.ts";

export const masterPreviewEnabled = () =>
  (process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test") &&
  !process.env.K_SERVICE &&
  process.env.FACTORY_PREVIEW === "enabled" &&
  process.env.MASTER_ACTIONS_PREVIEW === "enabled" &&
  /^preview-[a-f0-9]{32}$/.test(process.env.FACTORY_PREVIEW_CLUSTER ?? "") &&
  !!process.env.MASTER_WRITER_PASSWORD &&
  !!process.env.MASTER_REFERENCE_PASSWORD;
type Action =
  | "create"
  | "edit"
  | "history"
  | "pr.options"
  | "pr.validate"
  | "pr.snapshot"
  | "sandbox-pr"
  | "sandbox-po";
const bad = (message = "ข้อมูลไม่ถูกต้อง"): never => {
  throw new ManagementError(400, message);
};
function denied(): never {
  throw new ManagementError(403, "ไม่มีสิทธิ์ในโรงงานนี้");
}
function missing(): never {
  throw new ManagementError(404, "ไม่พบรายการ");
}
function conflict(): never {
  throw new ManagementError(409, "ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่ก่อนบันทึก");
}
const validId = (id: unknown): id is string =>
  typeof id === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(id);
function fields(body: unknown, keys: string[]) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).length !== keys.length ||
    !keys.every((k) => Object.hasOwn(body, k))
  )
    return bad();
  return body as Record<string, unknown>;
}
function auditData(r: MasterRow, revision: string) {
  return {
    code: r.code,
    name: r.name,
    active: r.active,
    parentId: r.parentId,
    revision,
  };
}

async function change(
  db: Client,
  scope: FactoryContext,
  id: string | undefined,
  body: unknown,
) {
  const create = id === undefined;
  const b = fields(body, [
    ...(create ? ["kind", "code"] : ["revision"]),
    "name",
    "active",
    "parentId",
  ]);
  if (
    typeof b.name !== "string" ||
    typeof b.active !== "boolean" ||
    typeof b.parentId !== "string" ||
    (b.parentId !== "" && !validId(b.parentId))
  )
    return bad();
  if (
    create &&
    (typeof b.code !== "string" ||
      !/^[a-zA-Z0-9_-]{1,30}$/.test(b.code.trim()) ||
      (b.kind !== "sites" && b.kind !== "warehouses"))
  )
    return bad();
  if (
    !create &&
    (!validId(id) ||
      typeof b.revision !== "string" ||
      !/^[1-9]\d{0,18}$/.test(b.revision) ||
      BigInt(b.revision) > BigInt("9223372036854775807"))
  )
    return bad();
  const f = scope.factoryId;
  const { rows } = await db.query<{ payload: MasterRow; revision: string }>(
    "SELECT payload,revision::text FROM factory_scoped_masters WHERE factory_id=$1 AND kind IN ('sites','warehouses')",
    [f],
  );
  const old = rows.find((r) => r.payload.id === id);
  if (!create && !old) missing();
  if (old && old.revision !== b.revision) conflict();
  const prior = old?.payload;
  const row =
    prior ??
    blankMaster(b.kind === "sites" ? "sites" : "warehouses", randomUUID());
  const code = prior?.code ?? String(b.code).trim().toUpperCase();
  if (
    rows.some(
      (r) =>
        r.payload.id !== row.id &&
        r.payload.kind === row.kind &&
        r.payload.code.toUpperCase() === code,
    )
  )
    throw new ManagementError(409, "รหัสซ้ำในโรงงานนี้");
  let saved: MasterRow;
  try {
    const next = saveMaster(
      { rows: rows.map((r) => r.payload), personnel: [], used: [] },
      {
        ...row,
        code,
        name: b.name.trim(),
        active: b.active,
        parentId: b.parentId,
      },
    );
    saved = next.rows.find((r) => r.id === row.id)!;
    // Imported codes can retain mixed case even though new codes normalize.
    if (prior) saved.code = prior.code;
  } catch (e) {
    return bad(e instanceof Error ? e.message : undefined);
  }
  if (
    prior &&
    prior.name === saved.name &&
    prior.parentId === saved.parentId &&
    prior.active === saved.active
  )
    return { id: prior.id, revision: old!.revision };
  const result = create
    ? await db.query<{ revision: string }>(
        `INSERT INTO factory_scoped_masters(factory_id,id,kind,code,payload,source_ref,version,updated_at)
 VALUES ($1,$2,$3,$4,$5,$6,1,clock_timestamp()) RETURNING revision::text`,
        [
          f,
          saved.id,
          saved.kind,
          saved.code,
          saved,
          "preview:" + f + ":" + saved.id,
        ],
      )
    : await db.query<{ revision: string }>(
        `UPDATE factory_scoped_masters SET payload=$3,revision=revision+1
 WHERE factory_id=$1 AND id=$2 AND revision=$4::bigint RETURNING revision::text`,
        [f, id, saved, b.revision],
      );
  if (result.rowCount !== 1) conflict();
  const revision = result.rows[0].revision;
  const action = !prior
    ? "create"
    : prior.active === saved.active
      ? "update"
      : saved.active
        ? "activate"
        : "deactivate";
  await db.query(
    `INSERT INTO factory_master_audit(actor_user_id,factory_id,master_id,kind,action,before_data,after_data)
 VALUES($1,$2,$3,$4,$5,$6,$7)`,
    [
      scope.userId,
      f,
      saved.id,
      saved.kind,
      action,
      prior ? auditData(prior, old!.revision) : null,
      auditData(saved, revision),
    ],
  );
  return { id: saved.id, revision };
}

async function references(
  db: Client,
  scope: FactoryContext,
  action: Action,
  body: unknown,
) {
  const f = scope.factoryId;
  if (action === "pr.options") {
    const { search } = fields(body, ["search"]);
    if (typeof search !== "string" || search.length > 100) return bad();
    return (
      await db.query(
        `SELECT id,code,name FROM factory_scoped_masters
 WHERE factory_id=$1 AND kind='warehouses' AND active AND strpos(lower(code||' '||name),lower($2::text))>0 ORDER BY code,id`,
        [f, search.trim()],
      )
    ).rows;
  }
  const { factoryId, id } = fields(body, ["factoryId", "id"]);
  if (factoryId !== f || !validId(id)) return bad();
  const r = await resolveWarehouse(
    db,
    scope,
    id,
    action === "sandbox-po" || action === "sandbox-pr" ? action : "selection",
  );
  if (action !== "pr.validate") return r;
  return {
    factoryId: f,
    kind: "warehouses",
    id: r.id,
    code: r.code,
    name: r.name,
    value: r.code,
  };
}

// Isolated counterpart of the pinned transaction contract. The production pool and
// business policy are deliberately unreachable from this server-only entry point.
export async function masterAction(
  verifiedUid: () => Promise<string | null>,
  factory: string,
  action: Action,
  body?: unknown,
  id?: string,
) {
  if (
    !masterPreviewEnabled() ||
    ![
      "create",
      "edit",
      "history",
      "pr.options",
      "pr.validate",
      "pr.snapshot",
      "sandbox-pr",
      "sandbox-po",
    ].includes(action)
  )
    missing();
  const uid = await verifiedUid();
  if (!uid) throw new ManagementError(401, "กรุณาเข้าสู่ระบบ");
  if (
    typeof factory !== "string" ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(factory) ||
    (action === "edit") !== (id !== undefined)
  )
    return bad();
  const sandbox = action === "sandbox-pr" || action === "sandbox-po";
  if (
    sandbox &&
    (process.env.NODE_ENV !== "test" || process.env.TEST_CUTOVER !== "1")
  )
    missing();
  const moduleKey = action === "sandbox-po" ? "purchase_orders" : "pr";
  const use =
    sandbox ||
    action === "pr.options" ||
    action === "pr.validate" ||
    action === "pr.snapshot";
  const write = action === "create" || action === "edit";
  const role = use ? "preview_reference" : "preview_master";
  const op = use ? "site_warehouse_master.use" : "site_warehouse_master.manage";
  const db = new Client({
    host: "127.0.0.1",
    port: 59637,
    database: "factory_preview",
    user: role,
    password: use
      ? process.env.MASTER_REFERENCE_PASSWORD
      : process.env.MASTER_WRITER_PASSWORD,
    ssl: false,
    connectionTimeoutMillis: 3000,
    options:
      "-c search_path=pg_catalog,foliar_fertilizer -c statement_timeout=5000 -c default_transaction_read_only=on",
  });
  const verify = async () => {
    const check = await db.query(
      `SELECT 1 FROM pg_roles r JOIN pg_class t ON t.oid='foliar_fertilizer.factory_scoped_masters'::regclass
 WHERE r.rolname=current_user AND current_user=session_user AND current_user=$1
 AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls) AND t.relowner<>r.oid AND t.relrowsecurity AND t.relforcerowsecurity
 AND NOT pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER')
 AND NOT has_schema_privilege('foliar_fertilizer','CREATE') AND NOT has_database_privilege(current_database(),'CREATE,TEMP')
 AND NOT has_table_privilege(t.oid,'DELETE,TRUNCATE')
 AND EXISTS (SELECT FROM pg_class log WHERE log.oid='foliar_fertilizer.factory_master_audit'::regclass
 AND log.relowner<>r.oid AND log.relrowsecurity AND log.relforcerowsecurity
 AND NOT has_any_column_privilege(log.oid,'UPDATE') AND NOT has_table_privilege(log.oid,'DELETE,TRUNCATE'))
 AND NOT has_column_privilege(t.oid,'factory_id','UPDATE')
 AND (current_user='preview_master' OR NOT has_any_column_privilege(t.oid,'INSERT,UPDATE'))
 AND current_database()='factory_preview' AND current_setting('cluster_name')=$2
 AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=59637`,
      [role, process.env.FACTORY_PREVIEW_CLUSTER],
    );
    if (check.rowCount !== 1) denied();
  };
  try {
    await db.connect();
    await verify();
    await db.query(
      write
        ? "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE"
        : "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY",
    );
    await verify();
    // Take the same per-factory lock before reading the parent, revision or aliases.
    if (write)
      await db.query(
        "SELECT pg_advisory_xact_lock(hashtext('scoped-master'),hashtext($1))",
        [factory.toLowerCase()],
      );
    const {
      rows: [user],
    } = await db.query<{ id: string }>(
      `SELECT u.id::text FROM app_users u WHERE u.firebase_uid=$1 AND u.is_active AND EXISTS
 (SELECT FROM app_user_roles ur JOIN app_roles r ON r.id=ur.role_id AND r.is_active WHERE ur.user_id=u.id)`,
      [uid],
    );
    if (!user) denied();
    const guard = createMembershipGuards(
      async () => ({ id: user.id, firebaseUid: uid }),
      db,
    );
    const scope = use
      ? await guard.requireScopedFactoryModule(factory, moduleKey)
      : await guard.requireScopedFactoryRole(factory, "factory_admin");
    const allowed = await db.query(
      use
        ? `SELECT 1 FROM factory_modules WHERE factory_id=$1 AND module_key=$2 AND is_enabled`
        : `SELECT 1 FROM user_factory_roles fr JOIN app_roles r ON r.id=fr.role_id
 WHERE fr.factory_id=$1 AND fr.user_id=$2 AND r.is_system AND r.is_active AND r.code='factory_admin'`,
      use ? [scope.factoryId, moduleKey] : [scope.factoryId, scope.userId],
    );
    if (allowed.rowCount !== 1) denied();
    if (
      process.env.TEST_CUTOVER === "1" &&
      (
        await db.query(
          "SELECT FROM foliar_fertilizer.rehearsal_state WHERE singleton AND phase='scoped'",
        )
      ).rowCount !== 1
    )
      throw new ManagementError(503, "ยังไม่เปิดทะเบียน");
    await installTransactionContext(db, scope);
    await db.query(
      "SELECT set_config('ionflow.operation',$1,true),set_config('ionflow.consumer',$2,true)",
      [op, use ? moduleKey : ""],
    );
    const result = use
      ? await references(db, scope, action, body)
      : write
        ? await change(db, scope, id, body)
        : (
            await db.query(
              `SELECT actor_user_id::text AS actor,master_id AS id,kind,action,before_data AS before,after_data AS after,created_at AS time
 FROM factory_master_audit WHERE factory_id=$1 ORDER BY created_at DESC LIMIT 50`,
              [scope.factoryId],
            )
          ).rows;
    await db.query("COMMIT");
    return result;
  } catch (e) {
    await db.query("ROLLBACK").catch(() => undefined);
    if (e instanceof ManagementError || e instanceof FactoryAuthError) throw e;
    if (
      e instanceof Error &&
      "code" in e &&
      ["23505", "40001", "40P01"].includes(String(e.code))
    )
      conflict();
    throw new ManagementError(503, "บันทึกหรือโหลดทะเบียนไม่สำเร็จ");
  } finally {
    await db.end().catch(() => undefined);
  }
}
