
import "server-only";

import { Pool, type PoolClient } from "pg";

const TARGET = {
  instance:
    "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  database: "production",
  user: "platform_provisioning_worker",
} as const;

let workerPool: Pool | undefined;

function requiredEnv(name: string): string {
  const value = process.env[name];

  if (!value) {
    throw new Error(
      `Missing environment variable: ${name}`,
    );
  }

  return value;
}

function getWorkerPool(): Pool {
  if (workerPool) {
    return workerPool;
  }

  const instance = requiredEnv(
    "PROVISIONING_DB_INSTANCE_CONNECTION_NAME",
  );

  const database = requiredEnv(
    "PROVISIONING_DB_NAME",
  );

  const user = requiredEnv(
    "PROVISIONING_DB_USER",
  );

  const host = requiredEnv(
    "PROVISIONING_DB_HOST",
  );

  const port = Number(
    requiredEnv("PROVISIONING_DB_PORT"),
  );

  if (
    instance !== TARGET.instance ||
    database !== TARGET.database ||
    user !== TARGET.user
  ) {
    throw new Error(
      "INVALID_PROVISIONING_DATABASE_TARGET",
    );
  }

  const validLocal =
    host === "127.0.0.1" && port === 5433;

  const validCloud =
    host === `/cloudsql/${TARGET.instance}` &&
    port === 5432;

  if (!validLocal && !validCloud) {
    throw new Error(
      "INVALID_PROVISIONING_DATABASE_CONNECTION",
    );
  }

  workerPool = new Pool({
    host,
    port,
    database,
    user,
    password: requiredEnv(
      "PROVISIONING_DB_PASSWORD",
    ),
    max: 2,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 5000,
    application_name: "ionflow-provisioning-worker",
    options:
      "-c search_path=pg_catalog " +
      "-c default_transaction_read_only=on " +
      "-c statement_timeout=30000",
  });

  workerPool.on("error", () => {
    console.error(
      "PROVISIONING_DATABASE_CONNECTION_ERROR",
    );
  });

  return workerPool;
}

async function verifyConnection(
  client: PoolClient,
): Promise<void> {
  const { rows } = await client.query(`
    SELECT
      current_database() AS database,
      current_user AS username,
      session_user AS session_role,
      rolcreaterole,
      rolcreatedb,
      rolsuper,
      rolreplication,
      rolbypassrls,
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
        'foliar_fertilizer_owner',
        'MEMBER'
      ) AS is_nan_owner_member,
      pg_has_role(
        current_user,
        'platform_admin_owner',
        'MEMBER'
      ) AS is_platform_owner_member
    FROM pg_roles
    WHERE rolname = current_user
  `);

  const identity = rows[0];

  if (
    !identity ||
    identity.database !== TARGET.database ||
    identity.username !== TARGET.user ||
    identity.session_role !== TARGET.user ||
    identity.rolsuper ||
    identity.rolcreatedb ||
    identity.rolreplication ||
    identity.rolbypassrls ||
    identity.rolcreaterole ||
    !identity.can_access_platform ||
    identity.can_access_nan ||
    identity.is_nan_owner_member ||
    identity.is_platform_owner_member
  ) {
    throw new Error(
      "PROVISIONING_DATABASE_IDENTITY_INVALID",
    );
  }
}

export async function withProvisioningTransaction<T>(
  callback: (client: PoolClient) => Promise<T>,
  mode: "read" | "write" = "read",
): Promise<T> {
  const client = await getWorkerPool().connect();

  let discardConnection = false;

  try {
    await client.query(
      mode === "write"
        ? "BEGIN READ WRITE"
        : "BEGIN READ ONLY",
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
