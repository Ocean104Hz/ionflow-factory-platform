// Read-only check using Nan's existing application role, never the owner.
import pg from "pg";
const env = process.env;
if (process.argv.length !== 2 || env.NODE_ENV === "production" || env.FACTORY_DB_ENABLED !== "true" || env.FACTORY_DB_HOST !== "127.0.0.1" || env.FACTORY_DB_PORT !== "5433" || env.FACTORY_DB_NAME !== "production" || env.FACTORY_DB_SCHEMA !== "foliar_fertilizer" || env.FACTORY_DB_USER !== "foliar_fertilizer_app" || !env.FACTORY_DB_PASSWORD) {
  throw new Error("Unexpected Nan local proxy configuration. No changes made.");
}
const client = new pg.Client({ host: "127.0.0.1", port: 5433, database: "production", user: "foliar_fertilizer_app", password: env.FACTORY_DB_PASSWORD, ssl: false, connectionTimeoutMillis: 5000, statement_timeout: 5000, application_name: "nan-warehouse-master-check" });
try {
  await client.connect();
  await client.query("BEGIN READ ONLY");
  const { rows: [target] } = await client.query(`SELECT current_database() AS db, current_user AS role, to_regclass('foliar_fertilizer.settings_masters') IS NOT NULL AS master_table, has_table_privilege(current_user,to_regclass('foliar_fertilizer.settings_masters'),'SELECT') AS readable`);
  if (target.db !== "production" || target.role !== "foliar_fertilizer_app" || !target.master_table || !target.readable) throw new Error("Unexpected database identity or missing master table access");
  const { rows } = await client.query(`SELECT upper(code) AS code, payload->>'name' AS name, payload->'active'='true'::jsonb AS active,
    (payload->'active'='true'::jsonb AND upper(code) ~ '^[A-Z0-9_-]{1,30}$' AND code ~ '[A-Za-z0-9_]' AND btrim(coalesce(payload->>'name',''))<>'') AS available
    FROM foliar_fertilizer.settings_masters WHERE kind='warehouses' ORDER BY code`);
  console.log("Verified target:", target);
  console.table(rows.map(row => ({ ...row, number_segment: row.available ? row.code.split("-").filter(Boolean).at(-1) : "-" })));
  console.log("Warehouse rows:", rows.length, "Available for numbering:", rows.filter(row => row.available).length);
  await client.query("COMMIT");
  console.log("Read-only check complete. No changes made.");
} finally {
  await client.end();
}
