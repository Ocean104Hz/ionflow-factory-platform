import "server-only";
import { Pool } from "pg";

export const runtimeInstance =
  "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";

// One connection per operation. No shared cache of passwords or role state.
export function runtimePool(user: string, password: string) {
  const cloud = !!(process.env.K_SERVICE || process.env.CLOUD_RUN_JOB);
  const pool = new Pool({
    host: cloud ? "/cloudsql/" + runtimeInstance : "127.0.0.1",
    port: cloud ? 5432 : 5433,
    database: "production",
    user,
    password,
    max: 1,
    connectionTimeoutMillis: 5000,
    application_name: "ionflow-factory-runtime",
    options:
      "-c search_path=pg_catalog,pg_temp -c default_transaction_read_only=on -c statement_timeout=10000",
  });
  pool.on("error", () => console.error("FACTORY_RUNTIME_DISCONNECTED"));
  return pool;
}
