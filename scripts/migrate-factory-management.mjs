import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import pg from "pg";

const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
const owner = "foliar_fertilizer_owner";
const runtime = "foliar_fertilizer_app";
const env = process.env;
const args = process.argv.slice(2);
const apply =
  args.length === 3 &&
  args[0] === "--apply" &&
  args[1] === "--confirm-instance=" + instance &&
  args[2] === "--backup-verified";
if (!apply && !(args.length === 1 && args[0] === "--check")) {
  throw new Error(
    "Use --check or --apply --confirm-instance=<verified instance> --backup-verified",
  );
}
if (
  env.NODE_ENV === "production" ||
  env.FACTORY_DB_ENABLED !== "true" ||
  env.FACTORY_DB_INSTANCE_CONNECTION_NAME !== instance ||
  env.FACTORY_DB_HOST !== "127.0.0.1" ||
  env.FACTORY_DB_PORT !== "5433" ||
  env.FACTORY_DB_NAME !== "production" ||
  env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" ||
  env.FACTORY_DB_USER !== runtime ||
  !env.FACTORY_DB_OWNER_PASSWORD ||
  !env.FACTORY_DB_PASSWORD
) {
  throw new Error("Unexpected proxy configuration");
}
const file = "0032_factory_management.up.sql";
const sql = await readFile(
  new URL("../migrations/" + file, import.meta.url),
  "utf8",
);
const config = {
  host: "127.0.0.1",
  port: 5433,
  database: "production",
  ssl: false,
  application_name: "factory-management-0032",
  connectionTimeoutMillis: 5000,
  options: "-c search_path=pg_catalog -c statement_timeout=30000",
};
const ddl = new pg.Client({
  ...config,
  user: owner,
  password: env.FACTORY_DB_OWNER_PASSWORD,
});
const app = new pg.Client({
  ...config,
  user: runtime,
  password: env.FACTORY_DB_PASSWORD,
  options: config.options + " -c default_transaction_read_only=on",
});

async function checkIdentity(client, expected) {
  const {
    rows: [target],
  } = await client.query(`
    SELECT current_database() db, current_user AS actor, session_user AS login,
      pg_get_userbyid(n.nspowner) AS owner, has_schema_privilege(n.oid,'CREATE') AS ddl,
      has_schema_privilege(n.oid,'USAGE') AS usage,
      rolsuper OR rolcreatedb OR rolcreaterole OR rolbypassrls AS privileged
    FROM pg_namespace n JOIN pg_roles ON rolname=current_user WHERE n.nspname='foliar_fertilizer'`);
  if (
    target?.db !== "production" ||
    target.actor !== expected ||
    target.login !== expected ||
    target.owner !== owner ||
    target.ddl !== (expected === owner) ||
    !target.usage ||
    target.privileged
  ) {
    throw new Error("Unexpected database identity or grants");
  }
  console.log(target);
}

const added = [
  "platform_admins",
  "factory_settings",
  "factory_management_audit_logs",
];
async function inspect() {
  const {
    rows: [state],
  } = await app.query(
    `SELECT count(*)::int AS legacy,
 md5(string_agg(row(oid,relowner,relacl)::text,',' ORDER BY oid)) AS acl
 FROM pg_class WHERE relnamespace='foliar_fertilizer'::regnamespace AND relkind IN ('r','p')
 AND NOT relname=ANY($1::text[])`,
    [added],
  );
  if (state.legacy !== 63 || state.acl !== "2b653d6ec4add35398c3afb054fddc04")
    throw Error("Baseline drift");
  const { rows } = await app.query(
    `SELECT relname,pg_get_userbyid(relowner) AS owner,
 has_table_privilege(current_user,oid,'SELECT') readable,
 has_table_privilege(current_user,oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER,MAINTAIN')
 OR has_any_column_privilege(current_user,oid,'INSERT,UPDATE,REFERENCES') writable,
 (SELECT count(*)::int FROM pg_constraint WHERE conrelid=c.oid AND contype='f' AND convalidated) fks,
 (SELECT count(*)::int FROM pg_index WHERE indrelid=c.oid AND indisvalid) indexes
 FROM pg_class c WHERE relnamespace='foliar_fertilizer'::regnamespace AND relkind='r' AND relname=ANY($1::text[])`,
    [
      [
        ...added,
        "companies",
        "factories",
        "user_factory_access",
        "user_factory_roles",
      ],
    ],
  );
  console.log(state, rows);
  if (
    ![4, 7].includes(rows.length) ||
    rows.some(
      (r) =>
        r.owner !== owner ||
        r.writable ||
        r.readable === added.includes(r.relname) ||
        (added.includes(r.relname) &&
          (r.fks !== (r.relname === added[2] ? 3 : 1) || r.indexes !== r.fks)),
    )
  )
    throw Error("Unexpected objects or grants");
  return rows.length === 7;
}
try {
  await ddl.connect();
  await app.connect();
  console.log(file, createHash("sha256").update(sql).digest("hex"));
  await checkIdentity(ddl, owner);
  await checkIdentity(app, runtime);
  const present = await inspect();
  if (apply) {
    if (present) throw Error("Already applied");
    try {
      await ddl.query(sql);
    } catch (e) {
      await ddl.query("ROLLBACK");
      throw e;
    }
    if (!(await inspect())) throw Error("Postflight failed");
    console.log("0032 applied and verified");
  } else console.log(present ? "0032 verified" : "0032 absent");
} finally {
  await Promise.all([app.end(), ddl.end()]);
}
