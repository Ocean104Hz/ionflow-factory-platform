import "server-only";
import { randomUUID } from "node:crypto";
import { activeFactory } from "../factory-runtime/admin.ts";
import { withRuntimeTransaction } from "../factory-runtime/membership.ts";
import { callHub } from "../factory-runtime/hub-client.ts";
import { buildFactoryDatabaseNames } from "../platform-admin/provisioning/factory-naming.ts";
import { getFactoryDatabasePool } from "../auth/access-repository.ts";
import { deliverToHub } from "./auth.ts";
import { auditOutbox, type QueryClient } from "./outbox-audit.ts";

type Envelope = {
  event_id: string;
  event_type:string;
  delivery_order_id?:string;
  invoice_id?:string;
  aggregate_type: string;
  aggregate_id: string;
  aggregate_version: number;
  factory_order_id: string;
  hub_order_id: string;
  route_id: string;
  factory_code: string;
  source: string;
};
type Claim = {
  id: string;
  attempts: number;
  envelope: Envelope;
  order_id: string;
  sequence: number;
  hub_order_id: string;
  route_id: string;
  order_code: string;
  aggregate_sequence: number;
  document_matches: boolean;
  recovered: boolean;
};
type Run = <T>(work: (db: QueryClient) => Promise<T>) => Promise<T>;
const maxAttempts = 10;

export async function flushHubOutbox(send = deliverToHub) {
  if (process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED !== "true")
    return { delivered: 0 };
  const pool = getFactoryDatabasePool();
  return flush((work) => work(pool), "foliar_fertilizer", send);
}

export async function flushFactoryOutbox(factoryId: string, orderId?: string) {
  if (process.env.FACTORY_SERVICES_ENABLED !== "true") return { delivered: 0 };
  const schema = buildFactoryDatabaseNames(factoryId).schemaName;
  const run: Run = async (work) => {
    const active = await activeFactory(factoryId);
    if (!active?.hubConnected) throw new Error("FACTORY_DISABLED");
    return withRuntimeTransaction(factoryId, active.ref, "write", work);
  };
  return flush(
    run,
    schema,
    async (event) => {
      const active = await activeFactory(factoryId);
      if (!active?.hubConnected) throw new Error("FACTORY_DISABLED");
      if (active.code !== event.factory_code) return null;
      return callHub(factoryId, "events", event.event_id, event);
    },
    { orderId },
  );
}

function validScope(claim: Claim) {
  const e = claim.envelope;
  return (
    e.source === "platform" &&
    e.factory_order_id === claim.order_id &&
    e.aggregate_version === claim.aggregate_sequence &&
    ((e.aggregate_type === "FACTORY_ORDER" && e.aggregate_id===claim.order_id) ||
      (claim.document_matches && (
        (e.aggregate_type==="INVOICE" && e.aggregate_id===e.invoice_id && e.event_type==="INVOICE_ISSUED") ||
        (e.aggregate_type==="DELIVERY_ORDER" && e.aggregate_id===e.delivery_order_id &&
          ["DELIVERY_ORDER_CREATED","DELIVERY_ORDER_SUBMITTED","DELIVERY_ORDER_PICKED_UP"].includes(e.event_type))
      ))) &&
    e.hub_order_id === claim.hub_order_id &&
    e.route_id === claim.route_id &&
    e.factory_code === claim.order_code
  );
}

async function outcome(response: Response, claim: Claim, scoped: boolean) {
  const status = response.status;
  let body;
  try {
    const raw = await response.text();
    if (raw.length <= 32768) body = JSON.parse(raw);
  } catch {
    /* A lost or malformed success acknowledgement is uncertain. */
  }
  if (response.ok) {
    const data = body?.data;
    const confirmed =
      data?.eventId === claim.id &&
      ["APPLIED", "IDEMPOTENT_REPLAY"].includes(data.status) &&
      (claim.envelope.aggregate_type !== "FACTORY_ORDER" ||
        data.factoryOrderId === claim.envelope.hub_order_id);
    return confirmed ? "ACK" : "UNCONFIRMED";
  }
  if (status >= 500 || [408, 429].includes(status)) return "TEMPORARY";
  if (scoped) {
    const error = body?.error;
    // A prior commit can still be in flight when the next request arrives.
    if (
      [
        "FACTORY_DISPATCH_NOT_APPLIED",
        "FACTORY_RECEIPT_REQUIRED",
        "FACTORY_EVENT_SEQUENCE_GAP",
      ].includes(error?.code)
    )
      return "TEMPORARY";
    if (
      [
        "FACTORY_EVENT_STALE",
        "FACTORY_EVENT_SEQUENCE_CONFLICT",
        "FACTORY_EVENT_IDENTITY_CONFLICT",
        "FACTORY_EVENT_CONFLICT",
      ].includes(error?.code)
    )
      return "PERMANENT";
    if (error?.retryable === false && error.code !== "INTERNAL_ERROR")
      return "PERMANENT";
    if (error?.retryable === true) return "TEMPORARY";
  }
  return status === 409 ? "TEMPORARY" : "PERMANENT";
}

async function flush(
  run: Run,
  schema: string,
  send: (e: Envelope) => Promise<Response | null>,
  tenant?: { orderId?: string },
) {
  const orderId = tenant?.orderId ?? null;
  const deadline = tenant ? Date.now() + 30000 : Infinity;
  let delivered = 0;
  await run(async (db) => {
    const expired = await db.query<{ id: string; attempts: number }>(
      `UPDATE "${schema}".hub_events SET state='FAILED',lease_token=NULL,lease_until=NULL
       WHERE state='SENDING' AND lease_until<=clock_timestamp() AND attempts>=$2
       AND ($1::uuid IS NULL OR order_id=$1) RETURNING id, attempts`,
      [orderId, maxAttempts],
    );
    if (tenant)
      for (const row of expired.rows)
        await auditOutbox(db, schema, {
          eventId: row.id,
          action: "FAILED",
          attempt: row.attempts,
          reason: "LEASE_EXHAUSTED",
        });
  });
  for (let index = 0; index < 20 && Date.now() < deadline; index++) {
    const lease = randomUUID();
    const claim = await run(async (db) => {
      const {
        rows: [row],
      } = await db.query<Claim>(
        `WITH candidate AS (
          SELECT e.id,e.state='SENDING' AS recovered,o.hub_order_id,o.route_id,o.command#>>'{factory,code}' AS order_code,
          ${tenant ? `(SELECT count(*)::int FROM "${schema}".hub_events prior WHERE prior.order_id=e.order_id AND prior.sequence<=e.sequence
            AND prior.envelope->>'aggregate_type'=e.envelope->>'aggregate_type'
            AND prior.envelope->>'aggregate_id'=e.envelope->>'aggregate_id') AS aggregate_sequence,
            EXISTS(SELECT 1 FROM "${schema}".hub_documents d WHERE d.id::text=e.envelope->>'aggregate_id'
              AND d.order_id=e.order_id AND d.kind=e.envelope->>'aggregate_type') AS document_matches` :
              "0 AS aggregate_sequence,false AS document_matches"}
          FROM "${schema}".hub_events e JOIN "${schema}".hub_orders o ON o.id=e.order_id
          WHERE e.available_at<=now() AND e.attempts<$3
            AND ($2::uuid IS NULL OR e.order_id=$2)
            AND ((e.state='PENDING' AND e.lease_token IS NULL AND e.lease_until IS NULL)
              OR (e.state='SENDING' AND e.lease_until<=now()))
            AND (e.sequence=1 OR EXISTS (SELECT 1 FROM "${schema}".hub_events prev
              WHERE prev.order_id=e.order_id AND prev.sequence=e.sequence-1 AND prev.state='DELIVERED'))
            AND NOT EXISTS (SELECT 1 FROM "${schema}".hub_events earlier
              WHERE earlier.order_id=e.order_id AND earlier.sequence<e.sequence AND earlier.state<>'DELIVERED')
          ORDER BY e.available_at,e.id FOR UPDATE OF e SKIP LOCKED LIMIT 1
        ) UPDATE "${schema}".hub_events e SET state='SENDING',attempts=e.attempts+1,lease_token=$1,
          lease_until=clock_timestamp()+interval '60 seconds' FROM candidate WHERE e.id=candidate.id
        RETURNING e.id,e.attempts,e.envelope,e.sequence,e.order_id,candidate.hub_order_id,candidate.route_id,candidate.order_code,candidate.aggregate_sequence,candidate.document_matches,candidate.recovered`,
        [lease, orderId, maxAttempts],
      );
      if (tenant && row)
        await auditOutbox(db, schema, {
          eventId: row.id,
          action: row.recovered ? "RECOVERED" : "CLAIMED",
          attempt: row.attempts,
        });
      return row;
    });
    if (!claim) break;
    let status: number | null = null;
    let reason = "INVALID_SCOPE";
    // No database transaction or row lock is held while waiting on the Hub.
    if (
      claim.envelope?.event_id === claim.id &&
      (!tenant || validScope(claim))
    ) {
      try {
        const response = await send(claim.envelope);
        if (response) {
          status = response.status;
          reason = await outcome(response, claim, !!tenant);
        }
      } catch {
        reason = "TRANSPORT";
      }
    }
    const ok = reason === "ACK";
    const state = ok
      ? "DELIVERED"
      : reason === "PERMANENT" ||
          reason === "INVALID_SCOPE" ||
          claim.attempts >= maxAttempts
        ? "FAILED"
        : "PENDING";
    const applied = await run(async (db) => {
      const updated = await db.query(
        `UPDATE "${schema}".hub_events SET state=$3,last_status=$4,
          lease_token=NULL,lease_until=NULL,available_at=clock_timestamp()+($5 * interval '1 second')
          WHERE id=$1 AND state='SENDING' AND lease_token=$2 AND attempts=$6 AND lease_until>clock_timestamp()`,
        [
          claim.id,
          lease,
          state,
          status,
          Math.min(3600, 5 * 2 ** claim.attempts),
          claim.attempts,
        ],
      );
      const changed = updated.rowCount === 1;
      if (tenant)
        await auditOutbox(db, schema, {
          eventId: claim.id,
          attempt: claim.attempts,
          reason,
          status,
          action: !changed ? "STALE" : state === "PENDING" ? "DEFERRED" : state,
        });
      return changed;
    });
    if (ok && applied) delivered++;
  }
  return { delivered };
}
