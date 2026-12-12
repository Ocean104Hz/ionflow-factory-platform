import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
const owner = "foliar_fertilizer_owner";
const app = "foliar_fertilizer_app";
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
    env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" || env.FACTORY_DB_USER !== app ||
    !env.FACTORY_DB_OWNER_PASSWORD || !env.FACTORY_DB_PASSWORD) {
  throw new Error("Expected the verified local Cloud SQL proxy environment");
}
const filename = "0030_company_factory_foundation.up.sql";
const sql = await readFile(new URL("../migrations/" + filename, import.meta.url), "utf8");
const config = {
  host: "127.0.0.1", port: 5433, database: "production", ssl: false,
  application_name: "factory-registry-0030", connectionTimeoutMillis: 5000,
  options: "-c search_path=pg_catalog -c statement_timeout=30000",
};
const ddl = new pg.Client({ ...config, user: owner, password: env.FACTORY_DB_OWNER_PASSWORD });
const runtime = new pg.Client({ ...config, user: app, password: env.FACTORY_DB_PASSWORD,
  options: config.options + " -c default_transaction_read_only=on" });

async function inspect() {
  const { rows: [target] } = await ddl.query(`
    SELECT current_database() db, current_user AS actor, session_user AS login,
      pg_get_userbyid(nspowner) AS owner, has_schema_privilege(current_user, oid, 'CREATE') AS ddl,
      to_regclass('foliar_fertilizer.companies') IS NOT NULL AS companies,
      to_regclass('foliar_fertilizer.factories') IS NOT NULL AS factories
    FROM pg_namespace WHERE nspname='foliar_fertilizer'`);
  if (target?.db !== "production" || target.actor !== owner || target.login !== owner ||
      target.owner !== owner || !target.ddl || target.companies !== target.factories) {
    throw new Error("Wrong target or partial registry");
  }
  const { rows: [role] } = await runtime.query(`
    SELECT current_user AS actor, current_database() db,
      has_schema_privilege(current_user, 'foliar_fertilizer','USAGE') AS usage,
      has_schema_privilege(current_user, 'foliar_fertilizer','CREATE') OR
      pg_has_role(current_user,'foliar_fertilizer_owner','MEMBER') OR
      rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls AS privileged
    FROM pg_roles WHERE rolname=current_user`);
  if (role?.actor !== app || role.db !== target.db || !role.usage || role.privileged) {
    throw new Error("Unexpected runtime privileges");
  }
  const { rows: [legacy] } = await ddl.query(`
    WITH old AS (
      SELECT oid, relname, relacl, relowner FROM pg_class
      WHERE relnamespace='foliar_fertilizer'::regnamespace AND relkind IN ('r','p')
        AND relname NOT IN ('companies','factories')
    )
    SELECT count(*)::int AS tables, md5(string_agg(relname,',' ORDER BY relname COLLATE "C")) names,
      (SELECT count(*)::int FROM pg_attribute JOIN old ON old.oid=attrelid
       WHERE attnum>0 AND NOT attisdropped) AS columns,
      md5(string_agg(row(oid,relowner,relacl)::text,',' ORDER BY oid)) AS ownership
    FROM old`);
  console.log({ target, role, legacy });
  if (apply && (legacy.tables !== 59 || legacy.columns !== 490 ||
      legacy.names !== "cefe25c2ac48a73d831130b6121194e1")) throw new Error("Unexpected Phase 0 baseline");
  return { present: target.companies, legacy };
}

async function verify() {
  const { rows } = await runtime.query(`
    SELECT c.relname,pg_get_userbyid(c.relowner) AS owner,
      has_table_privilege(current_user,c.oid,'SELECT') AS readable,
      has_table_privilege(current_user,c.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN') AS writable,
      (SELECT count(*)::int FROM pg_index WHERE indrelid=c.oid AND indisvalid) AS indexes
    FROM pg_class c WHERE relnamespace='foliar_fertilizer'::regnamespace
      AND relname IN ('companies','factories') AND relkind='r'`);
  if (rows.length !== 2 || rows.some(r => r.owner !== owner || !r.readable || r.writable ||
      r.indexes !== (r.relname === "companies" ? 2 : 3))) throw new Error("Registry access or index mismatch");
  await runtime.query("SELECT id,code,name,status,created_at,updated_at FROM foliar_fertilizer.companies LIMIT 0");
  await runtime.query("SELECT id,company_id,code,name,status,created_at,updated_at FROM foliar_fertilizer.factories LIMIT 0");
  console.log("Registry read and privilege check", rows);
}

try {
  await ddl.connect();
  await runtime.connect();
  console.log(filename, createHash("sha256").update(sql).digest("hex"));
  const before = await inspect();
  if (apply) {
    if (before.present) throw new Error("Registry already exists. Use --check");
    try {
      await ddl.query(sql);
    } catch (error) {
      await ddl.query("ROLLBACK");
      throw error;
    }
    console.log("0030 committed");
    const after = await inspect();
    if (!after.present || JSON.stringify(after.legacy) !== JSON.stringify(before.legacy)) {
      throw new Error("Unexpected change after commit. Stop and investigate");
    }
  }
  if (apply || before.present) await verify();
  else console.log("0030 registry absent");
} finally {
  await Promise.all([ddl.end(), runtime.end()]);
}
