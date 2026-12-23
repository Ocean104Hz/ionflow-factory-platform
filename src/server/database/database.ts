import "server-only";
import { Pool, type PoolConfig } from "pg";
import {
  BackendError,
  readDatabaseConfig,
  type DatabaseConfig,
} from "./config.ts";

export type SqlValue = string | number | boolean | Date | null;
export type DatabaseRow = Record<string, unknown>;
interface DriverClient {
  query(text: string, values?: unknown[]): Promise<{ rows: DatabaseRow[] }>;
  release(destroy?: boolean): void;
}
export interface DatabasePool {
  connect(): Promise<DriverClient>;
  end(): Promise<void>;
  on(event: "error", listener: () => void): unknown;
}
export interface ReadOnlyQueries {
  query(text: string, values?: readonly SqlValue[]): Promise<DatabaseRow[]>;
}
export interface DevelopmentDatabase extends ReadOnlyQueries {
  readOnly<T>(work: (queries: ReadOnlyQueries) => Promise<T>): Promise<T>;
  write<T>(
    work: (queries: WriteQueries) => Promise<T>,
  ): Promise<T>;
  close(): Promise<void>;
}

export interface WriteQueries {
  query(
    text: string,
    values?: readonly SqlValue[],
  ): Promise<DatabaseRow[]>;
}

async function verifyWriteClient(
  client: DriverClient,
  config: DatabaseConfig,
): Promise<void> {
  const result = await client.query(
    `
    SELECT (
      current_database() = $1
      AND current_user = $2
      AND current_setting('transaction_read_only') = 'off'

      AND has_schema_privilege(
        current_user, $3, 'USAGE'
      )

      AND NOT has_schema_privilege(
        current_user, $3, 'CREATE'
      )

      AND NOT has_database_privilege(
        current_user, current_database(), 'CREATE'
      )

      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_roles
        WHERE rolname = current_user
          AND NOT rolsuper
          AND NOT rolcreatedb
          AND NOT rolcreaterole
          AND NOT rolreplication
          AND NOT rolbypassrls
      )

      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_namespace
        WHERE nspname = $3
          AND pg_get_userbyid(nspowner) <> current_user
      )

      AND EXISTS (
        SELECT 1
        FROM pg_catalog.pg_database
        WHERE datname = current_database()
          AND pg_get_userbyid(datdba) <> current_user
      )
    ) AS valid
    `,
    [
      config.database,
      config.user,
      config.schema,
    ],
  );

  if (result.rows[0]?.valid !== true) {
    throw new BackendError("DB_VERIFICATION_FAILED");
  }
}

export function createDevelopmentDatabase(
  config: DatabaseConfig,
  makePool: (options: PoolConfig) => DatabasePool = (options) =>
    new Pool(options),
): DevelopmentDatabase {
  // Revalidate caller-supplied config so the local proxy cannot be redirected elsewhere.
  readDatabaseConfig({
    NODE_ENV: process.env.NODE_ENV,
    FACTORY_DB_ENABLED: "true",
    FACTORY_DB_INSTANCE_CONNECTION_NAME:
      config.host.startsWith("/cloudsql/")
        ? config.host.slice("/cloudsql/".length)
        : undefined,
    FACTORY_DB_HOST: config.host,
    FACTORY_DB_PORT: String(config.port),
    FACTORY_DB_NAME: config.database,
    FACTORY_DB_SCHEMA: config.schema,
    FACTORY_DB_USER: config.user,
    FACTORY_DB_PASSWORD: config.password,
    FACTORY_DB_POOL_MAX: String(config.max),
    FACTORY_DB_CONNECT_TIMEOUT_MS: String(config.connectionTimeoutMillis),
    FACTORY_DB_IDLE_TIMEOUT_MS: String(config.idleTimeoutMillis),
    FACTORY_DB_STATEMENT_TIMEOUT_MS: String(config.statementTimeoutMillis),
  });
  let pool: DatabasePool;
  try {
    pool = makePool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      max: config.max,
      connectionTimeoutMillis: config.connectionTimeoutMillis,
      idleTimeoutMillis: config.idleTimeoutMillis,
      statement_timeout: config.statementTimeoutMillis,
      query_timeout: config.statementTimeoutMillis + 1000,
      lock_timeout: config.statementTimeoutMillis,
      application_name: "foliar-fertilizer-app",
      ssl: false,
      options: "-c search_path=pg_catalog -c default_transaction_read_only=on",
    });
  } catch {
    throw new BackendError("DB_UNAVAILABLE");
  }
  pool.on("error", () => {
    console.error("FACTORY_DB_IDLE_CONNECTION_FAILED");
  });
  async function readOnly<T>(
    work: (queries: ReadOnlyQueries) => Promise<T>,
  ): Promise<T> {
    let client: DriverClient;
    try {
      client = await pool.connect();
    } catch {
      throw new BackendError("DB_UNAVAILABLE");
    }
    let destroy = false;
    let stage: "query" | "commit" = "query";
    let active = true;
    try {
      await client.query("BEGIN READ ONLY");
      await client.query(
        "SET LOCAL search_path TO pg_catalog, foliar_fertilizer",
      );
      const result = await work({
        async query(text, values = []) {
          if (!active || !text.trim())
            throw new BackendError("DB_QUERY_FAILED");
          // SQL text is trusted server code only. All user values must be separate parameters.
          return (await client.query(text, [...values])).rows;
        },
      });
      stage = "commit";
      await client.query("COMMIT");
      return result;
    } catch (error: unknown) {
      try {
        await client.query("ROLLBACK");
      } catch {
        destroy = true;
      }
      if (error instanceof BackendError) throw error;
      throw new BackendError(
        stage === "commit" ? "DB_TRANSACTION_FAILED" : "DB_QUERY_FAILED",
      );
    } finally {
      active = false;
      try {
        client.release(destroy);
      } catch {
        throw new BackendError("DB_UNAVAILABLE");
      }
    }
  }
  async function write<T>(
    work: (queries: WriteQueries) => Promise<T>,
  ): Promise<T> {
    let client: DriverClient;

    try {
      client = await pool.connect();
    } catch {
      throw new BackendError("DB_UNAVAILABLE");
    }

    let destroy = false;
    let active = false;
    let stage: "query" | "commit" = "query";

    try {
      await client.query("BEGIN READ WRITE");

      await client.query(
        "SET LOCAL search_path TO pg_catalog",
      );

      await verifyWriteClient(client, config);

      active = true;

      const result = await work({
        async query(text, values = []) {
          if (!active || !text.trim()) {
            throw new BackendError("DB_QUERY_FAILED");
          }

          return (
            await client.query(text, [...values])
          ).rows;
        },
      });

      active = false;
      stage = "commit";

      await client.query("COMMIT");

      return result;
    } catch (error: unknown) {
      active = false;

      try {
        await client.query("ROLLBACK");
      } catch {
        destroy = true;
      }

      if (stage === "commit") {
        throw new BackendError("DB_TRANSACTION_FAILED");
      }

      throw error;
    } finally {
      active = false;
      client.release(destroy);
    }
  }
  return {
    readOnly,
    write,
    query: (text, values) => readOnly((q) => q.query(text, values)),
    async close() {
      try {
        await pool.end();
      } catch {
        throw new BackendError("DB_UNAVAILABLE");
      }
    },
  };
}

const cache = globalThis as typeof globalThis & {
  factoryDevelopmentDatabase?: DevelopmentDatabase;
};
export function getDevelopmentDatabase(): DevelopmentDatabase {
  const config = readDatabaseConfig();
  return (cache.factoryDevelopmentDatabase ??=
    createDevelopmentDatabase(config));
}
export async function closeDevelopmentDatabase() {
  const db = cache.factoryDevelopmentDatabase;
  delete cache.factoryDevelopmentDatabase;
  if (db) await db.close();
}
