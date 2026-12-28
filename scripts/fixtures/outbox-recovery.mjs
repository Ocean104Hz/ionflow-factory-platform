import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

export async function exerciseOutbox({
  a,
  b,
  schema,
  receive,
  query,
  session,
  otherSession,
  external,
  wire,
  commit,
  snapshot,
}) {
  const { inspectOutbox, retryOutbox } = await import(
    "../../src/server/sales-hub/outbox-recovery.ts"
  );
  const { flushFactoryOutbox } = await import(
    "../../src/server/sales-hub/outbox.ts"
  );
  const ack = await (
    await receive(a.id, "factory-orders:upsert", {
      ...wire,
      commandId: randomUUID(),
      idempotencyKey: randomUUID(),
      routeId: randomUUID(),
      order: {
        ...wire.order,
        hubOrderId: randomUUID(),
        hubOrderNumber: "PDO-3",
      },
    })
  ).json();
  assert.equal(ack.status, "APPLIED");
  const id = ack.factoryOrderId;
  await commit(
    {
      id,
      status: "วัตถุดิบพร้อม",
      expectedVersion: (await snapshot()).versions[id],
    },
    randomUUID(),
  );
  const tick = async () => {
    const response = await receive(a.id, "outbox:deliver", {});
    assert.equal(response.status, 200);
    return (await response.json()).delivered;
  };
  const queue = async () =>
    (
      await inspectOutbox(session, a.id, new URLSearchParams({ orderId: id }))
    ).events.sort((x, y) => x.sequence - y.sequence);
  const [{ eventId }, next] = await queue();
  const sql = (set, key = eventId) =>
    query(`UPDATE "${schema}".hub_events SET ${set} WHERE id=$1`, [key]);
  const ready = () => sql("available_at=now()");
  const start = external.events.length;
  process.env.FACTORY_SERVICES_ENABLED = "false";
  assert.equal((await flushFactoryOutbox(a.id)).delivered, 0);
  await assert.rejects(queue, /INVALID_FACTORY_ORIGIN/);
  process.env.FACTORY_SERVICES_ENABLED = "true";
  assert.equal((await receive(a.id, "outbox:deliver", {}, b.id)).status, 403);
  assert.equal(external.events.length, start);
  const reply = (status, code) => () =>
    Response.json({ error: { code, retryable: false } }, { status });
  external.respond = reply(503, "INTERNAL_ERROR");
  assert.equal(await tick(), 0);
  assert.equal(await tick(), 0);
  assert.equal(external.events.length, start + 1);
  const delay = async () =>
    Number(
      (
        await query(
          `SELECT extract(epoch FROM available_at-now()) AS delay FROM "${schema}".hub_events WHERE id=$1`,
          [eventId],
        )
      ).rows[0].delay,
    );
  assert.ok((await delay()) > 5);
  await ready();
  external.respond = reply(409, "FACTORY_EVENT_SEQUENCE_GAP");
  assert.equal(await tick(), 0);
  assert.ok((await delay()) > 15);
  await ready();
  external.respond = () =>
    Response.json({ data: { eventId: randomUUID(), status: "APPLIED" } });
  assert.equal(await tick(), 0);
  assert.equal((await queue())[0].state, "PENDING");
  await ready();
  external.respond = reply(409, "FACTORY_EVENT_STALE");
  assert.equal(await tick(), 0);
  const [failed, blocked] = await queue();
  const failedOnly = await inspectOutbox(
    session,
    a.id,
    new URLSearchParams({ state: "FAILED", orderId: id }),
  );
  assert.deepEqual(failedOnly.events, [failed]);
  await assert.rejects(
    inspectOutbox(session, a.id, new URLSearchParams({ state: "OTHER" })),
    { status: 400 },
  );
  assert.equal(failed.state, "FAILED");
  assert.equal(failed.attempts, 4);
  assert.equal(failed.lastStatus, 409);
  assert.equal(blocked.blockedBy, eventId);
  assert.equal(blocked.attempts, 0);
  assert.equal(await tick(), 0);
  assert.equal(external.events.length, start + 4);
  assert.ok(!("envelope" in failed || "lease_token" in failed));
  const key = randomUUID(),
    input = { eventId, version: failed.version };
  const retry = () => retryOutbox(session, a.id, key, input);
  await assert.rejects(inspectOutbox(session, b.id, new URLSearchParams()), {
    status: 403,
  });
  await assert.rejects(retryOutbox(session, b.id, key, input), { status: 403 });
  await assert.rejects(retryOutbox(otherSession, b.id, key, input), {
    status: 409,
  });
  await assert.rejects(retryOutbox(session, a.id, key, { ...input, schema }), {
    status: 400,
  });
  const role = (code) =>
    query(
      `UPDATE "${schema}".app_user_roles SET role_id=(SELECT id FROM "${schema}".app_roles WHERE code=$1)`,
      [code],
    );
  await role("factory_user");
  await assert.rejects(queue, { status: 403 });
  await assert.rejects(retry, { status: 403 });
  await role("factory_admin");
  await query(
    `ALTER TABLE "${schema}".hub_commands ADD CONSTRAINT no_retry CHECK (acknowledgement->>'action' IS DISTINCT FROM 'REQUEUED')`,
  );
  await assert.rejects(retry, { code: "23514" });
  assert.deepEqual((await queue())[0], failed);
  await query(`ALTER TABLE "${schema}".hub_commands DROP CONSTRAINT no_retry`);
  assert.equal((await retry()).replay, false);
  assert.equal((await retry()).replay, true);
  await assert.rejects(
    retryOutbox(session, a.id, key, { ...input, eventId: next.eventId }),
    { status: 409 },
  );
  assert.equal((await queue())[0].attempts, 0);

  // Hold the old request across lease expiry. The new owner settles first.
  const entered = Promise.withResolvers(),
    finish = Promise.withResolvers();
  external.respond = () => {
    entered.resolve();
    return finish.promise;
  };
  const first = tick();
  try {
    await Promise.race([
      entered.promise,
      first.then(() => assert.fail("missing send")),
    ]);
    assert.equal(await tick(), 0);
    assert.equal(external.events.length, start + 5);
    await sql("lease_until=now()-interval '1 second'");
    delete external.respond;
    assert.equal(await tick(), 2);
  } finally {
    finish.resolve(new Response(null, { status: 400 }));
  }
  assert.equal(await first, 0);
  assert.deepEqual(await queue(), []);
  assert.equal((await snapshot()).delivery[id], "DELIVERED");
  assert.deepEqual(
    external.events.slice(start).map((e) => e.event_id),
    [...Array(6).fill(eventId), next.eventId],
  );
  assert.equal((await retry()).replay, true);
  const audit = (
    await query(
      `SELECT acknowledgement FROM "${schema}".hub_commands WHERE acknowledgement->>'eventId'=$1 AND acknowledgement->>'kind'='outbox-audit'`,
      [eventId],
    )
  ).rows.map((r) => r.acknowledgement);
  for (const action of [
    "FAILED",
    "REQUEUED",
    "STALE",
    "RECOVERED",
    "DELIVERED",
  ])
    assert.equal(audit.filter((e) => e.action === action).length, 1);
  assert.ok(audit.find((e) => e.action === "REQUEUED").actorUid);
  assert.equal(audit.filter((e) => e.action === "DEFERRED").length, 3);
  assert.ok(!JSON.stringify(audit).includes("lease_token"));

  await commit(
    {
      id,
      status: "โรงงานอนุมัติ",
      expectedVersion: (await snapshot()).versions[id],
    },
    randomUUID(),
  );
  const [last] = await queue();
  await sql(
    "state='SENDING',lease_token=gen_random_uuid(),lease_until=now()-interval '1 second',attempts=10",
    last.eventId,
  );
  assert.equal(await tick(), 0);
  const [exhausted] = await queue();
  assert.equal(exhausted.state, "FAILED");
  const old = { eventId: last.eventId, version: exhausted.version };
  await retryOutbox(session, a.id, randomUUID(), old);
  await sql(
    `envelope=jsonb_set(envelope,'{factory_code}',to_jsonb('${b.code}'::text))`,
    last.eventId,
  );
  assert.equal(await tick(), 0);
  assert.equal((await queue())[0].state, "FAILED");
  await assert.rejects(retryOutbox(session, a.id, randomUUID(), old), {
    status: 409,
  });
  assert.equal(external.events.length, start + 7);
}
