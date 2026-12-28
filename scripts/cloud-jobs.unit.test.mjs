import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import test from "node:test";
import { jobTarget } from "../src/server/platform-admin/provisioning/job-pools.ts";
import { runProvisioningWorker } from "../src/server/platform-admin/provisioning/provisioning-worker.ts";
import { rotateRuntime } from "../src/server/platform-admin/provisioning/rotate-runtime.ts";

const hub = process.env.SALES_HUB_CHECKOUT;
const read = (file) => readFileSync(file, "utf8");
function inspect(root, name) {
  const base = resolve(root, "deploy/jobs/" + name);
  const job = JSON.parse(read(base + ".job.json")),
    scheduler = JSON.parse(read(base + ".scheduler.json"));
  const { template: task, parallelism, taskCount } = job.template;
  assert.equal(taskCount, 1);
  assert.equal(parallelism, 1);
  assert.equal(task.maxRetries, 0);
  const [container] = task.containers;
  assert.match(container.image, /@sha256:/);
  const env = Object.fromEntries(
    container.env.map((item) => [item.name, item.value]),
  );
  assert.equal(container.env.length, Object.keys(env).length);
  assert.equal(env.FACTORY_SERVICES_ENABLED, "false");
  for (const entry of container.env) {
    if (/PASSWORD|DATABASE_URL/.test(entry.name)) {
      assert.equal(entry.value, undefined);
      assert.match(
        entry.valueSource.secretKeyRef.version,
        /^__[A-Z_]+_VERSION__$/,
      );
    }
    assert.doesNotMatch(
      entry.name,
      /BOOTSTRAP|GOOGLE_APPLICATION_CREDENTIALS|PLATFORM_DB_PASSWORD/,
    );
  }
  assert.equal(
    scheduler.httpTarget.uri,
    "https://run.googleapis.com/v2/" + job.name + ":run",
  );
  assert.equal(scheduler.httpTarget.httpMethod, "POST");
  assert.notEqual(
    scheduler.httpTarget.oauthToken.serviceAccountEmail,
    task.serviceAccount,
  );
  assert.deepEqual(
    JSON.parse(Buffer.from(scheduler.httpTarget.body, "base64").toString()),
    {},
  );
  assert.equal(scheduler.schedule, "* * * * *");
  assert.equal(scheduler.retryConfig.retryCount, 0);
  const docker = read(resolve(root, "Dockerfile." + name));
  assert.match(docker, /USER node/);
  assert.doesNotMatch(docker, /COPY \. \.|npm run build|ARG .*PASSWORD/);
  return { env, task, docker };
}

test("job socket and separate logins, 600s task fits 720s lease, template gate closed", () => {
  const { env, task, docker } = inspect(".", "provisioning");
  assert.equal(env.FACTORY_PROVISIONING_ENABLED, "false");
  assert.equal(task.timeout, "600s");
  assert.match(
    read("migrations/platform/0008_factory_cloud_operations.up.sql"),
    /interval '12 minutes'/,
  );
  assert.match(docker, /migrations\/factory-template/);
  assert.match(docker, /scripts\/run-provisioning.mjs/);
  const manifest = JSON.parse(
    read("migrations/factory-template/manifest.json"),
  );
  assert.equal(manifest.executable, false);
  assert.equal(manifest.status, "REVIEW_REQUIRED");
  assert.equal(manifest.migrations.length, 38);
  const config = {
    ...env,
    CLOUD_RUN_JOB: "test",
    FACTORY_PROVISIONING_ENABLED: "true",
  };
  const worker = jobTarget("worker", config),
    provisioner = jobTarget("provisioner", config);
  assert.notEqual(worker.user, provisioner.user);
  assert.equal(
    worker.host,
    "/cloudsql/" + task.volumes[0].cloudSqlInstance.instances[0],
  );
  assert.equal(provisioner.host, worker.host);
});

test("disabled or web environments cannot reach provisioning or rotation", async () => {
  const before = process.env;
  try {
    for (const overrides of [
      { FACTORY_SERVICES_ENABLED: "false" },
      { FACTORY_PROVISIONING_ENABLED: "false" },
      { K_SERVICE: "web" },
    ]) {
      process.env = {
        FACTORY_PROVISIONING_ENABLED: "true",
        FACTORY_SERVICES_ENABLED: "true",
        ...overrides,
      };
      assert.deepEqual(await runProvisioningWorker(), {
        status: "BLOCKED",
        errorCode: "PROVISIONING_DISABLED",
      });
      await assert.rejects(
        rotateRuntime("invalid", "1"),
        /CLOUD_AUTOMATION_DISABLED/,
      );
    }
  } finally {
    process.env = before;
  }
});

test("outbox template supplies the full Hub environment including opt-in dispatch and receipt gates", async (t) => {
  if (!hub) return t.skip("Needs SALES_HUB_CHECKOUT");
  const { env, docker, task } = inspect(hub, "outbox");
  assert.equal(task.timeout, "900s");
  assert.equal(env.HUB_FACTORY_DISPATCH_ENABLED, "false");
  assert.equal(env.HUB_FACTORY_EVENT_RECEIPT_ENABLED, "false");
  assert.match(docker, /npm run db:generate/);
  assert.match(docker, /scripts\/recover-platform-outbox.ts/);
  const { parseServerEnvironment } = await import(
    pathToFileURL(resolve(hub, "src/server/env.ts")).href
  );
  const values = {};
  for (const [key, value] of Object.entries(env)) {
    if (key === "DATABASE_URL") values[key] = "postgresql://localhost/test";
    else if (value.startsWith("__")) {
      values[key] = /EMAIL$/.test(key)
        ? "fixture@fixture-project.iam.gserviceaccount.com"
        : /URL$/.test(key)
          ? "https://fixture.example.test/handler"
          : /ORIGIN$|AUDIENCE$/.test(key)
            ? "https://fixture.example.test"
            : /MAX_ATTEMPTS|BATCH_SIZE/.test(key)
              ? "3"
              : /TIMEOUT_MS/.test(key)
                ? "5000"
                : /SECONDS/.test(key)
                  ? "120"
                  : "fixture";
    } else values[key] = value;
  }
  values.APP_ENV = "staging";
  assert.equal(
    parseServerEnvironment(values).hubFactoryDispatch.enabled,
    false,
  );
  const enabled = parseServerEnvironment({
    ...values,
    HUB_FACTORY_DISPATCH_ENABLED: "true",
    HUB_FACTORY_EVENT_RECEIPT_ENABLED: "true",
  });
  assert.equal(enabled.hubFactoryDispatch.enabled, true);
  assert.equal(enabled.hubFactoryEventReceipt.enabled, true);
});
