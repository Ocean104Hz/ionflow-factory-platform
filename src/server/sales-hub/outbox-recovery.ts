import "server-only";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { withFactorySession } from "../factory-runtime/routing.ts";
import { platformOrigins } from "../factory-runtime/service-identity.ts";
import { HubIntegrationError } from "./errors.ts";
import { hubHash } from "./contract.ts";
import { auditOutbox } from "./outbox-audit.ts";

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;
function invalid(): never {
  throw new HubIntegrationError("INVALID_REQUEST", "ข้อมูลคำขอไม่ถูกต้อง", 400);
}
function conflict(): never {
  throw new HubIntegrationError(
    "CONFLICT",
    "ตรวจสอบสถานะการส่งล่าสุดก่อนลองอีกครั้ง",
    409,
  );
}

export async function inspectOutbox(
  session: string,
  factoryId: string,
  params: URLSearchParams,
) {
  platformOrigins();
  const orderId = params.get("orderId"),
    after = params.get("after"),
    state = params.get("state");
  for (const [key, value] of params) {
    if (
      (key === "state"
        ? !["PENDING", "SENDING", "FAILED"].includes(value)
        : !["orderId", "after"].includes(key) || !uuid.test(value)) ||
      params.getAll(key).length !== 1
    )
      invalid();
  }
  return withFactorySession(
    session,
    factoryId,
    async ({ client, schema, canChangeOrders, factory }) => {
      if (!canChangeOrders) throw new FactoryAuthError("ACCESS_DENIED", 403);
      const { rows } = await client.query(
        `SELECT e.id AS "eventId",e.order_id AS "orderId",e.sequence,e.state,e.attempts,
       e.envelope->>'event_type' AS "eventType",e.envelope->>'recorded_at' AS "recordedAt",
       e.available_at AS "availableAt",e.lease_until AS "leaseUntil",e.last_status AS "lastStatus",
       CASE WHEN e.state='FAILED' THEN e.xmin::text END AS version,
       (SELECT prior.id FROM "${schema}".hub_events prior WHERE prior.order_id=e.order_id
         AND prior.sequence<e.sequence AND prior.state<>'DELIVERED' ORDER BY prior.sequence LIMIT 1) AS "blockedBy"
       FROM "${schema}".hub_events e JOIN "${schema}".hub_orders o ON o.id=e.order_id
       WHERE e.state<>'DELIVERED' AND o.command#>>'{factory,code}'=$1
       AND ($2::uuid IS NULL OR e.order_id=$2) AND ($3::uuid IS NULL OR e.id>$3)
       AND ($4::text IS NULL OR e.state=$4)
       ORDER BY e.id LIMIT 51`,
        [factory.code, orderId, after, state],
      );
      return {
        events: rows.slice(0, 50),
        next: rows.length > 50 ? rows[49].eventId : null,
      };
    },
  );
}

export async function retryOutbox(
  session: string,
  factoryId: string,
  key: string | null,
  input: unknown,
) {
  platformOrigins();
  if (
    !key ||
    !uuid.test(key) ||
    !input ||
    typeof input !== "object" ||
    Array.isArray(input) ||
    Object.keys(input).some((k) => !["eventId", "version"].includes(k))
  )
    invalid();
  const { eventId, version } = input as Record<string, unknown>;
  if (
    typeof eventId !== "string" ||
    !uuid.test(eventId) ||
    typeof version !== "string" ||
    !/^\d{1,10}$/.test(version)
  )
    invalid();
  return withFactorySession(
    session,
    factoryId,
    async ({ client, schema, factory, user }) => {
      const keyHash = hubHash(["outbox-retry", factory.id, key]);
      const requestHash = hubHash([user.firebaseUid, eventId, version]);
      const {
        rows: [prior],
      } = await client.query(
        `SELECT request_hash, acknowledgement FROM "${schema}".hub_commands WHERE key_hash=$1`,
        [keyHash],
      );
      if (prior) {
        if (
          prior.request_hash !== requestHash ||
          prior.acknowledgement?.kind !== "outbox-audit" ||
          prior.acknowledgement.action !== "REQUEUED" ||
          prior.acknowledgement.eventId !== eventId
        )
          conflict();
        return { eventId, replay: true };
      }
      const {
        rows: [event],
      } = await client.query(
        `SELECT e.attempts FROM "${schema}".hub_events e JOIN "${schema}".hub_orders o ON o.id=e.order_id
       WHERE e.id=$1 AND e.state='FAILED' AND e.xmin::text=$2 AND o.command#>>'{factory,code}'=$3
       AND e.envelope->>'source'='platform' AND e.envelope->>'factory_code'=$3
       AND e.envelope->>'event_id'=e.id::text AND e.envelope->>'factory_order_id'=o.id::text
       AND e.envelope->>'route_id'=o.route_id AND e.envelope->>'hub_order_id'=o.hub_order_id::text
       FOR UPDATE OF e`,
        [eventId, version, factory.code],
      );
      if (!event) conflict();
      await client.query(
        `UPDATE "${schema}".hub_events SET attempts=0,state='PENDING',available_at=clock_timestamp(),
       lease_token=NULL,lease_until=NULL,last_status=NULL WHERE id=$1`,
        [eventId],
      );
      await auditOutbox(
        client,
        schema,
        {
          eventId,
          action: "REQUEUED",
          actorUid: user.firebaseUid,
          attempt: event.attempts,
        },
        { keyHash, requestHash },
      );
      return { eventId, replay: false };
    },
    "order-write",
  );
}
