import "server-only";
import { Pool } from "pg";

const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
export const roles = {
  worker: "platform_provisioning_worker",
  provisioner: "platform_schema_provisioner",
} as const;
export type JobKind = keyof typeof roles;
const pools = new Map<JobKind, Pool>();

export function jobTarget(kind: JobKind, env: NodeJS.ProcessEnv) {
  const worker = kind === "worker";
  const prefix = worker ? "PROVISIONING_DB_" : "SCHEMA_PROVISIONER_DB_";
  const host = env[prefix + "HOST"];
  const port = env[prefix + "PORT"];
  const user = roles[kind] + "_login";
  const database = "production";
  if (env.K_SERVICE || env.FACTORY_PROVISIONING_ENABLED !== "true") {
    throw new Error("PROVISIONING_DISABLED");
  }
  const local = !env.CLOUD_RUN_JOB && host === "127.0.0.1" && port === "5433";
  const socket =
    !!env.CLOUD_RUN_JOB && host === "/cloudsql/" + instance && port === "5432";
  if (
    !(local || socket) ||
    env[prefix + "INSTANCE_CONNECTION_NAME"] !== instance ||
    env[prefix + "NAME"] !== database ||
    env[prefix + "USER"] !== user
  ) {
    throw new Error("INVALID_PROVISIONING_TARGET");
  }
  return { host, port: Number(port), user, database };
}

export function getJobPool(kind: JobKind): Pool {
  const target = jobTarget(kind, process.env);
  const cached = pools.get(kind);
  if (cached) return cached;
  const worker = kind === "worker";
  const password = worker
    ? process.env.PROVISIONING_DB_PASSWORD
    : process.env.SCHEMA_PROVISIONER_DB_PASSWORD;
  if (
    !password ||
    password === process.env.PLATFORM_DB_PASSWORD ||
    process.env.PROVISIONING_DB_PASSWORD ===
      process.env.SCHEMA_PROVISIONER_DB_PASSWORD
  ) {
    throw new Error("INVALID_JOB_DATABASE_SECRET");
  }
  const pool = new Pool({
    ...target,
    password,
    max: worker ? 2 : 1,
    connectionTimeoutMillis: 5000,
    idleTimeoutMillis: 30000,
    application_name: worker
      ? "ionflow-provisioning-worker"
      : "ionflow-schema-provisioner",
    options:
      "-c search_path=pg_catalog,pg_temp -c default_transaction_read_only=on " +
      "-c lock_timeout=5000 -c statement_timeout=" +
      (worker ? "30000" : "120000"),
  });
  pool.on("error", () => console.error("JOB_DATABASE_CONNECTION_ERROR"));
  pools.set(kind, pool);
  return pool;
}

export async function closeJobPool(kind: JobKind) {
  const pool = pools.get(kind);
  pools.delete(kind);
  await pool?.end();
}
