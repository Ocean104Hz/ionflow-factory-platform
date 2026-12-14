import "server-only";
import { configuration, updateModules } from "./modules.ts";
import { Client } from "pg";
import { normalizeRegistryCode } from "./repository.ts";
import { timezones } from "./management-types.ts";

export class ManagementError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}
function bad(message = "ข้อมูลไม่ถูกต้อง"): never {
  throw new ManagementError(400, message);
}
function blocked(): never {
  throw new ManagementError(403, "ไม่มีสิทธิ์จัดการทะเบียน");
}
function missing(): never {
  throw new ManagementError(404, "ไม่พบรายการ");
}
function conflict(): never {
  throw new ManagementError(409, "ข้อมูลเปลี่ยนแล้ว กรุณาโหลดใหม่");
}
function uuid(v: unknown) {
  if (
    typeof v !== "string" ||
    !/^[a-f0-9]{8}(-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(v)
  )
    bad();
  return v.toLowerCase();
}
function bigint(v: unknown) {
  if (
    typeof v !== "string" ||
    !/^[1-9][0-9]{0,18}$/.test(v) ||
    BigInt(v) > BigInt("9223372036854775807")
  )
    bad();
  return v;
}
function fields(v: unknown, keys: string[]) {
  if (
    !v ||
    typeof v !== "object" ||
    Array.isArray(v) ||
    Object.keys(v).length !== keys.length ||
    keys.some((k) => !Object.hasOwn(v, k))
  )
    bad();
  return v as Record<string, unknown>;
}
function name(v: unknown) {
  if (
    typeof v !== "string" ||
    !v.trim() ||
    v.length > 160 ||
    /[\p{Cc}]/u.test(v)
  )
    bad();
  return v.trim();
}
function code(v: unknown) {
  if (typeof v !== "string" || v.length > 64) bad();
  try {
    return normalizeRegistryCode(v);
  } catch {
    bad("รหัสต้องใช้ตัวอักษรอังกฤษ ตัวเลข - หรือ _");
  }
}
export function managementEnabled() {
  return (
    (process.env.NODE_ENV === "development" ||
      process.env.NODE_ENV === "test") &&
    !process.env.K_SERVICE &&
    process.env.FACTORY_MANAGEMENT_PREVIEW === "enabled" &&
    process.env.FACTORY_PREVIEW === "enabled" &&
    /^preview-[0-9a-f]{32}$/.test(process.env.FACTORY_PREVIEW_CLUSTER ?? "") &&
    !!process.env.FACTORY_MANAGEMENT_PASSWORD
  );
}
async function requirePlatformAdmin(db: Client, uid: string) {
  const {
    rows: [admin],
  } = await db.query<{ id: string }>(
    `SELECT u.id::text FROM app_users u
 JOIN platform_admins p ON p.user_id=u.id WHERE u.firebase_uid=$1 AND u.is_active AND p.is_active`,
    [uid],
  );
  if (!admin) blocked();
  return admin.id;
}

const cols = "id,code,name,status,updated_at::text AS version";
const memberCols = `a.user_id::text AS id,u.display_name AS name,a.is_active AS active,a.updated_at::text AS version,
 ARRAY(SELECT role_id::text FROM user_factory_roles r WHERE r.user_id=a.user_id AND r.factory_id=a.factory_id ORDER BY role_id) AS roles`;
const roleScope =
  "is_active AND is_system AND code IN ('factory_admin','factory_user')";
const tick = "greatest(clock_timestamp(),updated_at+interval '1 microsecond')";
const memberQuery =
  "SELECT " +
  memberCols +
  " FROM user_factory_access a JOIN app_users u ON u.id=a.user_id WHERE a.factory_id=$1";
const settingsQuery =
  'SELECT timezone,primary_color AS "color",updated_at::text AS version FROM factory_settings WHERE factory_id=$1';

async function registry(
  db: Client,
  actor: string,
  method: string,
  path: string[],
  body: unknown,
) {
  const [group, key, section, member] = path;
  const company = group === "companies",
    write = method !== "GET",
    create = method === "POST";
  if (
    (!company && group !== "factories") ||
    path.length > 4 ||
    (company && path.length > 2) ||
    (section &&
      !["settings", "members", "audit", "modules"].includes(section)) ||
    (member && section !== "members")
  )
    missing();
  const table = company ? "companies" : "factories";
  const id = key ? uuid(key) : null;
  const child = member ? bigint(member) : null;
  if (!write && !id) {
    if (company)
      return (
        await db.query(
          `SELECT ${cols},(SELECT count(*)::int FROM factories f WHERE f.company_id=c.id) AS count FROM companies c ORDER BY code`,
        )
      ).rows;
    return (
      await db.query(
        `SELECT ${cols},company_id AS "companyId",(SELECT count(*)::int FROM user_factory_access a WHERE a.factory_id=f.id) AS count FROM factories f ORDER BY code`,
      )
    ).rows;
  }
  if (
    write &&
    (!["POST", "PATCH"].includes(method) ||
      (!section && create === !!id) ||
      section === "audit" ||
      (["settings", "modules"].includes(section) && create) ||
      (section === "members" && create === !!child))
  )
    bad();
  const columns = cols + (company ? "" : ',company_id AS "companyId"');
  const row = id
    ? (
        await db.query(
          "SELECT " +
            columns +
            " FROM " +
            table +
            " WHERE id=$1" +
            (write ? " FOR UPDATE" : ""),
          [id],
        )
      ).rows[0]
    : null;
  if (id && !row) missing();
  if (section === "modules" && id) {
    if (!write) return configuration(db, id);
    const b = fields(body, ["version", "enabled"]);
    const result = await updateModules(db, id, b.version, b.enabled);
    if (result.status !== 200)
      throw new ManagementError(result.status, result.message);
    if (result.before)
      await db.query(
        `INSERT INTO factory_management_audit_logs
      (actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data)
      VALUES ($1,'update','factory',$2,$3,$4,$5,$6)`,
        [actor, id, row.companyId, id, result.before, result.after],
      );
    return result.data;
  }
  const history = async () =>
    (
      await db.query(
        `SELECT actor_user_id::text AS actor,action,target_type AS type,target_id AS target,before_data AS before,after_data AS after,created_at AS time
 FROM management_history WHERE ${company ? "company_id" : "factory_id"}=$1 ORDER BY created_at DESC,id DESC`,
        [id],
      )
    ).rows;
  if (!write) {
    if (!section) return { ...row, history: await history() };
    if (section === "audit") return history();
    if (section === "settings")
      return (await db.query(settingsQuery, [id])).rows[0] ?? null;
    if (child)
      return (
        (await db.query(memberQuery + " AND a.user_id=$2", [id, child]))
          .rows[0] ?? missing()
      );
    return {
      members: (await db.query(memberQuery + " ORDER BY u.display_name", [id]))
        .rows,
      users: (
        await db.query(
          "SELECT id::text,display_name AS name FROM app_users WHERE is_active ORDER BY display_name",
        )
      ).rows,
      roles: (
        await db.query(
          "SELECT id::text,code,name FROM app_roles WHERE " +
            roleScope +
            " ORDER BY code",
        )
      ).rows,
    };
  }

  let before = row,
    after;
  let target = company ? "company" : "factory",
    targetId = id;
  if (!section && create) {
    const b = fields(
      body,
      company ? ["code", "name"] : ["code", "name", "companyId"],
    );
    const values = [code(b.code), name(b.name)];
    if (!company) {
      const parent = uuid(b.companyId);
      if (
        !(await db.query("SELECT id FROM companies WHERE id=$1", [parent]))
          .rowCount
      )
        missing();
      values.push(parent);
    }
    const insert = company
      ? "INSERT INTO companies(code,name) VALUES ($1,$2)"
      : "INSERT INTO factories(code,name,company_id) VALUES ($1,$2,$3)";
    after = (await db.query(insert + " RETURNING " + columns, values)).rows[0];
    targetId = after.id;
  } else if (!section) {
    const b = fields(body, ["version", "name", "status"]);
    if (b.version !== row.version) conflict();
    if (b.status !== row.status) {
      if (b.status !== (row.status === "ACTIVE" ? "INACTIVE" : "ACTIVE"))
        bad("ไม่สามารถเปลี่ยนสถานะนี้ได้");
      if (
        !company &&
        b.status === "ACTIVE" &&
        !(
          await db.query(
            "SELECT id FROM companies WHERE id=$1 AND status='ACTIVE' FOR SHARE",
            [row.companyId],
          )
        ).rowCount
      )
        bad("กรุณาเปิดใช้งานบริษัทก่อน");
    }
    after = (
      await db.query(
        "UPDATE " +
          table +
          " SET name=$1,status=$2,updated_at=" +
          tick +
          " WHERE id=$3 RETURNING " +
          columns,
        [name(b.name), b.status, id],
      )
    ).rows[0];
  } else if (section === "settings") {
    target = "settings";
    const b = fields(body, ["timezone", "color", "version"]);
    if (
      typeof b.timezone !== "string" ||
      !timezones.includes(b.timezone) ||
      typeof b.color !== "string" ||
      !/^#[a-f0-9]{6}$/i.test(b.color)
    )
      bad();
    before = (await db.query(settingsQuery, [id])).rows[0] ?? null;
    if ((before?.version ?? null) !== b.version) conflict();
    await db.query(
      before
        ? "UPDATE factory_settings SET timezone=$2,primary_color=$3,updated_at=" +
            tick +
            " WHERE factory_id=$1"
        : "INSERT INTO factory_settings(factory_id,timezone,primary_color) VALUES ($1,$2,$3)",
      [id, b.timezone, b.color],
    );
    after = (await db.query(settingsQuery, [id])).rows[0];
  } else {
    target = "member";
    const b = fields(
      body,
      create ? ["userId", "roles"] : ["active", "version", "roles"],
    );
    const user = child ?? bigint(b.userId);
    targetId = user;
    if (!Array.isArray(b.roles) || !b.roles.length || b.roles.length > 2) bad();
    const roles = b.roles.map(bigint);
    if (
      (
        await db.query(
          "SELECT id FROM app_roles WHERE " +
            roleScope +
            " AND id=ANY($1::bigint[])",
          [roles],
        )
      ).rowCount !== roles.length
    )
      bad();
    if (
      !(
        await db.query("SELECT id FROM app_users WHERE id=$1 AND is_active", [
          user,
        ])
      ).rowCount
    )
      bad();
    const snapshot = async () => {
      const item = (
        await db.query(memberQuery + " AND a.user_id=$2", [id, user])
      ).rows[0];
      return item
        ? {
            id: item.id,
            active: item.active,
            roles: item.roles,
            version: item.version,
          }
        : null;
    };
    before = await snapshot();
    if (create) {
      if (before) conflict();
      await db.query(
        "INSERT INTO user_factory_access(factory_id,user_id) VALUES ($1,$2)",
        [id, user],
      );
    } else {
      if (!before) missing();
      if (before.version !== b.version) conflict();
      if (typeof b.active !== "boolean") bad();
      await db.query(
        "UPDATE user_factory_access SET is_active=$3,updated_at=" +
          tick +
          " WHERE factory_id=$1 AND user_id=$2",
        [id, user, b.active],
      );
      await db.query("SELECT remove_preview_roles($1,$2,$3,$4::bigint[])", [
        actor,
        id,
        user,
        roles,
      ]);
    }
    await db.query(
      "INSERT INTO user_factory_roles(factory_id,user_id,role_id) SELECT $1,$2,unnest($3::bigint[]) ON CONFLICT DO NOTHING",
      [id, user, roles],
    );
    after = await snapshot();
  }
  if (!after) throw new Error("Missing mutation result");
  await db.query(
    `INSERT INTO factory_management_audit_logs
 (actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data)
 VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      actor,
      before ? "update" : "create",
      target,
      targetId,
      company ? targetId : (row ?? after).companyId,
      company ? null : (id ?? targetId),
      before,
      after,
    ],
  );
  return after;
}

// One pinned client, including both target checks and the actor lookup. No exported actor capability.
export async function manage(
  verifiedUid: () => Promise<string | null>,
  method: string,
  path: string[],
  body?: unknown,
) {
  if (!managementEnabled()) missing();
  const uid = await verifiedUid();
  if (!uid) throw new ManagementError(401, "กรุณาเข้าสู่ระบบ");
  const db = new Client({
    host: "127.0.0.1",
    port: 59637,
    database: "factory_preview",
    user: "preview_manager",
    password: process.env.FACTORY_MANAGEMENT_PASSWORD,
    ssl: false,
    connectionTimeoutMillis: 3000,
    options:
      "-c search_path=pg_catalog,foliar_fertilizer -c statement_timeout=5000 -c default_transaction_read_only=on -c TimeZone=UTC",
  });
  const verify = async () => {
    const checked = await db.query(
      `SELECT 1 FROM pg_roles WHERE rolname=current_user
   AND current_user='preview_manager' AND session_user=current_user AND NOT (rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls)
   AND NOT pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER')
   AND NOT has_schema_privilege('foliar_fertilizer','CREATE')
   AND NOT has_database_privilege(current_database(),'CREATE,TEMP')
   AND current_database()='factory_preview' AND current_setting('cluster_name')=$1
   AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=59637`,
      [process.env.FACTORY_PREVIEW_CLUSTER],
    );
    if (checked.rowCount !== 1) blocked();
  };
  try {
    await db.connect();
    await verify();
    await db.query(
      method === "GET"
        ? "BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY"
        : "BEGIN ISOLATION LEVEL SERIALIZABLE READ WRITE",
    );
    await verify();
    const actor = await requirePlatformAdmin(db, uid);
    const data = path.length
      ? await registry(db, actor, method, path, body)
      : null;
    await db.query("COMMIT");
    return data;
  } catch (error) {
    await db.query("ROLLBACK").catch(() => undefined);
    if (error instanceof ManagementError) throw error;
    const sql = error instanceof Error && "code" in error ? error.code : null;
    if (sql === "23505") throw new ManagementError(409, "รหัสหรือสมาชิกซ้ำ");
    if (sql === "40001" || sql === "40P01") conflict();
    throw new ManagementError(503, "ระบบทะเบียนไม่พร้อมใช้งาน");
  } finally {
    await db.end().catch(() => undefined);
  }
}
