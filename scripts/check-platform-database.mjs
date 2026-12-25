
import pg from "pg";

async function main() {
  const expected = {
    PLATFORM_DB_INSTANCE_CONNECTION_NAME:
      "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
    PLATFORM_DB_HOST: "127.0.0.1",
    PLATFORM_DB_PORT: "5433",
    PLATFORM_DB_NAME: "production",
    PLATFORM_DB_SCHEMA: "platform_admin",
    PLATFORM_DB_USER: "platform_admin_app",
  };

  for (const [key, value] of Object.entries(expected)) {
    if (process.env[key] !== value) {
      throw new Error(`Invalid configuration: ${key}`);
    }
  }

  if (!process.env.PLATFORM_DB_PASSWORD) {
    throw new Error("Missing PLATFORM_DB_PASSWORD");
  }

  const client = new pg.Client({
    host: process.env.PLATFORM_DB_HOST,
    port: Number(process.env.PLATFORM_DB_PORT),
    database: process.env.PLATFORM_DB_NAME,
    user: process.env.PLATFORM_DB_USER,
    password: process.env.PLATFORM_DB_PASSWORD,
    connectionTimeoutMillis: 5000,
    options:
      "-c search_path=pg_catalog " +
      "-c default_transaction_read_only=on " +
      "-c statement_timeout=10000",
  });

  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");

    const { rows: [identity] } = await client.query(`
      SELECT
        current_database() AS database,
        current_user AS username,
        session_user AS session_role,
        current_setting('transaction_read_only') AS read_only,
        has_schema_privilege(
          current_user,
          'platform_admin',
          'USAGE'
        ) AS can_access_platform,
        has_schema_privilege(
          current_user,
          'foliar_fertilizer',
          'USAGE'
        ) AS can_access_nan
    `);

    console.log("\nDATABASE CONNECTION");
    console.table([identity]);

    if (
      identity.database !== "production" ||
      identity.username !== "platform_admin_app" ||
      identity.session_role !== "platform_admin_app" ||
      identity.read_only !== "on" ||
      !identity.can_access_platform ||
      identity.can_access_nan
    ) {
      throw new Error("Database security verification failed");
    }

    const { rows: [counts] } = await client.query(`
      SELECT
        (SELECT COUNT(*)
         FROM platform_admin.factories) AS factories,
        (SELECT COUNT(*)
         FROM platform_admin.platform_admins) AS admins,
        (SELECT COUNT(*)
         FROM platform_admin.factory_database_configs) AS configs,
        (SELECT COUNT(*)
         FROM platform_admin.factory_provisioning_jobs) AS jobs,
        (SELECT COUNT(*)
         FROM platform_admin.factory_audit_logs) AS audit_logs
    `);

    console.log("\nPLATFORM DATA");
    console.table([counts]);

    await client.query("COMMIT");

    console.log("\nPLATFORM DATABASE CONNECTION PASSED");
    console.log("No database changes were made.");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    await client.end().catch(() => {});
  }
}

main().catch((error) => {
  console.error("PLATFORM DATABASE FAILED:", error.message);
  process.exitCode = 1;
});
