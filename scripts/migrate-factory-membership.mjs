import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
const owner = "foliar_fertilizer_owner";
const runtime = "foliar_fertilizer_app";
const env = process.env;
const args = process.argv.slice(2);
const apply = args.length === 3 && args[0] === "--apply" &&
  args[1] === "--confirm-instance=" + instance && args[2] === "--backup-verified";
if (!apply && !(args.length === 1 && args[0] === "--check")) {
  throw new Error("Use --check or --apply --confirm-instance=<verified instance> --backup-verified");
}
if (env.NODE_ENV === "production" || env.FACTORY_DB_ENABLED !== "true" ||
    env.FACTORY_DB_INSTANCE_CONNECTION_NAME !== instance || env.FACTORY_DB_HOST !== "127.0.0.1" ||
    env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" ||
    env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" || env.FACTORY_DB_USER !== runtime ||
    !env.FACTORY_DB_OWNER_PASSWORD || !env.FACTORY_DB_PASSWORD) {
  throw new Error("Unexpected proxy configuration");
}
const file = "0031_factory_membership.up.sql";
const sql = await readFile(new URL("../migrations/" + file, import.meta.url), "utf8");
const config = {
  host: "127.0.0.1", port: 5433, database: "production", ssl: false,
  application_name: "factory-membership-0031", connectionTimeoutMillis: 5000,
  options: "-c search_path=pg_catalog -c statement_timeout=30000",
};
const ddl = new pg.Client({ ...config, user: owner, password: env.FACTORY_DB_OWNER_PASSWORD });
const app = new pg.Client({ ...config, user: runtime, password: env.FACTORY_DB_PASSWORD,
  options: config.options + " -c default_transaction_read_only=on" });

async function checkIdentity(client, expected) {
  const { rows: [target] } = await client.query(`
    SELECT current_database() db, current_user AS actor, session_user AS login,
      pg_get_userbyid(n.nspowner) AS owner, has_schema_privilege(n.oid,'CREATE') AS ddl,
      has_schema_privilege(n.oid,'USAGE') AS usage,
      rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls AS privileged
    FROM pg_namespace n JOIN pg_roles ON rolname=current_user WHERE n.nspname='foliar_fertilizer'`);
  if (target?.db !== "production" || target.actor !== expected || target.login !== expected ||
      target.owner !== owner || target.ddl !== (expected === owner) || !target.usage || target.privileged) {
    throw new Error("Unexpected database identity or grants");
  }
  console.log(target);
}

async function inspect() {
  const { rows: [state] } = await ddl.query(`
    WITH legacy AS (
      SELECT oid,relname,relacl,relowner FROM pg_class
      WHERE relnamespace='foliar_fertilizer'::regnamespace AND relkind IN ('r','p')
        AND relname NOT IN ('user_factory_access','user_factory_roles')
    )
    SELECT count(*)::int AS tables, md5(string_agg(relname,',' ORDER BY relname COLLATE "C")) names,
      md5(string_agg(row(oid,relowner,relacl)::text,',' ORDER BY oid)) ownership,
      (SELECT count(*)::int FROM pg_attribute JOIN legacy ON legacy.oid=attrelid
       WHERE attnum>0 AND NOT attisdropped) AS columns,
      to_regclass('foliar_fertilizer.user_factory_access') IS NOT NULL AS membership,
      to_regclass('foliar_fertilizer.user_factory_roles') IS NOT NULL AS assignments
    FROM legacy`);
  console.log(state);
  if (state.membership !== state.assignments) throw new Error("Partial membership schema");
  if (apply && (state.tables !== 61 || state.columns !== 503 ||
      state.names !== "4e9f15f1ca069326144f899325a35b61")) throw new Error("Unexpected Phase 1 baseline");
  return state;
}

async function verifyRelations(names, expectedIndexes) {
  const { rows } = await app.query(`
    SELECT c.relname,pg_get_userbyid(c.relowner) AS owner,
      has_table_privilege(current_user,c.oid,'SELECT') AS readable,
      has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS writable,
      (SELECT count(*)::int FROM pg_index WHERE indrelid=c.oid AND indisvalid) AS indexes,
      (SELECT count(*)::int FROM pg_constraint WHERE conrelid=c.oid AND contype='f' AND convalidated) AS fks
    FROM pg_class c WHERE relnamespace='foliar_fertilizer'::regnamespace
      AND relname=ANY($1::text[]) AND relkind='r'`, [names]);
  console.log(rows);
  if (rows.length !== names.length || rows.some(r => r.owner !== owner || !r.readable || r.writable ||
      r.indexes !== expectedIndexes[names.indexOf(r.relname)] ||
      r.fks !== (r.relname === "companies" ? 0 : r.relname === "factories" ? 1 : 2))) {
    throw new Error("Unexpected constraints, indexes or grants");
  }
}

try {
  await ddl.connect();
  await app.connect();
  console.log(file, createHash("sha256").update(sql).digest("hex"));
  await checkIdentity(ddl, owner);
  await checkIdentity(app, runtime);
  await verifyRelations(["companies", "factories"], [2, 3]);
  await app.query(`SELECT u.id,r.id,m.module_key,f.id,c.id FROM foliar_fertilizer.app_users u
    CROSS JOIN foliar_fertilizer.app_roles r JOIN foliar_fertilizer.app_role_modules rm ON rm.role_id=r.id
    JOIN foliar_fertilizer.app_modules m ON m.module_key=rm.module_key
    CROSS JOIN foliar_fertilizer.factories f JOIN foliar_fertilizer.companies c ON c.id=f.company_id
    WHERE u.is_active AND r.is_active AND m.is_active AND f.status='ACTIVE' AND c.status='ACTIVE' LIMIT 0`);
  const before = await inspect();
  if (apply) {
    if (before.membership) throw new Error("Already applied. Use --check");
    try { await ddl.query(sql); }
    catch (error) { await ddl.query("ROLLBACK"); throw error; }
    console.log("0031 committed");
    const after = await inspect();
    if (!after.membership || before.ownership !== after.ownership) throw new Error("Post-commit drift");
  }
  if (apply || before.membership) {
    await verifyRelations(["user_factory_access", "user_factory_roles"], [2, 2]);
    await app.query(`SELECT a.user_id,a.factory_id,a.is_active,fr.role_id
      FROM foliar_fertilizer.user_factory_access a
      JOIN foliar_fertilizer.user_factory_roles fr USING (user_id,factory_id) LIMIT 0`);
    console.log("0031 membership verified");
  } else console.log("0031 membership absent");
} finally {
  await Promise.all([ddl.end(), app.end()]);
}
