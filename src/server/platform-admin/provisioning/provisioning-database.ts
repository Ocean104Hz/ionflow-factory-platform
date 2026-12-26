import "server-only";
import type { PoolClient } from "pg";
import { activateJobRole } from "./job-identity.ts";
import { closeJobPool, getJobPool, type JobKind } from "./job-pools.ts";

export class JobCommitUncertain extends Error {
  constructor() {
    super("JOB_COMMIT_UNCERTAIN");
  }
}

export async function withProvisioningTransaction<T>(
  callback: (client: PoolClient) => Promise<T>,
  mode: "read" | "write" = "read",
): Promise<T> {
  return withJobTransaction("worker", callback, mode);
}

export function closeWorkerConnection() {
  return closeJobPool("worker");
}

export async function withJobTransaction<T>(
  kind: JobKind,
  callback: (client: PoolClient) => Promise<T>,
  mode: "read" | "write",
): Promise<T> {
  const client = await getJobPool(kind).connect();
  let discard = false;
  const onDisconnect = () => {
    discard = true;
  };
  client.on("error", onDisconnect);
  try {
    await client.query(
      mode === "write" ? "BEGIN READ WRITE" : "BEGIN READ ONLY",
    );
    await activateJobRole(client, kind);
    const result = await callback(client);
    let commit;
    try {
      commit = await client.query("COMMIT");
    } catch {
      discard = true;
      throw new JobCommitUncertain();
    }
    if (commit.command !== "COMMIT")
      throw new Error("JOB_COMMIT_NOT_CONFIRMED");
    return result;
  } catch (error) {
    if (!discard) {
      try {
        await client.query("ROLLBACK");
      } catch {
        discard = true;
      }
    }
    throw error;
  } finally {
    client.removeListener("error", onDisconnect);
    client.release(discard);
  }
}
