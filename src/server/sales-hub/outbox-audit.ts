import "server-only";
import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { hubHash } from "./contract.ts";

export type QueryClient = Pick<PoolClient, "query">;
type Audit = {
  eventId: string;
  action:
    | "CLAIMED"
    | "RECOVERED"
    | "DELIVERED"
    | "DEFERRED"
    | "FAILED"
    | "STALE"
    | "REQUEUED";
  attempt: number;
  status?: number | null;
  reason?: string;
  actorUid?: string;
};

// hub_commands is INSERT/SELECT only for the tenant role. Each state change
// and its audit receipt commit together. Never store a token or response body.
export async function auditOutbox(
  db: QueryClient,
  schema: string,
  entry: Audit,
  receipt?: { keyHash: string; requestHash: string },
) {
  const id = randomUUID();
  await db.query(
    `INSERT INTO "${schema}".hub_commands(id,key_hash,request_hash,acknowledgement)
     VALUES ($1,$2,$3,$4::jsonb || jsonb_build_object('at',clock_timestamp()))`,
    [
      id,
      receipt?.keyHash ?? hubHash(["outbox-audit", id]),
      receipt?.requestHash ?? hubHash(entry),
      { kind: "outbox-audit", ...entry },
    ],
  );
}
