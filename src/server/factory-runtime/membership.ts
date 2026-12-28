import "server-only";
import type { PoolClient } from "pg";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";
import { runtimePool } from "./connection.ts";
import { inspectRuntimeLogin } from "./runtime-role.ts";
import { readRuntimePassword } from "./secret.ts";

export async function readAdminMembership(
  factoryId: string,
  secretReference: string,
  identity: { uid: string; email: string },
) {
  return withRuntimeTransaction(
    factoryId,
    secretReference,
    "read",
    async (client, schemaName, appRole) => {
      const result = await client.query<{ id: string; displayName: string }>(
        `SELECT u.id::text AS id, u.display_name AS "displayName"
 FROM "${schemaName}".app_users u JOIN "${schemaName}".app_user_roles ur ON ur.user_id=u.id
 JOIN "${schemaName}".app_roles r ON r.id=ur.role_id
 WHERE current_user=$3 AND u.firebase_uid=$1 AND u.email=$2 AND u.is_active AND r.code='factory_admin' AND r.is_active AND r.is_system`,
        [identity.uid, identity.email, appRole],
      );
      return result.rowCount === 1
        ? { factoryId, ...result.rows[0], role: "factory_admin" }
        : null;
    },
  );
}

export async function verifyRuntimeConnection(
  client: PoolClient,
  names: ReturnType<typeof buildFactoryDatabaseNames>,
) {
  const login = names.schemaName + "_login";
  const {
    rows: [session],
  } = await client.query(
    "SELECT session_user=$1 AND current_user=session_user AND system_user='scram-sha-256:' || session_user AS valid",
    [login],
  );
  if (session.valid !== true || !(await inspectRuntimeLogin(client, names)))
    throw new Error("INVALID_RUNTIME_SESSION");
}

export async function withRuntimeTransaction<T>(
  factoryId: string,
  secretReference: string,
  mode: "read" | "write",
  work: (client: PoolClient, schema: string, appRole: string) => Promise<T>,
) {
  const names = buildFactoryDatabaseNames(factoryId);
  const { schemaName, appRole } = names;
  const login = schemaName + "_login";
  const password = await readRuntimePassword(factoryId, secretReference);
  const pool = runtimePool(login, password);
  try {
    const client = await pool.connect();
    const disconnect = () => {
      /* A disconnected client is discarded below. */
    };
    client.on("error", disconnect);
    try {
      await client.query(
        mode === "read" ? "BEGIN READ ONLY" : "BEGIN READ WRITE",
      );
      await client.query("SET LOCAL search_path TO pg_catalog, pg_temp");
      await verifyRuntimeConnection(client, names);
      await client.query(`SET LOCAL ROLE "${appRole}"`);
      const result = await work(client, schemaName, appRole);
      if ((await client.query("COMMIT")).command !== "COMMIT")
        throw new Error("FACTORY_COMMIT_NOT_APPLIED");
      return result;
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      throw error;
    } finally {
      client.removeListener("error", disconnect);
      client.release(true);
    }
  } finally {
    await pool.end();
  }
}
