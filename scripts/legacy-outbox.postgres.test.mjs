import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

test("legacy Foliar order and document delivery retain their gate, retry identity and ordering", async (t) => {
  if (!process.env.PG18_BIN)
    return t.skip("Set PG18_BIN for disposable PostgreSQL");
  const connect = await scratchDatabase(t);
  const db = await connect();
  const previous = process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED;
  try {
    await db.query(
      "CREATE SCHEMA foliar_fertilizer; CREATE ROLE foliar_fertilizer_app NOLOGIN; GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app",
    );
    await db.query(
      readFileSync("migrations/0006_factory_sales_hub.up.sql", "utf8"),
    );
    const order = randomUUID(),
      hub = randomUUID();
    await db.query(
      "INSERT INTO foliar_fertilizer.hub_orders VALUES($1,$2,'fixture',gen_random_uuid(),1,1,'{}','{}',now(),now())",
      [order, hub],
    );
    const events = ["FACTORY_ORDER", "DELIVERY_ORDER", "INVOICE"].map(
      (aggregate_type) => ({
        aggregate_type,
        event_id: randomUUID(),
        hub_order_id: hub,
        source: "foliar",
      }),
    );
    for (const [i, event] of events.entries())
      await db.query(
        "INSERT INTO foliar_fertilizer.hub_events(id,order_id,sequence,envelope) VALUES($1,$2,$3,$4)",
        [event.event_id, order, i + 1, event],
      );
    await db.query("SET ROLE foliar_fertilizer_app");
    t.mock.module("../src/server/auth/access-repository.ts", {
      exports: { getFactoryDatabasePool: () => db },
    });
    const { flushHubOutbox } = await import(
      "../src/server/sales-hub/outbox.ts"
    );
    const sent = [];
    const send = async (event) => {
      sent.push(event);
      if (sent.length === 1) return new Response(null, { status: 429 });
      return Response.json({
        data: {
          status: "APPLIED",
          eventId: event.event_id,
          factoryOrderId: hub,
        },
      });
    };
    process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED = "false";
    assert.equal((await flushHubOutbox(send)).delivered, 0);
    assert.equal(sent.length, 0);
    process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED = "true";
    assert.equal((await flushHubOutbox(send)).delivered, 0);
    assert.deepEqual(sent, [events[0]]);
    await db.query(
      "UPDATE foliar_fertilizer.hub_events SET available_at=now()",
    );
    assert.equal((await flushHubOutbox(send)).delivered, 3);
    assert.deepEqual(sent, [events[0], ...events]);
    assert.equal((await flushHubOutbox(send)).delivered, 0);
  } finally {
    if (previous === undefined)
      delete process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED;
    else process.env.CENTRAL_HUB_EVENT_DELIVERY_ENABLED = previous;
    await db.end();
  }
});
