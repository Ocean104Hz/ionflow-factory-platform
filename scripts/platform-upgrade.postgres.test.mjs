import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";
import { installRegistryBaseline } from "./fixtures/job-identities.mjs";
import { applyPlatformUpgrade } from "./release/platform-upgrade.mjs";

const check = (file) => readFileSync(new URL("./release/platform-" + file + ".sql", import.meta.url), "utf8");
const preflight = check("preflight");
const postflight = check("postflight");
const jobs = "platform_admin.factory_provisioning_jobs";
const logs = "platform_admin.factory_audit_logs";

test("0002 to 0008 on disposable PostgreSQL 18.7 with a queued request", async (t) => {
  const connect = await scratchDatabase(t);
  const db = await connect();
  const other = await connect();
  t.after(async () => { await Promise.all([db.end(), other.end()]); });
  await installRegistryBaseline(db);
  await db.query(`
    CREATE ROLE foliar_fertilizer_app NOLOGIN;
    GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
    CREATE TABLE foliar_fertilizer.probe(n int);
    INSERT INTO foliar_fertilizer.probe VALUES(7);
    GRANT SELECT ON foliar_fertilizer.probe TO foliar_fertilizer_app;
    BEGIN;
    INSERT INTO platform_admin.platform_admins VALUES ('creator',true);
    INSERT INTO platform_admin.factories(code,name,admin_email) VALUES ('TEST-01','Test','test@example.invalid');
    INSERT INTO ${jobs}(factory_id) SELECT id FROM platform_admin.factories;
    INSERT INTO ${logs} SELECT f.id,'creator','FACTORY_CREATED',
      jsonb_build_object('jobId',j.id,'status',f.status,'code',f.code,'name',f.name,
                         'adminEmail',f.admin_email,'adminUid','test_uid-1'),now()
      FROM platform_admin.factories f JOIN ${jobs} j ON j.factory_id=f.id;
    COMMIT;
    SET SESSION AUTHORIZATION platform_bootstrap_admin`);
  const snapshot = async () => (await other.query(`
    SELECT to_jsonb(f) factory, to_jsonb(a) audit,
           to_jsonb(j)-ARRAY['attempt','lease_until','retry_after'] job,
           (SELECT nspacl::text FROM pg_namespace WHERE nspname='public') public_acl
    FROM platform_admin.factories f JOIN ${jobs} j ON j.factory_id=f.id
    JOIN ${logs} a ON a.factory_id=f.id`)).rows;
  const original = await snapshot();
  assert.equal(original.length, 1);
  assert.equal((await db.query(preflight)).at(-1).command, "ROLLBACK");
  const cases = [
    ["running", `UPDATE ${jobs} SET status='RUNNING'`],
    ["checkpoint", `UPDATE ${jobs} SET current_step='PROVISIONING_DATABASE'`],
    ["started", `UPDATE ${jobs} SET started_at=now()`],
    ["completed", `UPDATE ${jobs} SET completed_at=now()`],
    ["prior error", `UPDATE ${jobs} SET error_code='FAILED'`],
    ["modified factory", "UPDATE platform_admin.factories SET updated_at=created_at+interval '1 second'"],
    ["inactive requester", "UPDATE platform_admin.platform_admins SET is_active=false"],
    ["missing UID", `UPDATE ${logs} SET details=details-'adminUid'`],
    ["invalid UID", `UPDATE ${logs} SET details=details||'{"adminUid":123}'::jsonb`],
    ["wrong job", `UPDATE ${logs} SET details=details||'{"jobId":"x"}'::jsonb`],
    ["wrong email", "UPDATE platform_admin.factories SET admin_email='other@example.invalid'"],
    ["two creation records", `INSERT INTO ${logs} SELECT * FROM ${logs}`],
    ["partial config", "INSERT INTO platform_admin.factory_database_configs(factory_id) SELECT id FROM platform_admin.factories"],
    ["partial schema", `DO $$ BEGIN EXECUTE (SELECT 'CREATE SCHEMA factory_'||replace(id::text,'-','') FROM platform_admin.factories); END $$`],
  ];
  for (const [name, change] of cases) {
    await t.test("rejects " + name, async () => {
      // Only the synthetic test session can switch back to the fixture owner.
      await db.query("RESET SESSION AUTHORIZATION; BEGIN");
      try {
        await db.query(change);
        await db.query("SET LOCAL SESSION AUTHORIZATION platform_bootstrap_admin");
        await assert.rejects(db.query(preflight.split("BEGIN READ ONLY;")[1]), /REVIEW_QUEUE_AND_ADMIN_UID/);
      } finally {
        await db.query("ROLLBACK; SET SESSION AUTHORIZATION platform_bootstrap_admin");
      }
    });
  }

  await t.test("refuses an active writer and releases locks on failure", async () => {
    await other.query(`BEGIN; SELECT * FROM ${jobs} FOR UPDATE`);
    try {
      await assert.rejects(applyPlatformUpgrade(db), { code: "55P03" });
    } finally {
      await other.query("ROLLBACK");
    }
    assert.deepEqual(await snapshot(), original);
  });

  await t.test("a second session cannot claim between files and late failure rolls back all six", async () => {
    let locked = 0;
    const observed = {
      getTransactionStatus: () => db.getTransactionStatus(),
      async query(sql) {
        const result = await db.query(sql);
        if (sql.includes("pg_advisory_xact_lock(")) {
          await other.query("BEGIN");
          try {
            await assert.rejects(other.query(`LOCK TABLE ${jobs} IN ROW SHARE MODE NOWAIT`), { code: "55P03" });
            locked++;
          } finally {
            await other.query("ROLLBACK");
          }
        }
        if (sql.includes("CREATE TABLE platform_admin.factory_cloud_operations"))
          await db.query("SELECT 1/0");
        return result;
      },
    };
    await assert.rejects(applyPlatformUpgrade(observed), { code: "22012" });
    assert.equal(locked, 6);
    assert.deepEqual(await snapshot(), original);
    assert.equal((await db.query(preflight)).at(-1).command, "ROLLBACK");
  });

  await t.test("commits once, verifies from another session, preserves job, UID, audit and Foliar", async () => {
    await applyPlatformUpgrade(db);
    assert.deepEqual(await snapshot(), original);
    await other.query("SET SESSION AUTHORIZATION platform_bootstrap_admin");
    assert.equal((await other.query(postflight)).at(-1).command, "ROLLBACK");
    await other.query("RESET SESSION AUTHORIZATION");
    const { rows } = await other.query(`SELECT j.status,j.attempt,a.admin_uid FROM ${jobs} j
      JOIN platform_admin.authorized_factory_jobs a ON a.id=j.id`);
    assert.deepEqual(rows, [{ status: "PENDING", attempt: 0, admin_uid: "test_uid-1" }]);
    await other.query("SET ROLE foliar_fertilizer_app");
    assert.equal((await other.query("SELECT n FROM foliar_fertilizer.probe")).rows[0].n, 7);
    await assert.rejects(other.query(`SELECT * FROM ${jobs}`), { code: "42501" });
    await other.query("SET ROLE platform_provisioning_worker");
    await assert.rejects(other.query("SELECT n FROM foliar_fertilizer.probe"), { code: "42501" });
    await other.query("RESET ROLE");
    await assert.rejects(applyPlatformUpgrade(db), /EXPECTED_0002_BASELINE/);
    assert.deepEqual(await snapshot(), original);
  });
});
