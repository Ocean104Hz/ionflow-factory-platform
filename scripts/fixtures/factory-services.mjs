import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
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
      mock.events.push(body);
      return Response.json({
        data: {
          eventId: key,
          status: "APPLIED",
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
}) {
  const { serviceEmail } = await import(
    "../../src/server/factory-runtime/service-identity.ts"
  );
  const { receiveHub } = await import(
    "../../src/server/factory-runtime/hub-inbound.ts"
  );
  const { resumeApprovedFactory } = await import(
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
  const wait = await run();
  assert.equal(wait.errorCode, "HUB_APPROVAL_REQUIRED");
  assert.equal(await claim(), null);
  await assert.rejects(resumeApprovedFactory(jobId), /HUB_APPROVAL_REQUIRED/);
  assert.equal((await run()).status, "IDLE");
  assert.equal((await state(jobId)).attempt, 1);
  assert.equal((await state(jobId)).secret_reference, null);
  external.approved = true;
  assert.equal((await run()).status, "COMPLETED");
  assert.equal(await resumeApprovedFactory(jobId), false);
  await verifySpace(a.id, jobId, true);
  await assert.rejects(verifySpace(a.id, randomUUID(), true), /CONFLICT/);
  const b = (await enqueue()).factory;
  assert.equal((await run()).status, "COMPLETED");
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
  assert.equal(
    (await (await receive(a.id, "outbox:deliver", {})).json()).delivered,
    1,
  );
  assert.equal(external.events.length, 1);
  assert.equal(external.events[0].factory_code, a.code);
  assert.equal(external.events[0].source, "platform");
  external.wrong = true;
  const wrong = await enqueue();
  assert.equal((await run()).status, "FAILED");
  assert.equal((await state(wrong.jobId)).secret_reference, null);
}
