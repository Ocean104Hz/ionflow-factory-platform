
import pg from "pg";
import { getFactoryDbConfig } from "./factory-db-config.mjs";

const TARGET = Object.freeze({
  instance: "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  database: "production",
  host: "127.0.0.1",
  port: 5433,
  existingSchema: "foliar_fertilizer",
  platformSchema: "platform_admin",
  platformOwner: "platform_admin_owner",
  platformApp: "platform_admin_app",
});

async function main() {
  const args = process.argv.slice(2);

  if (args.length !== 1 || args[0] !== "--check") {
    throw new Error("Only --check is supported at this stage");
  }

  const config = getFactoryDbConfig();

  if (
    config.connection.database !== TARGET.database ||
    config.connection.host !== TARGET.host ||
    config.connection.port !== TARGET.port ||
    config.schema !== TARGET.existingSchema ||
    process.env.FACTORY_DB_INSTANCE_CONNECTION_NAME !==
      TARGET.instance
  ) {
    throw new Error("Unauthorized database target");
  }

  const client = new pg.Client({
    ...config.connection,
    connectionTimeoutMillis: 5000,
    application_name: "platform-admin-bootstrap-check",
    options:
      "-c search_path=pg_catalog -c default_transaction_read_only=on",
  });

  try {
    await client.connect();
    await client.query("BEGIN READ ONLY");

    const { rows: [identity] } = await client.query(`
      SELECT
        current_database() AS database,
        current_user AS connected_role,
        session_user AS session_role,
        current_setting('transaction_read_only') AS read_only,
        has_database_privilege(
          current_user,
          current_database(),
          'CREATE'
        ) AS can_create_schema
    `);

    if (
      identity.database !== TARGET.database ||
      identity.connected_role !== config.connection.user ||
      identity.session_role !== config.connection.user ||
      identity.read_only !== "on"
    ) {
      throw new Error("Database identity verification failed");
    }

    console.log("\nDATABASE CONNECTION");
    console.table([identity]);

    const { rows: schemas } = await client.query(
      `SELECT
        nspname AS schema,
        pg_get_userbyid(nspowner) AS owner
      FROM pg_namespace
      WHERE nspname = ANY($1::text[])
      ORDER BY nspname`,
      [[TARGET.existingSchema, TARGET.platformSchema]]
    );

    console.log("\nSCHEMAS");
    console.table(schemas);

    if (
      !schemas.some(
        (row) => row.schema === TARGET.existingSchema
      )
    ) {
      throw new Error("Existing factory schema not found");
    }

    const { rows: roles } = await client.query(
      `SELECT
        rolname AS role,
        rolcanlogin AS can_login,
        rolcreatedb AS can_create_database,
        rolcreaterole AS can_create_role,
        rolsuper AS is_superuser
      FROM pg_roles
      WHERE rolname = ANY($1::text[])
      ORDER BY rolname`,
      [[
        "foliar_fertilizer_owner",
        "foliar_fertilizer_app",
        TARGET.platformOwner,
        TARGET.platformApp,
      ]]
    );

    console.log("\nDATABASE ROLES");
    console.table(roles);

    const { rows: tables } = await client.query(
      `SELECT
        c.relname AS table_name,
        pg_get_userbyid(c.relowner) AS owner
      FROM pg_class c
      JOIN pg_namespace n
        ON n.oid = c.relnamespace
      WHERE n.nspname = $1
        AND c.relkind IN ('r', 'p')
      ORDER BY c.relname`,
      [TARGET.platformSchema]
    );

    console.log("\nPLATFORM TABLES");
    console.table(tables);

    await client.query("COMMIT");

    console.log("\nREAD-ONLY PREFLIGHT COMPLETED");
    console.log("No database changes were made.");
    console.log("Instance routing requires separate verification.");

  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    await client.end().catch(() => undefined);
  }
}

main().catch((error) => {
  console.error(
    error instanceof Error
      ? error.message
      : "Platform bootstrap check failed"
  );

  process.exitCode = 1;
});
