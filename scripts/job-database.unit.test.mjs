import assert from "node:assert/strict";
import test from "node:test";
import {
  jobTarget,
  roles,
} from "../src/server/platform-admin/provisioning/job-pools.ts";

const instance = "ionflow-data-prod:asia-southeast3:ionflow-central-postgres";
for (const [kind, prefix] of [
  ["worker", "PROVISIONING_DB_"],
  ["provisioner", "SCHEMA_PROVISIONER_DB_"],
]) {
  test(kind + " accepts only its job login, proxy or Cloud Run socket", () => {
    const user = roles[kind] + "_login";
    const local = {
      FACTORY_PROVISIONING_ENABLED: "true",
      [prefix + "HOST"]: "127.0.0.1",
      [prefix + "PORT"]: "5433",
      [prefix + "INSTANCE_CONNECTION_NAME"]: instance,
      [prefix + "NAME"]: "production",
      [prefix + "USER"]: user,
    };
    const job = {
      ...local,
      CLOUD_RUN_JOB: "test-job",
      [prefix + "HOST"]: "/cloudsql/" + instance,
      [prefix + "PORT"]: "5432",
    };
    assert.deepEqual(jobTarget(kind, local), {
      host: "127.0.0.1",
      port: 5433,
      user,
      database: "production",
    });
    assert.deepEqual(jobTarget(kind, job), {
      host: "/cloudsql/" + instance,
      port: 5432,
      user,
      database: "production",
    });
    for (const invalid of [
      { ...local, FACTORY_PROVISIONING_ENABLED: "false" },
      { ...job, K_SERVICE: "web" },
      { ...job, CLOUD_RUN_JOB: undefined },
      { ...local, CLOUD_RUN_JOB: "test-job" },
      { ...local, [prefix + "NAME"]: "other" },
      { ...job, [prefix + "INSTANCE_CONNECTION_NAME"]: "other" },
      { ...job, [prefix + "PORT"]: "5433" },
      { ...local, [prefix + "HOST"]: "localhost" },
      ...[
        roles[kind],
        "platform_admin_app",
        "platform_bootstrap_admin",
        roles[kind === "worker" ? "provisioner" : "worker"] + "_login",
      ].map((name) => ({ ...local, [prefix + "USER"]: name })),
    ])
      assert.throws(
        () => jobTarget(kind, invalid),
        /PROVISIONING_DISABLED|INVALID_PROVISIONING_TARGET/,
      );
  });
}
