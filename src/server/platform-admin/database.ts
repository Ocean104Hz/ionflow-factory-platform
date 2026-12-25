
import "server-only";

import {
  Pool,
  type PoolClient,
} from "pg";

const TARGET = {
  instance:
    "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  database: "production",
  schema: "platform_admin",
  user: "platform_admin_app",
} as const;

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }

  return value;
}

function createPlatformPool(): Pool {
  const instance = requiredEnv(
    "PLATFORM_DB_INSTANCE_CONNECTION_NAME"
  );

  const database = requiredEnv("PLATFORM_DB_NAME");
  const schema = requiredEnv("PLATFORM_DB_SCHEMA");
  const user = requiredEnv("PLATFORM_DB_USER");
  const password = requiredEnv("PLATFORM_DB_PASSWORD");
  const host = requiredEnv("PLATFORM_DB_HOST");
  const port = Number(requiredEnv("PLATFORM_DB_PORT"));

  if (
    instance !== TARGET.instance ||
    database !== TARGET.database ||
    schema !== TARGET.schema ||
    user !== TARGET.user
  ) {
    throw new Error("Invalid platform database target");
  }

  const isProduction =
    process.env.NODE_ENV === "production";

  const expectedHost = isProduction
    ? `/cloudsql/${TARGET.instance}`
    : "127.0.0.1";

  const expectedPort = isProduction ? 5432 : 5433;

  if (
    host !== expectedHost ||
    port !== expectedPort
  ) {
    throw new Error("Invalid platform database connection");
  }

  return new Pool({
    host,
    port,
    database,
    user,
    password,

    max: 5,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,

    application_name: "ionflow-platform-admin",

    options:
      "-c search_path=pg_catalog " +
      "-c default_transaction_read_only=on " +
      "-c statement_timeout=15000",
  });
}

const globalForPlatform = globalThis as typeof globalThis & {
  platformAdminPool?: Pool;
};

function getPlatformPool(): Pool {
  if (!globalForPlatform.platformAdminPool) {
    const pool = createPlatformPool();

    pool.on("error", () => {
      console.error("Platform database idle connection error");
    });

    globalForPlatform.platformAdminPool = pool;
  }

  return globalForPlatform.platformAdminPool;
}

async function verifyConnection(
  client: PoolClient
): Promise<void> {
  const { rows: [identity] } = await client.query(`
    SELECT
      current_database() AS database,
      current_user AS username,
      session_user AS session_role,

      has_schema_privilege(
        current_user,
        'platform_admin',
        'USAGE'
      ) AS can_access_platform,

      has_schema_privilege(
        current_user,
        'foliar_fertilizer',
        'USAGE'
      ) AS can_access_nan,

      pg_has_role(
        current_user,
        'platform_admin_owner',
        'MEMBER'
      ) AS is_owner_member,

      rolcreaterole,
      rolcreatedb,
      rolsuper,
      rolbypassrls

    FROM pg_roles
    WHERE rolname = current_user
  `);

  if (
    !identity ||
    identity.database !== TARGET.database ||
    identity.username !== TARGET.user ||
    identity.session_role !== TARGET.user ||
    !identity.can_access_platform ||
    identity.can_access_nan ||
    identity.is_owner_member ||
    identity.rolcreaterole ||
    identity.rolcreatedb ||
    identity.rolsuper ||
    identity.rolbypassrls
  ) {
    throw new Error(
      "Platform database identity verification failed"
    );
  }
}

export async function withPlatformTransaction<T>(
  callback: (client: PoolClient) => Promise<T>,
  mode: "read" | "write" = "read"
): Promise<T> {
  const client = await getPlatformPool().connect();

  let discardConnection = false;

  try {
    await client.query(
      mode === "write"
        ? "BEGIN READ WRITE"
        : "BEGIN READ ONLY"
    );

    await verifyConnection(client);

    const result = await callback(client);

    await client.query("COMMIT");

    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discardConnection = true;
    }

    throw error;
  } finally {
    client.release(discardConnection);
  }
}
