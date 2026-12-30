import assert from "node:assert/strict";
import { randomUUID, randomBytes } from "node:crypto";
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
    const identity = {
      uid: "test-user",
      email: "admin@example.test",
      emailVerified: true,
      disabled: false,
    };
    let record = { ...identity },
      secretFault;
    const secrets = new Map();
    const token = "x".repeat(120);
    process.env.FACTORY_RUNTIME_SECRET_PROJECT_NUMBER = "123456789012";
    process.env.FIREBASE_PROJECT_ID = "ionflow-central-identity";
    delete process.env.FIREBASE_AUTH_EMULATOR_HOST;
    t.mock.module("firebase-admin/app", {
      exports: {
        getApps: () => [],
        getApp: assert.fail,
        applicationDefault: () => ({}),
        initializeApp: (options) => ({ options }),
      },
    });
    t.mock.module("firebase-admin/auth", {
      exports: {
        getAuth: () => ({
          getUserByEmail: async () => record,
          verifySessionCookie: async (provided, revoke) => {
            assert.equal(revoke, true);
            if (provided !== token) throw Object.assign(new Error(), { code: "auth/session-cookie-revoked" });
            return { uid: record.uid, email: record.email, email_verified: record.emailVerified };
          },
          verifyIdToken: async (provided, revoke) => {
            assert.equal(revoke, true);
            if (provided !== token) throw new Error("revoked");
            return {
              uid: record.uid,
              email: record.email,
              email_verified: record.emailVerified,
              auth_time: Math.floor(Date.now() / 1000),
            };
          },
        }),
      },
    });
    const cloud = await import("./fixtures/factory-services.mjs");
    const external = cloud.mockServices(t);
    const resources=(await import("./fixtures/cloud-resources.mjs")).cloudResources(secrets,external,()=>secretFault);
    t.mock.module("google-auth-library", {
      exports: {
        ...external.auth,
        GoogleAuth: class {
          async getClient() {
            return {};
          }
          async request(options) {return resources.request(options)}
        },
      },
    });
    t.mock.module(dir + "../factory-runtime/connection.ts", {
      exports: {
        runtimePool: connect.pool,
        runtimeInstance:
          "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
      },
    });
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
                  if(sql.includes("ALTER ROLE %I"))action="ROTATE";
                  if (sql.startsWith("CREATE ROLE")) dbWrites++;
                  if (sql.includes("CREATE ROLE %I")) action = "ACCESS";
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
    const { GET: me } = await import(
      "../app/api/factories/[factoryId]/me/route.ts"
    );
    const { ensureAccess } = await import(base + "runtime-access.ts");
    const requestAdmin = (factoryId, bearer = token) =>
      me(
        new Request("https://example.test", {
          headers: { authorization: "Bearer " + bearer },
        }),
        { params: Promise.resolve({ factoryId }) },
      );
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
        record.uid,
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
      ensureStorage: async (op) => calls.push(op),
      ensureSalesHub: async () => assert.fail("Hub called during activation"),
      verifyStorage: evidence,
      verifySalesHub: async () => assert.fail("Hub called during verification"),
    };
    process.env.FACTORY_PROVISIONING_ENABLED = "false";
    assert.equal((await run(services)).errorCode, "PROVISIONING_DISABLED");
    // The isolated node:test process has no route to the production pools.
    process.env.FACTORY_PROVISIONING_ENABLED = "true";
    process.env.FACTORY_SERVICES_ENABLED = "true";
    process.env.FACTORY_HUB_CALLER_PROJECT = "hub-project";
    process.env.FACTORY_EVENT_CALLER_PROJECT = "factory-project";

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
        process.env.FIREBASE_PROJECT_ID = "wrong-project";
        assert.equal((await run(services)).status, "BLOCKED");
        process.env.FIREBASE_PROJECT_ID = "ionflow-central-identity";
        delete process.env.FACTORY_RUNTIME_SECRET_PROJECT_NUMBER;
        assert.equal((await run(services)).status, "BLOCKED");
        process.env.FACTORY_RUNTIME_SECRET_PROJECT_NUMBER = "123456789012";
        assert.equal(
          (await run({ ...services, verifyStorage: null })).status,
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
      "parallel workers execute all migrations once, with one completion",
      async () => {
        const results = await Promise.all([run(services), run(services)]);
        assert.deepEqual(results.map((x) => x.status).sort(), [
          "COMPLETED",
          "IDLE",
        ]);
        const { jobId } = results.find((x) => x.status === "COMPLETED");
        assert.equal((await state(jobId)).factory_status, "ACTIVE");
        assert.equal(migrations, files.length);
        assert.equal(dbWrites, 2);
        assert.deepEqual(
          calls.map((op) => op.step),
          ["CONFIGURING_STORAGE"],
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
        assert.equal(storage[0].id, jobId);
        assert.equal(migrations - count, files.length);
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
        assert.equal(migrations - count, files.length);
      },
    );
    await t.test(
      "transient retries stop after three attempts and never replay a committed database",
      async () => {
        const { jobId } = await enqueue();
        const count = migrations;
        secretFault = "unavailable";
        for (const expected of [
          "RETRY_SCHEDULED",
          "RETRY_SCHEDULED",
          "FAILED",
        ]) {
          assert.equal((await run(services)).status, expected);
          if (expected !== "FAILED") await due(jobId);
        }
        secretFault = undefined;
        const job = await state(jobId);
        assert.equal(job.attempt, 3);
        assert.equal(job.secret_reference, null);
        assert.equal(job.factory_status, "FAILED");
        assert.equal(await claim(), null);
        assert.equal(migrations - count, files.length);
      },
    );
    await t.test(
      "wrong factory evidence cannot activate or insert config",
      async () => {
        for (const invalid of [
          {
            verifyStorage: async () => ({
              factoryId: randomUUID(),
              ready: true,
            }),
          },
          {
            verifyStorage: async (job) => ({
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
      "lost access commit, stale attempt and idempotent replay",
      async () => {
        for (const after of [false, true]) {
          const { jobId, factory } = await enqueue();
          const n = buildFactoryDatabaseNames(factory.id);
          const count = migrations;
          fault = { action: "ACCESS", after };
          assert.equal(
            (await run(services)).errorCode,
            "ACCESS_COMMIT_UNCERTAIN",
          );
          const pending = await state(jobId);
          assert.equal(pending.current_step, "CONFIGURING_ACCESS");
          const users = () =>
            query(`SELECT id FROM "${n.schemaName}".app_users`);
          const before = await users();
          assert.equal(before.rowCount, after ? 1 : 0);
          assert.equal(
            (
              await query("SELECT 1 FROM pg_roles WHERE rolname=$1", [
                n.schemaName + "_login",
              ])
            ).rowCount,
            before.rowCount,
          );
          await expire(jobId);
          await assert.rejects(
            ensureAccess({
              id: jobId,
              attempt: pending.attempt,
              factoryId: factory.id,
              adminEmail: identity.email,
              step: pending.current_step,
            }),
            /JOB_FENCE_REJECTED/,
          );
          assert.equal((await run(services)).status, "COMPLETED");
          const current = await users();
          assert.equal(current.rowCount, 1);
          if (after) assert.deepEqual(current.rows, before.rows);
          assert.equal(
            (await query(`SELECT * FROM "${n.schemaName}".app_user_roles`))
              .rowCount,
            1,
          );
          assert.equal(migrations - count, files.length);
        }
      },
    );
    await t.test(
      "invalid identity or secret never grants admin or completes the job",
      async () => {
        for (const change of [
          { uid: "new-uid" },
          { uid: "bad uid" },
          { disabled: true },
          { emailVerified: false },
          { email: "other@example.test" },
          {},
        ]) {
          const { jobId, factory } = await enqueue();
          record = { ...identity, ...change };
          if (!Object.keys(change).length) secretFault = "mismatch";
          try {
            assert.equal((await run(services)).status, "FAILED");
            const current = await state(jobId);
            assert.equal(current.factory_status, "FAILED");
            assert.equal(current.secret_reference, null);
            const n = buildFactoryDatabaseNames(factory.id);
            assert.equal(
              (await query(`SELECT * FROM "${n.schemaName}".app_users`))
                .rowCount,
              0,
            );
            assert.equal(
              (
                await query("SELECT 1 FROM pg_roles WHERE rolname=$1", [
                  n.schemaName + "_login",
                ])
              ).rowCount,
              0,
            );
          } finally {
            record = { ...identity };
            secretFault = undefined;
          }
        }
      },
    );
    await t.test(
      "resume rejects revoked membership before retrying storage",
      async () => {
        const { jobId, factory } = await enqueue();
        let calls = 0;
        const retry = {
          ...services,
          ensureStorage: async () => {
            calls++;
            throw new RetryableProvisioningError();
          },
        };
        assert.equal((await run(retry)).status, "RETRY_SCHEDULED");
        const names = buildFactoryDatabaseNames(factory.id);
        await query(
          `UPDATE "${names.schemaName}".app_users SET is_active=false`,
        );
        await due(jobId);
        assert.equal((await run(retry)).status, "FAILED");
        assert.equal(calls, 1);
        assert.equal((await state(jobId)).secret_reference, null);
      },
    );
    await t.test(
      "completion rechecks credential and Firebase after access",
      async () => {
        for (const mode of ["wrong", "revoked", "revoked-final"]) {
          const { jobId } = await enqueue();
          try {
            assert.equal(
              (
                await run({
                  ...services,
                  ensureStorage: async () => {
                    if (mode === "wrong") secretFault = "wrong";
                    else if(mode==="revoked")record.disabled = true;
                  },
                  verifyStorage:async job=>{
                    if(mode==="revoked-final")record.disabled=true;
                    return evidence(job);
                  },
                })
              ).status,
              "FAILED",
            );
            const current = await state(jobId);
            assert.equal(current.error_code, "VERIFYING_FAILED");
            assert.equal(current.secret_reference, null);
          } finally {
            record = { ...identity };
            secretFault = undefined;
          }
        }
      },
    );
    await t.test(
      "runtime enforces tenant, role, active status and exact registry reference",
      async () => {
        const a = await enqueue();
        assert.equal((await run(services)).status, "COMPLETED");
        record.uid = "second-account";
        const b = await enqueue();
        assert.equal((await run(services)).status, "COMPLETED");
        const first = a.factory.id,
          second = b.factory.id;
        const x = buildFactoryDatabaseNames(first),
          y = buildFactoryDatabaseNames(second);
        assert.equal((await requestAdmin(first)).status, 403);
        assert.equal((await requestAdmin(second)).status, 200);
        record = { ...identity };
        assert.equal((await requestAdmin(second)).status, 403);
        const response = await requestAdmin(first);
        assert.equal(response.status, 200);
        assert.match(response.headers.get("cache-control"), /no-store/);
        const result = await response.json();
        assert.equal(result.member.factoryId, first);
        assert.deepEqual(Object.keys(result.member).sort(), [
          "displayName",
          "factoryId",
          "id",
          "role",
        ]);
        assert.equal((await requestAdmin(first, "revoked")).status, 401);
        const tenant = connect.pool(
          x.schemaName + "_login",
          secrets.get(first),
        );
        try {
          await tenant.query(`SET ROLE "${x.appRole}"`);
          await assert.rejects(
            tenant.query(`SELECT id FROM "${y.schemaName}".app_users`),
            { code: "42501" },
          );
          await assert.rejects(tenant.query(`SET ROLE "${y.appRole}"`), {
            code: "42501",
          });
          await assert.rejects(
            tenant.query(
              `SELECT * FROM "${x.schemaName}"._platform_migrations`,
            ),
            { code: "42501" },
          );
        } finally {
          await tenant.end();
        }
        await query(`UPDATE "${x.schemaName}".app_users SET is_active=false`);
        assert.equal((await requestAdmin(first)).status, 403);
        await query(`UPDATE "${x.schemaName}".app_users SET is_active=true`);
        await query(
          "UPDATE platform_admin.factories SET status='INACTIVE' WHERE id=$1",
          [first],
        );
        assert.equal((await requestAdmin(first)).status, 403);
        await query(
          "UPDATE platform_admin.factories SET status='ACTIVE' WHERE id=$1",
          [first],
        );
        const ref = (await state(a.jobId)).secret_reference;
        assert.equal(
          ref,
          "projects/123456789012/secrets/ionflow-" +
            x.schemaName +
            "-db/versions/1",
        );
        for (const invalid of [
          (await state(b.jobId)).secret_reference,
          ref.replace(/1$/, "latest"),
          "invalid",
        ]) {
          await assert.rejects(
            query(
              "UPDATE platform_admin.factory_database_configs SET secret_reference=$1 WHERE factory_id=$2",
              [invalid, first],
            ),
            { code: "23514" },
          );
        }
        await query(
          "UPDATE platform_admin.factory_database_configs SET secret_reference=$1 WHERE factory_id=$2",
          [ref.replace("123456789012", "999999999999"), first],
        );
        assert.equal((await requestAdmin(first)).status, 403);
        await query(
          "UPDATE platform_admin.factory_database_configs SET secret_reference=$1 WHERE factory_id=$2",
          [ref, first],
        );
        await query(
          `GRANT "${y.appRole}" TO "${x.schemaName}_login" WITH SET TRUE, INHERIT FALSE`,
        );
        assert.equal((await requestAdmin(first)).status, 503);
        await query(`REVOKE "${y.appRole}" FROM "${x.schemaName}_login"`);
        // Public name lookup must coexist with a full provisioning workflow.
        // A new grant to even one identity stops an already active tenant.
        await query("CREATE TABLE public.fixture_runtime(id int)");
        for (const role of [x.ownerRole, x.appRole, x.schemaName + "_login"]) {
          await query(`GRANT SELECT(id) ON public.fixture_runtime TO "${role}"`);
          try {
            assert.equal((await requestAdmin(first)).status, 503);
          } finally {
            await query(`REVOKE SELECT(id) ON public.fixture_runtime FROM "${role}"`);
          }
          assert.equal((await requestAdmin(first)).status, 200);
        }
        await query("SET SESSION AUTHORIZATION platform_provisioning_worker_login");
        try {
          await query("SET ROLE platform_provisioning_worker");
          for (const factory of [x, y]) {
            for (const sql of [
              `SELECT id FROM "${factory.schemaName}".app_users`,
              `DELETE FROM "${factory.schemaName}".app_users`,
              `SET ROLE "${factory.ownerRole}"`,
              `SET ROLE "${factory.appRole}"`,
            ]) await assert.rejects(query(sql), { code: "42501" });
          }
        } finally {
          await query("RESET SESSION AUTHORIZATION");
        }
        for (const [schema, role] of [
          [y.schemaName, x.ownerRole],
          [x.schemaName, y.appRole],
        ]) {
          await query(`GRANT USAGE ON SCHEMA "${schema}" TO "${role}"`);
          try {
            assert.equal((await requestAdmin(first)).status, 503);
          } finally {
            await query(`REVOKE USAGE ON SCHEMA "${schema}" FROM "${role}"`);
          }
          assert.equal((await requestAdmin(first)).status, 200);
        }
      },
    );
    await t.test("session routes the same UID to isolated dashboards and rechecks live access", async () => {
      const { resolveFactoryLogin, withFactorySession } = await import("../src/server/factory-runtime/routing.ts");
      const { sealFactorySession } = await import("../src/server/factory-runtime/session.ts");
      const { readDashboard } = await import("../src/server/dashboard.ts");
      const previousKey = process.env.FACTORY_SESSION_KEY;
      process.env.FACTORY_SESSION_KEY = randomBytes(32).toString("hex");
      try {
        const login = (code) => resolveFactoryLogin(code, {
          uid: record.uid, email: record.email, email_verified: record.emailVerified,
        });
        const dashboard = (session, id) => withFactorySession(session, id, ({ user, client, schema }) =>
          readDashboard(user, { from: "2026-01-01", to: "2026-01-02" }, { client, schema, transactional: true }));
        const provision = async (count) => {
          const { factory } = await enqueue();
          assert.equal((await run(services)).status, "COMPLETED");
          const { schemaName } = buildFactoryDatabaseNames(factory.id);
          await query(`INSERT INTO "${schemaName}".purchasing_documents(id,kind,document_no,payload)
            SELECT i::text,'pr',i::text,'{"status":"pending_approval","date":"2026-01-01"}'::jsonb
            FROM generate_series(1,$1::int) i`, [count]);
          const resolved = await login(factory.code.toLowerCase());
          assert.deepEqual(resolved.factory, { id: factory.id, code: factory.code, name: factory.name });
          const session = sealFactorySession(resolved.factory.id, token);
          const data = await dashboard(session, factory.id);
          assert.deepEqual(data.failed, []);
          assert.equal(data.queues.find(q => q.key === "pr-approval").total, count);
          return { ...factory, session, schemaName };
        };
        const first = await provision(1);
        const second = await provision(3);
        const read = () => dashboard(first.session, first.id);
        await assert.rejects(dashboard(first.session, second.id), { status: 403 });
        await assert.rejects(dashboard(sealFactorySession(first.id, "revoked"), first.id), { status: 401 });
        await assert.rejects(login("NO-SUCH-FACTORY"), { status: 401 });
        await assert.rejects(login("bad.code"), { status: 400 });
        record.uid = "missing";
        await assert.rejects(login(first.code), { status: 401 });
        await assert.rejects(read(), { status: 403 });
        record = { ...identity, email: "different@example.test" };
        await assert.rejects(read(), { status: 403 });
        record = { ...identity, emailVerified: false };
        await assert.rejects(read(), { status: 401 });
        record = { ...identity };
        secretFault = "mismatch";
        await assert.rejects(read());
        secretFault = undefined;
        const schema = first.schemaName;
        await query(`UPDATE "${schema}".app_user_roles SET role_id=(SELECT id FROM "${schema}".app_roles WHERE code='factory_user')`);
        const limited = await read();
        assert.deepEqual(limited.queues, []);
        assert.equal(limited.totals.sales, null);
        await query(`UPDATE "${schema}".app_modules SET is_active=false WHERE module_key='dashboard'`);
        await assert.rejects(read(), { status: 403 });
        await query(`UPDATE "${schema}".app_roles SET is_active=false WHERE code='factory_user'`);
        await assert.rejects(login(first.code), { status: 401 });
        await query("UPDATE platform_admin.factories SET status='INACTIVE' WHERE id=$1", [second.id]);
        await assert.rejects(dashboard(second.session, second.id), { status: 403 });
      } finally {
        record = { ...identity };
        secretFault = undefined;
        if (previousKey === undefined) delete process.env.FACTORY_SESSION_KEY;
        else process.env.FACTORY_SESSION_KEY = previousKey;
      }
    });
    await t.test(
      "default services activate offline, isolate storage and gate Hub SQL on approval",
      async () => {
        await cloud.exerciseServices({
          external,
          run,
          enqueue,
          state,
          query,
          token,
          record,
          claim,
          withProvisioningTransaction,
        });
      },
    );
    await t.test("automation recovers cloud writes, fences heartbeat and rotates suspended runtime", async()=>{
      const {exerciseAutomation}=await import("./fixtures/cloud-automation.mjs");
      await exerciseAutomation({run,resources,external,query,due,enqueue,state,requestAdmin,claim,expire,withProvisioningTransaction,loseRotation:()=>{fault={action:"ROTATE",after:true}}});
    });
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
