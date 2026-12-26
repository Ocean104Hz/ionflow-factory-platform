import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  scratchDatabase,
  templateSnapshot,
} from "./fixtures/factory-postgres.mjs";
import { installTestIdentities } from "./fixtures/job-identities.mjs";
import { roles } from "../src/server/platform-admin/provisioning/job-pools.ts";
import { buildFactoryDatabaseNames } from "../src/server/platform-admin/provisioning/factory-naming.ts";
import { extractMigrationBody } from "../src/server/platform-admin/provisioning/migration-runner.ts";

test("worker with real executor and isolated registry", async (t) => {
  if (!process.env.PG18_BIN)
    return t.skip("Set PG18_BIN for disposable PostgreSQL");
  assert.equal(typeof t.mock.module, "function");
  const files = templateSnapshot();
  const connect = await scratchDatabase(t);
  const admin = await connect();
  const query = (sql, args) => admin.query(sql, args);
  const identities = await installTestIdentities(admin, connect).catch(
    async (e) => {
      await admin.end();
      throw e;
    },
  );
  const registry = identities.worker(),
    db = identities.provisioner();
  const previous = process.env.FACTORY_PROVISIONING_ENABLED;
  try {
    let migrations = 0,
      fault,
      dbWrites = 0;
    const dir = "../src/server/platform-admin/";
    const base = dir + "provisioning/";
    // Substitute only database targets and approval of the exact test snapshot.
    // Keep the real job identity checks, executor, SQL and registry transitions.
    t.mock.module(base + "job-pools.ts", {
      exports: {
        roles,
        closeJobPool: assert.fail,
        getJobPool(kind) {
          return {
            async connect() {
              const client = await (
                kind === "worker" ? registry : db
              ).connect();
              let action;
              return {
                on: client.on.bind(client),
                removeListener: client.removeListener.bind(client),
                release: client.release.bind(client),
                async query(sql, params) {
                  if (sql.includes("FROM platform_admin.claim_factory_job()"))
                    action = "CLAIM";
                  if (
                    sql.includes(
                      "SELECT platform_admin.transition_factory_job(",
                    )
                  )
                    action = sql.includes("'COMPLETE'")
                      ? "COMPLETE"
                      : params[4];
                  if (sql.includes("CREATE ROLE")) dbWrites++;
                  if (
                    sql.includes("INSERT INTO") &&
                    sql.includes("_platform_migrations")
                  )
                    migrations++;
                  if (sql === "COMMIT" && fault && fault.action === action) {
                    const after = fault.after;
                    fault = undefined;
                    await client.query(after ? "COMMIT" : "ROLLBACK");
                    throw new Error("connection lost");
                  }
                  return client.query(sql, params);
                },
              };
            },
          };
        },
      },
    });
    t.mock.module(base + "migration-runner.ts", {
      exports: {
        prepareFactoryMigrations(id) {
          const n = buildFactoryDatabaseNames(id);
          return files.map(({ file, checksum, sql }) => ({
            file,
            checksum,
            sql: extractMigrationBody(
              sql
                .replaceAll("__FACTORY_SCHEMA__", n.schemaName)
                .replaceAll("__FACTORY_OWNER__", n.ownerRole)
                .replaceAll("__FACTORY_APP__", n.appRole),
            ),
          }));
        },
      },
    });
    t.mock.module(dir + "database.ts", {
      exports: {
        withPlatformTransaction: async (callback) => {
          await query("BEGIN; SET LOCAL ROLE platform_admin_app");
          try {
            const result = await callback(admin);
            await query("COMMIT");
            return result;
          } catch (error) {
            await query("ROLLBACK");
            throw error;
          }
        },
      },
    });
    const { createFactory } = await import(dir + "factory-repository.ts");
    const { runProvisioningWorker: run, RetryableProvisioningError } =
      await import(base + "provisioning-worker.ts");
    const { claimNextProvisioningJob: claim, transitionJob: transition } =
      await import(base + "provisioning-repository.ts");
    const { withProvisioningTransaction } = await import(
      base + "provisioning-database.ts"
    );
    await query(
      "INSERT INTO platform_admin.platform_admins VALUES ('test-admin',true),('suspended',true)",
    );
    const enqueue = (uid = "test-admin") =>
      createFactory(
        {
          code: "F-" + randomUUID().slice(0, 10).toUpperCase(),
          name: "Fixture",
          adminEmail: "admin@example.test",
          company: null,
          location: null,
        },
        uid,
      );
    const state = async (id) =>
      (
        await query(
          `SELECT j.*, f.status AS factory_status, c.secret_reference
      FROM platform_admin.factory_provisioning_jobs j JOIN platform_admin.factories f ON f.id=j.factory_id
      LEFT JOIN platform_admin.factory_database_configs c ON c.factory_id=f.id WHERE j.id=$1`,
          [id],
        )
      ).rows[0];
    const expire = (id) =>
      query(
        "UPDATE platform_admin.factory_provisioning_jobs SET lease_until=now()-interval '1 second' WHERE id=$1",
        [id],
      );
    const due = (id) =>
      query(
        "UPDATE platform_admin.factory_provisioning_jobs SET retry_after=now()-interval '1 second' WHERE id=$1",
        [id],
      );
    const calls = [];
    const evidence = async (job) => ({ factoryId: job.factoryId, ready: true });
    // External dependencies are test doubles only, never shipped as implementations.
    const services = {
      assertReady: async () => {},
      ensureAccess: async (op) => calls.push(op),
      ensureStorage: async (op) => calls.push(op),
      ensureSalesHub: async (op) => calls.push(op),
      verifyAccess: async (job) => ({
        ...(await evidence(job)),
        adminUid: "test-user",
        secretReference:
          "projects/test/secrets/db-" + job.factoryId + "/versions/1",
      }),
      verifyStorage: evidence,
      verifySalesHub: evidence,
    };
    process.env.FACTORY_PROVISIONING_ENABLED = "false";
    assert.equal((await run(services)).errorCode, "PROVISIONING_DISABLED");
    // The isolated node:test process has no route to the production pools.
    process.env.FACTORY_PROVISIONING_ENABLED = "true";

    await t.test(
      "unauthorized, incomplete and disabled requests cannot be claimed",
      async () => {
        await query(`WITH f AS (INSERT INTO platform_admin.factories(code,name) VALUES ('NO-AUDIT','Fixture') RETURNING id)
        INSERT INTO platform_admin.factory_provisioning_jobs(factory_id) SELECT id FROM f`);
        await enqueue("suspended");
        await query(
          "UPDATE platform_admin.platform_admins SET is_active=false WHERE firebase_uid='suspended'",
        );
        assert.equal((await run(services)).status, "IDLE");
        const { jobId } = await enqueue();
        assert.equal((await run()).status, "BLOCKED");
        assert.equal(
          (await run({ ...services, verifySalesHub: null })).status,
          "BLOCKED",
        );
        assert.equal((await state(jobId)).attempt, 0);
        await assert.rejects(
          withProvisioningTransaction(
            (client) =>
              client.query(
                "UPDATE platform_admin.factories SET status='ACTIVE'",
              ),
            "write",
          ),
          { code: "42501" },
        );
        await query("BEGIN");
        try {
          await query(
            "SELECT id FROM platform_admin.factory_provisioning_jobs WHERE id=$1 FOR UPDATE",
            [jobId],
          );
          assert.equal(await claim(), null);
        } finally {
          await query("ROLLBACK");
        }
        assert.equal(dbWrites, 0);
      },
    );
    await t.test(
      "parallel workers execute 38 migrations once, with one completion",
      async () => {
        const results = await Promise.all([run(services), run(services)]);
        assert.deepEqual(results.map((x) => x.status).sort(), [
          "COMPLETED",
          "IDLE",
        ]);
        const { jobId } = results.find((x) => x.status === "COMPLETED");
        assert.equal((await state(jobId)).factory_status, "ACTIVE");
        assert.equal(migrations, 38);
        assert.equal(dbWrites, 2);
        assert.deepEqual(
          calls.map((op) => op.step),
          [
            "CONFIGURING_ACCESS",
            "CONFIGURING_STORAGE",
            "CONFIGURING_SALES_HUB",
          ],
        );
        assert.equal((await run(services)).status, "IDLE");
      },
    );
    await t.test(
      "expired attempts, repeated steps and revoked authority cannot move a job",
      async () => {
        const { jobId } = await enqueue();
        const first = await claim();
        await assert.rejects(
          withProvisioningTransaction(
            (client) =>
              client.query(
                "SELECT platform_admin.transition_factory_job($1,$2,$3,$4,'COMPLETE',NULL,$5)",
                [
                  first.id,
                  first.factoryId,
                  first.attempt,
                  first.step,
                  "projects/test/secrets/wrong/versions/1",
                ],
              ),
            "write",
          ),
          /INVALID_JOB_TRANSITION/,
        );
        assert.equal(await claim(), null);
        await expire(jobId);
        await assert.rejects(
          transition(first, "ADVANCE"),
          /JOB_FENCE_REJECTED/,
        );
        const second = await claim();
        assert.equal(second.attempt, 2);
        await assert.rejects(
          transition(first, "FAIL", "STALE"),
          /JOB_FENCE_REJECTED/,
        );
        await query(
          "UPDATE platform_admin.platform_admins SET is_active=false WHERE firebase_uid='test-admin'",
        );
        await assert.rejects(
          transition(second, "ADVANCE"),
          /JOB_FENCE_REJECTED/,
        );
        await query(
          "UPDATE platform_admin.platform_admins SET is_active=true WHERE firebase_uid='test-admin'",
        );
        await transition(second, "ADVANCE");
        await assert.rejects(
          transition(second, "ADVANCE"),
          /JOB_FENCE_REJECTED/,
        );
        await expire(jobId);
        assert.equal((await claim()).attempt, 3);
        await expire(jobId);
        assert.equal((await run(services)).errorCode, "LEASE_EXHAUSTED");
        assert.equal((await state(jobId)).factory_status, "FAILED");
      },
    );
    await t.test(
      "resume only the incomplete integration with the same idempotency key",
      async () => {
        const { jobId } = await enqueue();
        const count = migrations;
        const storage = [];
        const retry = {
          ...services,
          ensureStorage: async (op) => {
            storage.push(op);
            if (storage.length === 1)
              throw new RetryableProvisioningError("sensitive details");
          },
        };
        assert.equal((await run(retry)).status, "RETRY_SCHEDULED");
        const pending = await state(jobId);
        assert.equal(pending.current_step, "CONFIGURING_STORAGE");
        assert.equal(pending.factory_status, "PROVISIONING");
        assert.equal(pending.error_code, "CONFIGURING_STORAGE_FAILED");
        assert.equal((await run(retry)).status, "IDLE");
        await due(jobId);
        assert.equal((await run(retry)).status, "COMPLETED");
        assert.equal(storage[0].idempotencyKey, storage[1].idempotencyKey);
        assert.equal(storage[1].attempt, 2);
        assert.equal(
          calls.filter(
            (op) => op.id === jobId && op.step === "CONFIGURING_ACCESS",
          ).length,
          1,
        );
        assert.equal(migrations - count, 38);
      },
    );
    await t.test(
      "lost claim and database checkpoint before registry commit recover by verification",
      async () => {
        const { jobId } = await enqueue();
        const count = migrations;
        fault = { action: "CLAIM", after: true };
        assert.equal((await run(services)).errorCode, "CLAIM_COMMIT_UNCERTAIN");
        await expire(jobId);
        fault = { action: "ADVANCE", after: false };
        assert.equal((await run(services)).status, "DEFERRED");
        assert.equal(
          (await state(jobId)).current_step,
          "PROVISIONING_DATABASE",
        );
        await expire(jobId);
        assert.equal((await run(services)).status, "COMPLETED");
        assert.equal(migrations - count, 38);
      },
    );
    await t.test(
      "transient retries stop after three attempts and never replay a committed database",
      async () => {
        const { jobId } = await enqueue();
        const count = migrations;
        const broken = {
          ...services,
          ensureAccess: async () => {
            throw new RetryableProvisioningError();
          },
        };
        for (const expected of [
          "RETRY_SCHEDULED",
          "RETRY_SCHEDULED",
          "FAILED",
        ]) {
          assert.equal((await run(broken)).status, expected);
          if (expected !== "FAILED") await due(jobId);
        }
        const job = await state(jobId);
        assert.equal(job.attempt, 3);
        assert.equal(job.secret_reference, null);
        assert.equal(job.factory_status, "FAILED");
        assert.equal(await claim(), null);
        assert.equal(migrations - count, 38);
      },
    );
    await t.test(
      "wrong factory evidence and raw secret cannot activate or insert config",
      async () => {
        for (const invalid of [
          {
            verifyStorage: async () => ({
              factoryId: randomUUID(),
              ready: true,
            }),
          },
          {
            verifyAccess: async (job) => ({
              ...(await evidence(job)),
              adminUid: "test",
              secretReference: "invalid",
            }),
          },
          {
            verifySalesHub: async (job) => ({
              factoryId: job.factoryId,
              ready: false,
            }),
          },
        ]) {
          const { jobId } = await enqueue();
          assert.equal(
            (await run({ ...services, ...invalid })).status,
            "FAILED",
          );
          const job = await state(jobId);
          assert.equal(job.factory_status, "FAILED");
          assert.equal(job.secret_reference, null);
        }
      },
    );
    await t.test(
      "completion acknowledgement loss is reconciled; uncommitted completion resumes VERIFYING",
      async () => {
        for (const after of [true, false]) {
          const { jobId } = await enqueue();
          fault = { action: "COMPLETE", after };
          const result = await run(services);
          assert.equal(result.status, after ? "COMPLETED" : "DEFERRED");
          if (!after) {
            const job = await state(jobId);
            assert.equal(job.current_step, "VERIFYING");
            assert.equal(job.secret_reference, null);
            assert.equal(job.factory_status, "PROVISIONING");
            await expire(jobId);
            assert.equal((await run(services)).status, "COMPLETED");
          }
          assert.equal((await state(jobId)).factory_status, "ACTIVE");
          assert.equal(
            (
              await query(
                "SELECT 1 FROM platform_admin.factory_audit_logs WHERE action='FACTORY_PROVISIONING_COMPLETED' AND details->>'jobId'=$1",
                [jobId],
              )
            ).rowCount,
            1,
          );
        }
      },
    );
  } finally {
    if (previous === undefined) delete process.env.FACTORY_PROVISIONING_ENABLED;
    else process.env.FACTORY_PROVISIONING_ENABLED = previous;
    await Promise.all([registry.end(), db.end(), admin.end()]);
  }
});
