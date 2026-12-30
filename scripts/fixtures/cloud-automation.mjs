import assert from "node:assert/strict";

export async function exerciseAutomation({
  run,
  resources,
  external,
  query,
  due,
  enqueue,
  state,
  requestAdmin,
  claim,
  expire,
  withProvisioningTransaction,
  loseRotation,
}) {
  const { rotateRuntime } = await import(
    "../../src/server/platform-admin/provisioning/rotate-runtime.ts"
  );
  const { validRuntimeReference, runtimeSecretName } = await import(
    "../../src/server/factory-runtime/secret.ts"
  );
  const { serviceEmail } = await import(
    "../../src/server/factory-runtime/service-identity.ts"
  );
  const { receiveHub } = await import(
    "../../src/server/factory-runtime/hub-inbound.ts"
  );
  const { connectFactoryHub } = await import(
    "../../src/server/platform-admin/provisioning/factory-services.ts"
  );
  Object.assign(process.env, {
    FACTORY_PLATFORM_ORIGIN: "https://factory.example.test",
    FACTORY_SALES_HUB_ORIGIN: "https://sales.example.test",
    FACTORY_PRIVATE_BUCKET: "private-factory-fixture",
    FACTORY_STORAGE_PROJECT_NUMBER: "123456789012",
  });
  external.receive = (id, action, body) =>
    receiveHub(
      new Request(process.env.FACTORY_PLATFORM_ORIGIN, {
        method: "POST",
        headers: {
          authorization: "Bearer " + serviceEmail(id, "hf"),
          "content-type": "application/json",
        },
        body: JSON.stringify(body),
      }),
      id,
      action,
    );
  external.wrong = false;
  external.approved = true;
  const first = await enqueue();
  const id = first.factory.id;
  const adds = resources.adds,
    creates = resources.creates,
    accounts = resources.accounts.size;
  process.env.FACTORY_SERVICES_ENABLED = "false";
  assert.equal((await run()).status, "BLOCKED");
  assert.equal((await state(first.jobId)).attempt, 0);
  process.env.FACTORY_SERVICES_ENABLED = "true";
  resources.dropCreate = true;
  assert.equal((await run()).status, "RETRY_SCHEDULED");
  assert.equal(resources.creates, creates + 1);
  assert.equal(resources.adds, adds);
  await due(first.jobId);
  resources.dropVersion = true;
  assert.equal((await run()).status, "RETRY_SCHEDULED");
  assert.equal((await state(first.jobId)).secret_reference, null);
  await due(first.jobId);
  assert.equal((await run()).status, "COMPLETED");
  assert.equal(resources.creates, creates + 1);
  assert.equal(resources.adds, adds + 1);
  assert.equal(resources.accounts.size, accounts);
  assert.equal(await connectFactoryHub(first.factory.id, first.jobId), "CONNECTED");
  assert.equal(resources.accounts.size, accounts + 2);
  const ref = (await state(first.jobId)).secret_reference;
  assert.ok(validRuntimeReference(id, ref));
  for (const v of ["0", "latest", "01", "-1", "1/other", "1?x=2"])
    assert.equal(
      validRuntimeReference(id, runtimeSecretName(id) + "/versions/" + v),
      false,
    );
  const second = await enqueue();
  external.approved = false;
  resources.dropAccount = true;
  assert.equal((await run()).status, "COMPLETED");
  const reconnect = () => connectFactoryHub(second.factory.id, second.jobId);
  await assert.rejects(reconnect(), /INTEGRATION_UNAVAILABLE/);
  assert.equal(await reconnect(), "WAITING_APPROVAL");
  assert.equal(resources.accounts.size, accounts + 4);
  assert.equal((await state(second.jobId)).factory_status, "ACTIVE");
  const secondRef = (await state(second.jobId)).secret_reference;
  assert.ok(secondRef);
  external.approved = true;
  const account = resources.accounts.get(serviceEmail(second.factory.id, "hf"));
  account.uniqueId = "999999999999";
  await assert.rejects(reconnect(), /CLOUD_IDENTITY_CONFLICT/);
  assert.equal((await state(second.jobId)).secret_reference, secondRef);
  assert.equal((await external.receive(second.factory.id,"outbox:deliver",{})).status,403);
  assert.equal(resources.accounts.size, accounts + 4);
  await assert.rejects(rotateRuntime(id, "1"), /ROTATION_NOT_SUSPENDED/);
  const change = async (suspended) => {
    const updated = (
      await query(
        "SELECT updated_at FROM platform_admin.factories WHERE id=$1",
        [id],
      )
    ).rows[0].updated_at;
    await query("SET ROLE platform_admin_app");
    try {
      const result = await query(
        "SELECT platform_admin.set_factory_suspended($1,'test-admin',$2,$3) AS ok",
        [id, suspended, updated],
      );
      assert.equal(result.rows[0].ok, true);
    } finally {
      await query("RESET ROLE");
    }
  };
  await change(true);
  await assert.rejects(rotateRuntime(id, "2"), /ROTATION_VERSION_CONFLICT/);
  const before = resources.adds;
  loseRotation();
  await assert.rejects(rotateRuntime(id, "1"), /JOB_COMMIT_UNCERTAIN/);
  assert.equal((await state(first.jobId)).secret_reference, ref);
  await assert.rejects(change(false), /ROTATION_PENDING/);
  assert.equal((await requestAdmin(id)).status, 403);
  assert.equal(await rotateRuntime(id, "1"), "ROTATED");
  assert.equal(await rotateRuntime(id, "1"), "ALREADY_ROTATED");
  assert.equal(resources.adds, before + 1);
  assert.equal(
    (await state(first.jobId)).secret_reference,
    runtimeSecretName(id) + "/versions/2",
  );
  await change(false);
  assert.equal((await requestAdmin(id)).status, 200);
  const hijacked = await enqueue();
  resources.containers.set(runtimeSecretName(hijacked.factory.id), {
    name: runtimeSecretName(hijacked.factory.id),
    labels: { ionflow_job: first.jobId, ionflow_factory: id },
    replication: { automatic: {} },
  });
  const total = resources.adds;
  assert.equal((await run()).status, "FAILED");
  assert.equal((await state(hijacked.jobId)).secret_reference, null);
  assert.equal(resources.adds, total);
  const revoked = await enqueue();
  external.approved = false;
  assert.equal((await run()).status, "COMPLETED");
  assert.equal(await connectFactoryHub(revoked.factory.id,revoked.jobId),"WAITING_APPROVAL");
  external.approved = true;
  resources.accounts.get(serviceEmail(revoked.factory.id, "fh")).disabled =
    true;
  await assert.rejects(connectFactoryHub(revoked.factory.id,revoked.jobId),/CLOUD_IDENTITY_CONFLICT/);
  assert.equal((await state(revoked.jobId)).factory_status,"ACTIVE");
  const third = await enqueue();
  const job = await claim();
  assert.equal(job.id, third.jobId);
  const renew = (attempt) =>
    withProvisioningTransaction(
      async (client) =>
        (
          await client.query(
            "SELECT platform_admin.heartbeat_factory_job($1,$2,$3,$4) AS ok",
            [job.id, job.factoryId, attempt, job.step],
          )
        ).rows[0].ok,
      "write",
    );
  assert.equal(await renew(job.attempt + 1), false);
  assert.equal(await renew(job.attempt), true);
  const validUntil = (await state(job.id)).lease_until;
  assert.ok(validUntil);
  await expire(job.id);
  assert.equal(await renew(job.attempt), false);
  assert.equal((await run()).status, "COMPLETED");
  await query("SET ROLE platform_admin_app");
  try {
    await assert.rejects(
      query("SELECT * FROM platform_admin.factory_cloud_operations"),
      { code: "42501" },
    );
    await assert.rejects(
      query("SELECT platform_admin.cloud_operation($1,$2,1,'','READ',NULL)", [
        job.id,
        job.factoryId,
      ]),
      { code: "42501" },
    );
  } finally {
    await query("RESET ROLE");
  }
}
