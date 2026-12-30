import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
import { buildFactoryDatabaseNames } from "../../src/server/platform-admin/provisioning/factory-naming.ts";

const platform = "https://factory.example.test",
  hub = "https://sales.example.test";
const bucket = "private-factory-fixture",
  project = "123456789012";
export function mockServices(t) {
  process.env.FACTORY_SERVICES_ENABLED = "false";
  const objects = new Map(),
    claims = new Map();
  const mock = {
    objects,
    unsafe: false,
    approved: false,
    events: [],
    auth: {
      OAuth2Client: class {
        async verifyIdToken({ idToken }) {
          return {
            getPayload: () => ({
              aud: platform,
              email: idToken,
              email_verified: true,
              sub: "1",
              iss: "https://accounts.google.com",
              exp: Date.now() / 1000 + 60,
            }),
          };
        }
      },
      DownscopedClient: class {
        constructor({ credentialAccessBoundary }) {
          const [rule] =
            credentialAccessBoundary.accessBoundary.accessBoundaryRules;
          assert.equal(
            rule.availableResource,
            "//storage.googleapis.com/projects/_/buckets/" + bucket,
          );
          const token = randomUUID();
          claims.set(token, rule);
          this.token = token;
        }
        async getAccessToken() {
          return { token: this.token };
        }
      },
    },
    request(url) {
      if (
        url.startsWith(
          "https://storage.googleapis.com/storage/v1/b/" + bucket + "?",
        )
      )
        return {
          data: {
            name: bucket,
            projectNumber: project,
            iamConfiguration: {
              uniformBucketLevelAccess: { enabled: true },
              publicAccessPrevention: mock.unsafe ? "inherited" : "enforced",
            },
          },
        };
      const m = url.match(
        /^https:\/\/iamcredentials\.googleapis\.com\/v1\/projects\/-\/serviceAccounts\/(.+):generateIdToken$/,
      );
      assert.ok(m);
      return { data: { token: decodeURIComponent(m[1]) } };
    },
  };
  t.mock.method(globalThis, "fetch", async (url, init) => {
    const target = new URL(url);
    assert.equal(init.redirect, "error");
    if (target.origin === "https://storage.googleapis.com") {
      const write = init.method === "POST";
      const path = write
        ? target.searchParams.get("name")
        : decodeURIComponent(target.pathname.split("/o/")[1]);
      const rule = claims.get(init.headers.authorization.slice(7));
      assert.deepEqual(rule.availablePermissions, [
        write
          ? "inRole:roles/storage.objectCreator"
          : "inRole:roles/storage.objectViewer",
      ]);
      assert.equal(
        rule.availabilityCondition.expression,
        `resource.name == 'projects/_/buckets/${bucket}/objects/${path}'`,
      );
      if (write) {
        assert.equal(target.searchParams.get("ifGenerationMatch"), "0");
        if (objects.has(path)) return new Response(null, { status: 412 });
        objects.set(path, init.body);
        return Response.json({});
      }
      return objects.has(path)
        ? new Response(objects.get(path))
        : new Response(null, { status: 404 });
    }
    assert.equal(target.origin, hub);
    const [, id, action] = target.pathname.match(
      /^\/api\/internal\/v1\/platform-factories\/([^/]+)\/(bind|verify|events)$/,
    );
    const { serviceEmail } = await import(
      "../../src/server/factory-runtime/service-identity.ts"
    );
    assert.equal(
      init.headers.authorization,
      "Bearer " + serviceEmail(id, "fh"),
    );
    const body = JSON.parse(init.body);
    const key = init.headers["idempotency-key"];
    if (action === "events") {
      assert.equal(key, body.event_id);
      const replay = mock.events.find((event) => event.event_id === key);
      if (replay) assert.deepEqual(replay, body);
      mock.events.push(body);
      if (mock.respond) return mock.respond(body);
      if (mock.loseAck) throw new Error("ack lost");
      return Response.json({
        data: {
          eventId: key,
          status: replay ? "IDEMPOTENT_REPLAY" : "APPLIED",
          factoryOrderId: body.hub_order_id,
        },
      });
    }
    assert.equal(key, body.jobId + ":CONFIGURING_SALES_HUB");
    const probe = await mock.receive(id, "probe", body);
    assert.equal(probe.status, 200);
    const live = await probe.json();
    assert.equal(live.code, body.factoryCode);
    if (action === "bind") assert.equal(live.running, true);
    return Response.json(
      {
        factoryId: mock.wrong ? randomUUID() : id,
        factoryCode: body.factoryCode,
        connectionId: body.jobId,
        caller: serviceEmail(id, "hf"),
        origin: platform,
        key,
        attempt: body.attempt,
        ready: mock.approved,
      },
      { status: mock.approved ? 200 : 202 },
    );
  });
  return mock;
}

export async function exerciseServices({
  external,
  run,
  enqueue,
  state,
  query,
  token,
  record,
  claim,
  withProvisioningTransaction,
}) {
  const { serviceEmail } = await import(
    "../../src/server/factory-runtime/service-identity.ts"
  );
  const { receiveHub } = await import(
    "../../src/server/factory-runtime/hub-inbound.ts"
  );
  const { connectFactoryHub } = await import(
    "../../src/server/platform-admin/provisioning/factory-services.ts"
  );
  const { verifySpace } = await import(
    "../../src/server/factory-runtime/storage.ts"
  );
  const { GET, PUT } = await import(
    "../../app/api/factories/[factoryId]/files/[objectId]/route.ts"
  );
  Object.assign(process.env, {
    FACTORY_SERVICES_ENABLED: "true",
    FACTORY_PLATFORM_ORIGIN: platform,
    FACTORY_SALES_HUB_ORIGIN: hub,
    FACTORY_PRIVATE_BUCKET: bucket,
    FACTORY_STORAGE_PROJECT_NUMBER: project,
    FACTORY_HUB_CALLER_PROJECT: "hub-project",
    FACTORY_EVENT_CALLER_PROJECT: "factory-project",
  });
  const receive = (external.receive = (id, action, body, caller = id) =>
    receiveHub(
      new Request(platform, {
        method: "POST",
        headers: {
          authorization: "Bearer " + serviceEmail(caller, "hf"),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      id,
      action,
    ));
  const { jobId, factory: a } = await enqueue();
  external.unsafe = true;
  assert.equal((await run()).status, "BLOCKED");
  assert.equal((await state(jobId)).attempt, 0);
  external.unsafe = false;
  const origins = ["FACTORY_PLATFORM_ORIGIN", "FACTORY_SALES_HUB_ORIGIN",
    "FACTORY_HUB_CALLER_PROJECT", "FACTORY_EVENT_CALLER_PROJECT"];
  const saved = origins.map(key => process.env[key]);
  for (const key of origins) delete process.env[key];
  const activated = await run();
  assert.equal(activated.status, "COMPLETED");
  assert.equal((await state(jobId)).factory_status, "ACTIVE");
  const ref = (await state(jobId)).secret_reference;
  assert.ok(ref);
  const { resolveFactoryLogin } = await import("../../src/server/factory-runtime/routing.ts");
  const login = () => resolveFactoryLogin(a.code, {
    uid: record.uid, email: record.email, email_verified: true,
  });
  const offline = await login();
  assert.equal(offline.factory.id, a.id);
  assert.ok(offline.user.modules.includes("dashboard"));
  assert.ok(offline.user.modules.includes("product_production_orders_v1"));
  for (const key of ["production_orders","delivery_orders","invoices","products"])
    assert.ok(!offline.user.modules.includes(key));
  origins.forEach((key, i) => { process.env[key] = saved[i]; });
  const hubStatus = async () => (await query("SELECT hub_status FROM platform_admin.factory_provisioning_jobs WHERE id=$1",[jobId])).rows[0].hub_status;
  assert.equal(await hubStatus(), "DISCONNECTED");
  assert.equal((await receive(a.id,"outbox:deliver",{})).status, 403);
  await assert.rejects(connectFactoryHub(randomUUID(),jobId),/HUB_FACTORY_NOT_ACTIVE/);
  const lease = randomUUID();
  const link = (action, pin=null) => withProvisioningTransaction(
    c => c.query("SELECT platform_admin.factory_hub_link($1,$2,$3,$4,$5)",[jobId,a.id,lease,action,pin]),"write");
  await link("CLAIM");
  assert.equal((await receive(a.id,"probe",{jobId,attempt:1})).status,403);
  await assert.rejects(connectFactoryHub(a.id,jobId),/HUB_LINK_BUSY/);
  await assert.rejects(link("CONNECTED","123456:654321"),/INVALID_HUB_TRANSITION/);
  await query("UPDATE platform_admin.factory_provisioning_jobs SET hub_lease_until=now()-interval '1 second' WHERE id=$1",[jobId]);
  assert.equal(await connectFactoryHub(a.id,jobId), "WAITING_APPROVAL");
  await assert.rejects(link("FAILED"),/HUB_FENCE_REJECTED/);
  assert.equal(await hubStatus(), "WAITING_APPROVAL");
  assert.equal(await claim(), null);
  assert.equal((await receive(a.id,"products:upsert",{})).status,403);
  assert.equal((await receive(a.id,"probe",{jobId,attempt:1})).status,403);
  assert.equal(await connectFactoryHub(a.id,jobId), "WAITING_APPROVAL");
  assert.equal((await run()).status, "IDLE");
  assert.equal((await state(jobId)).attempt, 1);
  assert.equal((await state(jobId)).secret_reference, ref);
  external.approved = true;
  assert.equal(await connectFactoryHub(a.id,jobId), "CONNECTED");
  assert.equal(await connectFactoryHub(a.id,jobId), "CONNECTED");
  assert.equal(await hubStatus(), "CONNECTED");
  assert.equal((await state(jobId)).secret_reference, ref);
  assert.equal((await state(jobId)).attempt, 1);
  assert.equal((await query("SELECT count(*)::int AS n FROM platform_admin.factory_audit_logs WHERE factory_id=$1 AND action='FACTORY_HUB_CONNECTED'",[a.id])).rows[0].n,1);
  assert.ok((await login()).user.modules.includes("production_orders"));
  await verifySpace(a.id, jobId, true);
  await assert.rejects(verifySpace(a.id, randomUUID(), true), /CONFLICT/);
  const second = await enqueue(), b = second.factory;
  assert.equal((await run()).status, "COMPLETED");
  assert.equal((await receive(b.id,"outbox:deliver",{})).status,403);
  assert.equal(await connectFactoryHub(b.id,second.jobId),"CONNECTED");
  const objectId = randomUUID();
  const file = (id, data, path = objectId) =>
    (data ? PUT : GET)(
      new Request(platform, {
        method: data ? "PUT" : "GET",
        headers: {
          authorization: "Bearer " + token,
          "content-type": "application/octet-stream",
        },
        body: data,
      }),
      { params: Promise.resolve({ factoryId: id, objectId: path }) },
    );
  assert.equal((await file(a.id, "first")).status, 201);
  assert.equal((await file(a.id, "changed")).status, 409);
  assert.equal((await file(b.id)).status, 404);
  assert.equal((await file(b.id, "second")).status, 201);
  assert.equal(await (await file(a.id)).text(), "first");
  assert.equal(await (await file(b.id)).text(), "second");
  assert.equal((await file(a.id, null, "../other")).status, 400);
  const uid = record.uid;
  record.uid = "outsider";
  assert.equal((await file(a.id)).status, 403);
  record.uid = uid;
  const now = new Date().toISOString();
  const company = randomUUID(),
    product = randomUUID();
  const item = {
    hubProductId: product,
    sourceCompanyId: company,
    sourceCompanyCode: "TEST",
    sourceFactoryId: a.id,
    factoryCode: a.code,
    productCode: "P-01",
    productName: "fixture",
    productType: "a",
    baseUnit: "kg",
    specification: null,
    hubStatus: "ACTIVE",
    hubRecordVersion: 1,
    sourceUpdatedAt: now,
  };
  assert.equal(
    (await receive(a.id, "products:upsert", item, b.id)).status,
    403,
  );
  assert.equal(
    (await receive(b.id, "products:upsert", { ...item, factoryCode: b.code }))
      .status,
    403,
  );
  assert.equal((await receive(a.id, "products:upsert", item)).status, 200);
  const wire = {
    contractVersion: "5",
    commandId: randomUUID(),
    commandType: "FACTORY_ORDER_UPSERT",
    idempotencyKey: randomUUID(),
    factory: { code: a.code },
    sourceCompany: { id: company, code: "TEST", nameSnapshot: "Test" },
    routeId: randomUUID(),
    order: {
      hubOrderId: randomUUID(),
      hubOrderNumber: "PDO-TEST",
      documentRevision: 1,
    },
    requestedAt: now,
    requestedBy: {
      hubUserId: randomUUID(),
      nameSnapshot: "test",
      emailSnapshot: "test@example.test",
    },
    correlationId: randomUUID(),
    payload: {
      orderDate: "2026-11-24",
      requestedProductionCompletionDate: "2026-11-25",
      scheduledPickupAt: "2026-11-25T12:00:00.000Z",
      customer: { code: "TEST", name: "Buyer", phone: null },
      recipient: { name: null, address: null, phone: null },
      driver: null,
      note: null,
      items: [
        {
          hubOrderLineId: randomUUID(),
          lineNo: 1,
          factoryProductId: null,
          hubProductId: product,
          sku: "P-01",
          productName: "fixture",
          productType: "a",
          unitName: "kg",
          quantity: 2,
          productionDepartment: null,
          lotNo: null,
          remark: null,
        },
      ],
    },
  };
  assert.equal(
    (await receive(b.id, "factory-orders:upsert", wire)).status,
    400,
  );
  for (const status of ["APPLIED", "IDEMPOTENT_REPLAY"])
    assert.equal(
      (await (await receive(a.id, "factory-orders:upsert", wire)).json())
        .status,
      status,
    );
  assert.equal(
    (
      await query(
        `SELECT id FROM "${buildFactoryDatabaseNames(b.id).schemaName}".hub_orders`,
      )
    ).rowCount,
    0,
  );
  const { activeFactory } = await import(
    "../../src/server/factory-runtime/admin.ts"
  );
  const { withRuntimeTransaction } = await import(
    "../../src/server/factory-runtime/membership.ts"
  );
  const { readHubOrders } = await import(
    "../../src/server/sales-hub/production.ts"
  );
  for (const [id, expected] of [
    [a.id, 1],
    [b.id, 0],
  ]) {
    const { ref, code } = await activeFactory(id);
    const snapshot = await withRuntimeTransaction(
      id,
      ref,
      "read",
      (client, schema) =>
        readHubOrders({
          client,
          schema,
          transactional: true,
          factoryCode: code,
        }),
    );
    assert.equal(snapshot.orders.length, expected);
    assert.equal(Object.keys(snapshot.history).length, expected);
    assert.equal(Object.keys(snapshot.versions).length, expected);
  }
  assert.equal(
    (await (await receive(a.id, "outbox:deliver", {})).json()).delivered,
    1,
  );
  assert.equal(external.events.length, 1);
  assert.equal(external.events[0].factory_code, a.code);
  assert.equal(external.events[0].source, "platform");
  const { sealFactorySession } = await import(
    "../../src/server/factory-runtime/session.ts"
  );
  const { changeFactoryOrder } = await import(
    "../../src/server/sales-hub/production.ts"
  );
  const { flushFactoryOutbox } = await import(
    "../../src/server/sales-hub/outbox.ts"
  );
  const oldKey = process.env.FACTORY_SESSION_KEY;
  process.env.FACTORY_SESSION_KEY = randomBytes(32).toString("hex");
  try {
    const session = sealFactorySession(a.id, token);
    const schema = buildFactoryDatabaseNames(a.id).schemaName;
    const snapshot = async () => {
      const { ref } = await activeFactory(a.id);
      return withRuntimeTransaction(a.id, ref, "read", (client, schema) =>
        readHubOrders({
          client,
          schema,
          transactional: true,
          factoryCode: a.code,
        }),
      );
    };
    const id = (await snapshot()).orders[0].id;
    const input = {
      id,
      expectedVersion: (await snapshot()).versions[id],
      status: "วัตถุดิบพร้อม",
    };
    const key = randomUUID();
    const commit = (body = input, requestKey = key) =>
      changeFactoryOrder(session, a.id, requestKey, body);
    await assert.rejects(changeFactoryOrder(session, b.id, key, input), {
      status: 403,
    });
    await assert.rejects(
      changeFactoryOrder(sealFactorySession(b.id, token), b.id, key, input),
      { status: 404 },
    );
    await assert.rejects(commit({ ...input, actor: "other" }), { status: 400 });
    await assert.rejects(commit(input, null), { status: 400 });
    await assert.rejects(commit({ ...input, status: "โรงงานอนุมัติ" }), {
      status: 422,
    });
    await assert.rejects(
      commit({ ...input, status: "วัตถุดิบไม่พร้อม", reason: "a".repeat(501) }),
      { status: 400 },
    );
    await query(
      `INSERT INTO "${schema}".app_role_modules SELECT id,'production_orders' FROM "${schema}".app_roles WHERE code='factory_user'`,
    );
    await query(
      `UPDATE "${schema}".app_user_roles SET role_id=(SELECT id FROM "${schema}".app_roles WHERE code='factory_user')`,
    );
    await assert.rejects(commit(), { status: 403 });
    await query(
      `UPDATE "${schema}".app_user_roles SET role_id=(SELECT id FROM "${schema}".app_roles WHERE code='factory_admin')`,
    );
    await query(
      `ALTER TABLE "${schema}".hub_commands ADD CONSTRAINT test_failure CHECK (acknowledgement->>'kind' IS DISTINCT FROM 'order-status')`,
    );
    await assert.rejects(commit(), { code: "23514" });
    assert.equal((await snapshot()).versions[id], input.expectedVersion);
    assert.equal((await snapshot()).history[id].length, 1);
    await query(
      `ALTER TABLE "${schema}".hub_commands DROP CONSTRAINT test_failure`,
    );
    const results = await Promise.all([commit(), commit()]);
    assert.equal(results[0].eventId, results[1].eventId);
    assert.equal(results.filter((r) => r.replay).length, 1);
    await assert.rejects(commit({ ...input, status: "โรงงานอนุมัติ" }), {
      status: 409,
    });
    await assert.rejects(commit(input, randomUUID()), { status: 409 });
    for (const status of ["โรงงานอนุมัติ", "กำลังผลิต"]) {
      await commit(
        { id, expectedVersion: (await snapshot()).versions[id], status },
        randomUUID(),
      );
    }
    assert.equal((await commit()).replay, true);
    assert.equal((await snapshot()).history[id].length, 4);
    assert.equal((await snapshot()).delivery[id], "PENDING");
    external.loseAck = true;
    assert.equal((await flushFactoryOutbox(a.id, id)).delivered, 0);
    external.loseAck = false;
    assert.equal(external.events.length, 2);
    assert.equal(external.events[1].causation_id, key);
    assert.equal(external.events[1].actor_id, record.email);
    await query(
      `UPDATE "${schema}".hub_events SET available_at=now() WHERE state='PENDING'`,
    );
    await Promise.all([
      flushFactoryOutbox(a.id, id),
      flushFactoryOutbox(a.id, id),
    ]);
    assert.deepEqual(
      external.events.map((e) => e.event_type),
      [
        "FACTORY_ORDER_RECEIVED",
        "MATERIAL_READY",
        "MATERIAL_READY",
        "FACTORY_ORDER_APPROVED",
        "PRODUCTION_STARTED",
      ],
    );
    assert.deepEqual(external.events[1], external.events[2]);
    assert.equal(new Set(external.events.map((e) => e.event_id)).size, 4);
    assert.equal((await snapshot()).delivery[id], "DELIVERED");
    assert.equal((await flushFactoryOutbox(a.id, id)).delivered, 0);
    const nextOrder = {
      ...wire,
      commandId: randomUUID(),
      idempotencyKey: randomUUID(),
      routeId: randomUUID(),
      order: {
        ...wire.order,
        hubOrderId: randomUUID(),
        hubOrderNumber: "PDO-2",
      },
    };
    const ack = await (
      await receive(a.id, "factory-orders:upsert", nextOrder)
    ).json();
    assert.equal(ack.status, "APPLIED");
    const secondId = ack.factoryOrderId;
    for (const status of ["วัตถุดิบไม่พร้อม", "โรงงานปฏิเสธ"]) {
      const body = {
        id: secondId,
        status,
        expectedVersion: (await snapshot()).versions[secondId],
      };
      await assert.rejects(commit(body, randomUUID()), { status: 422 });
      await commit({ ...body, reason: "วัสดุไม่เพียงพอ" }, randomUUID());
    }
    assert.equal((await flushFactoryOutbox(a.id, secondId)).delivered, 3);
    assert.deepEqual(
      external.events.slice(-2).map((e) => e.event_type),
      ["MATERIAL_NOT_READY", "FACTORY_ORDER_REJECTED"],
    );
    const { exerciseBusiness } = await import("./business-runtime.mjs");
    await exerciseBusiness({a,b,session,otherSession:sealFactorySession(b.id,token),query,schema,id,wire,external});
    const { exerciseOutbox } = await import("./outbox-recovery.mjs");
    await exerciseOutbox({
      a, b, schema, receive, query, session, otherSession: sealFactorySession(b.id, token),
      external, wire, commit, snapshot,
    });
    if (process.env.SALES_HUB_CHECKOUT) {
      const { createJiti } = await import("jiti");
      const { resolve } = await import("node:path");
      const { parsePlatformEvent, validateFactoryEventIdempotencyKey } =
        await createJiti(import.meta.url, { fsCache: false }).import(
          resolve(
            process.env.SALES_HUB_CHECKOUT,
            "src/server/factory-events/validation.ts",
          ),
        );
      const jiti=createJiti(import.meta.url,{fsCache:false});
      const {parseInvoiceEvent}=await jiti.import(resolve(process.env.SALES_HUB_CHECKOUT,"src/server/invoices/validation.ts"));
      const {parseDeliveryEvent}=await jiti.import(resolve(process.env.SALES_HUB_CHECKOUT,"src/server/delivery-orders/events-validation.ts"));
      for (const event of external.events) {
        const parse=event.aggregate_type==="DELIVERY_ORDER"?parseDeliveryEvent:event.aggregate_type==="INVOICE"?parseInvoiceEvent:parsePlatformEvent;
        const parsed = parse(event, a.code);
        if(parse!==parsePlatformEvent)assert.throws(()=>parse(event));
        validateFactoryEventIdempotencyKey(event.event_id, parsed.eventId);
        assert.equal(parsed.eventType, event.event_type);
        assert.throws(() => parse(event, b.code));
      }
    }
  } finally {
    if (oldKey === undefined) delete process.env.FACTORY_SESSION_KEY;
    else process.env.FACTORY_SESSION_KEY = oldKey;
  }
  external.wrong = true;
  const wrong = await enqueue();
  assert.equal((await run()).status, "COMPLETED");
  await assert.rejects(connectFactoryHub(wrong.factory.id,wrong.jobId), /INVALID_HUB_BINDING/);
  assert.equal((await state(wrong.jobId)).factory_status, "ACTIVE");
  assert.equal((await receive(wrong.factory.id,"outbox:deliver",{})).status,403);
}
