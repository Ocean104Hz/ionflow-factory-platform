import "server-only";
import type { Pool, PoolClient } from "pg";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";
import { activeFactory } from "./admin.ts";
import { businessRequests, type BusinessContext } from "./business-context.ts";
import { runtimePool } from "./connection.ts";
import { verifyRuntimeConnection } from "./membership.ts";
import { withFactorySession } from "./routing.ts";
import { readRuntimePassword } from "./secret.ts";

// Compatibility boundary for the existing qualified SQL in business repositories.
// Only trusted SQL text enters here. Parameters (including JSON and import data)
// never pass through the qualifier mapping. PostgreSQL enforces schema isolation.
function businessSql(sql: string, schema: string) {
  const text = sql
    .replace(/\bfoliar_fertilizer\.(?=[a-z_"])/g, `"${schema}".`)
    .replaceAll("'foliar_fertilizer_app'", `'${schema}_app'`)
    .replaceAll("'foliar_fertilizer'", `'${schema}'`);
  if (/\bfoliar_fertilizer\b/i.test(text)) throw new Error("UNSCOPED_QUERY");
  return text;
}

export async function withBusinessSession<T>(
  session: string,
  factoryId: string,
  write: boolean,
  work: (ctx: BusinessContext) => Promise<T>,
): Promise<T> {
  const member = await withFactorySession(
    session,
    factoryId,
    async ({ user, factory, schema, jobId }) => ({
      user,
      factory,
      schema,
      jobId,
    }),
  );
  const names = buildFactoryDatabaseNames(member.factory.id);
  if (
    member.schema !== names.schemaName ||
    (!member.user.modules.length &&
      !member.user.roles.includes("factory_admin"))
  )
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  const opened = new Set<() => void>();
  let closed = false;
  async function connect() {
    const active = await activeFactory(member.factory.id);
    if (
      closed ||
      !active ||
      active.jobId !== member.jobId ||
      active.code !== member.factory.code
    )
      throw new FactoryAuthError("ACCESS_DENIED", 403);
    const login = names.schemaName + "_login";
    const pool = runtimePool(
      login,
      await readRuntimePassword(active.factoryId, active.ref),
    );
    const client = await pool.connect().catch(async (error) => {
      await pool.end();
      throw error;
    });
    let released = false,
      inTransaction = false;
    const release = () => {
      if (released) return;
      released = true;
      opened.delete(release);
      client.release(true);
      void pool.end().catch(() => {});
    };
    opened.add(release);
    client.on("error", release);
    try {
      if (closed) throw new Error("CLOSED_REQUEST");
      await verifyRuntimeConnection(client, names);
    } catch (error) {
      release();
      throw error;
    }
    // Use actual BEGIN/COMMIT and the caller's isolation level. Scope the role
    // before the first business statement, including on a pooled one-shot read.
    async function begin(command: string) {
      const result = await client.query(command);
      await client.query(`SET LOCAL ROLE "${names.appRole}"`);
      await client.query(
        `SET LOCAL search_path TO pg_catalog, "${names.schemaName}", pg_temp`,
      );
      inTransaction = true;
      return result;
    }
    async function perform(text: string, values?: unknown[]) {
      if (closed || released || typeof text !== "string")
        throw new Error("CLOSED_QUERY");
      const command = text.trim().toUpperCase();
      if (/^BEGIN(?: |$)/.test(command)) {
        if (inTransaction) throw new Error("NESTED_TRANSACTION");
        // Legacy stock reads request READ WRITE then set REPEATABLE READ READ ONLY.
        const readOnly = !write || command.endsWith("READ ONLY");
        const isolation = command.includes("REPEATABLE READ")
          ? " ISOLATION LEVEL REPEATABLE READ"
          : command.includes("READ COMMITTED")
            ? " ISOLATION LEVEL READ COMMITTED"
            : "";
        return begin(
          "BEGIN" + isolation + (readOnly ? " READ ONLY" : " READ WRITE"),
        );
      }
      if (command === "COMMIT" || command === "ROLLBACK") {
        if (!inTransaction) throw new Error("NO_TRANSACTION");
        const result = await client.query(command);
        inTransaction = false;
        if (command === "COMMIT" && result.command !== "COMMIT")
          throw new Error("FACTORY_COMMIT_NOT_APPLIED");
        return result;
      }
      if (!inTransaction) await begin("BEGIN READ ONLY");
      return client.query(businessSql(text, names.schemaName), values);
    }
    // Legacy repositories also use Promise.all on a single client.
    let pending = Promise.resolve();
    function query(text: string, values?: unknown[]) {
      const result = pending.then(() => perform(text, values));
      pending = result.then(
        () => {},
        () => {},
      );
      return result;
    }
    return { query, release } as unknown as PoolClient;
  }
  const pool = {
    connect,
    async query(text: string, values?: unknown[]) {
      const client = await connect();
      try {
        await client.query(write ? "BEGIN READ WRITE" : "BEGIN READ ONLY");
        const result = await client.query(text, values);
        await client.query("COMMIT");
        return result;
      } finally {
        client.release(true);
      }
    },
  } as unknown as Pool;
  const scope = { ...member, pool };
  try {
    return await businessRequests.run(scope, () => work(scope));
  } finally {
    closed = true;
    for (const release of opened) release();
  }
}
