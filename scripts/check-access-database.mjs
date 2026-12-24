
import pg from "pg";
import { getFactoryDbConfig } from "./factory-db-config.mjs";

const config = getFactoryDbConfig();

const client = new pg.Client({
  ...config.connection,
  application_name: "factory-access-check",
});

try {
  await client.connect();

  const result = await client.query(
    `SELECT
      current_database() AS database,
      current_user AS role,
      to_regnamespace($1) IS NOT NULL AS schema_ok,
      to_regclass($2) IS NOT NULL AS access_tables,
      has_schema_privilege(
        current_user,
        to_regnamespace($1),
        'USAGE'
      ) AS schema_access`,
    [
      config.schema,
      `${config.schema}.app_users`,
    ]
  );

  const status = result.rows[0];

  console.log(JSON.stringify({
    ...status,
    schema: config.schema,
  }, null, 2));

  if (
    status.database !== config.connection.database ||
    status.role !== config.connection.user ||
    !status.schema_ok ||
    !status.access_tables ||
    !status.schema_access
  ) {
    throw new Error("Database target verification failed");
  }

} catch (error) {
  console.error("Database check failed:", error.message);
  process.exitCode = 1;
} finally {
  await client.end().catch(() => undefined);
}
