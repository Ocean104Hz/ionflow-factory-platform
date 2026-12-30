import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";

// Minimal facsimile of the already-applied registry grants. Never rerun 0001/0002.
export async function installRegistryBaseline(admin) {
  await admin.query(`
    CREATE ROLE platform_bootstrap_admin LOGIN NOINHERIT CREATEROLE;
    GRANT CREATE, CONNECT ON DATABASE production TO platform_bootstrap_admin WITH GRANT OPTION;
    CREATE ROLE platform_admin_owner NOLOGIN;
    GRANT platform_admin_owner TO platform_bootstrap_admin WITH SET TRUE, INHERIT FALSE;
    CREATE ROLE platform_admin_app NOLOGIN;
    CREATE ROLE foliar_fertilizer_owner NOLOGIN;
    CREATE SCHEMA foliar_fertilizer AUTHORIZATION foliar_fertilizer_owner;
    CREATE SCHEMA platform_admin AUTHORIZATION platform_admin_owner;
    SET SESSION AUTHORIZATION platform_bootstrap_admin;
    CREATE ROLE platform_provisioning_worker NOLOGIN NOINHERIT;
    RESET SESSION AUTHORIZATION;
    SET ROLE platform_admin_owner;
    CREATE TABLE platform_admin.factories (id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      code text UNIQUE, name text, company text, location text, admin_email text,
      status text DEFAULT 'PROVISIONING', created_at timestamptz DEFAULT now(),updated_at timestamptz DEFAULT now());
    CREATE TABLE platform_admin.factory_provisioning_jobs (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),factory_id uuid REFERENCES platform_admin.factories,
      status text DEFAULT 'PENDING', current_step text, error_code text, created_at timestamptz DEFAULT now(),
      started_at timestamptz, completed_at timestamptz);
    CREATE UNIQUE INDEX factory_one_pending_job ON platform_admin.factory_provisioning_jobs(factory_id)
      WHERE status IN ('PENDING','RUNNING');
    CREATE TABLE platform_admin.platform_admins (firebase_uid text PRIMARY KEY, is_active boolean);
    CREATE TABLE platform_admin.factory_database_configs (factory_id uuid PRIMARY KEY REFERENCES platform_admin.factories,
      instance_connection_name text,database_name text,schema_name text UNIQUE,owner_role text UNIQUE,
      app_role text UNIQUE,secret_reference text);
    CREATE TABLE platform_admin.factory_audit_logs (factory_id uuid,actor_uid text,action text,details jsonb,
      created_at timestamptz DEFAULT now());
    GRANT USAGE ON SCHEMA platform_admin TO platform_admin_app;
    GRANT SELECT ON ALL TABLES IN SCHEMA platform_admin TO platform_admin_app;
    GRANT INSERT(code,name,company,location,admin_email) ON platform_admin.factories TO platform_admin_app;
    GRANT INSERT(factory_id) ON platform_admin.factory_provisioning_jobs TO platform_admin_app;
    GRANT INSERT ON platform_admin.factory_audit_logs TO platform_admin_app;
    GRANT USAGE ON SCHEMA platform_admin TO platform_provisioning_worker;
    GRANT SELECT ON platform_admin.factories, platform_admin.factory_provisioning_jobs TO platform_provisioning_worker;
    GRANT UPDATE(status,updated_at) ON platform_admin.factories TO platform_provisioning_worker;
    GRANT UPDATE(status,current_step,error_code,started_at,completed_at)
      ON platform_admin.factory_provisioning_jobs TO platform_provisioning_worker;
    GRANT SELECT,INSERT ON platform_admin.factory_database_configs TO platform_provisioning_worker;
    GRANT INSERT ON platform_admin.factory_audit_logs TO platform_provisioning_worker;
    RESET ROLE;
  `);
}

export async function installTestIdentities(admin, connect) {
  const migration = readFileSync(
    new URL(
      "../../migrations/platform/0003_factory_provisioning_gateway.up.sql",
      import.meta.url,
    ),
    "utf8",
  );
  const query = (sql) => admin.query(sql);
  await installRegistryBaseline(admin);
  await assert.rejects(query(migration), /INVALID_BOOTSTRAP_TARGET/);
  await query(`ROLLBACK;
    GRANT UPDATE(name) ON platform_admin.factories TO platform_provisioning_worker;
    SET SESSION AUTHORIZATION platform_bootstrap_admin`);
  await assert.rejects(query(migration), /PLATFORM_PREREQUISITES_INVALID/);
  await query(`ROLLBACK; RESET SESSION AUTHORIZATION;
    REVOKE UPDATE(name) ON platform_admin.factories FROM platform_provisioning_worker;
    CREATE FUNCTION public.fixture_job_probe() RETURNS int LANGUAGE sql AS 'SELECT 1';
    SET SESSION AUTHORIZATION platform_bootstrap_admin`);
  await assert.rejects(query(migration), /UNSAFE_PROVISIONING_GRANTS/);
  const preflight = readFileSync(
    new URL("../release/platform-preflight.sql", import.meta.url), "utf8",
  );
  const postflight = readFileSync(
    new URL("../release/platform-postflight.sql", import.meta.url), "utf8",
  );
  await query("ROLLBACK");
  await assert.rejects(query(preflight), /CHECK_WORKER_WEB_AND_PUBLIC_GRANTS/);
  await query("ROLLBACK; RESET SESSION AUTHORIZATION");
  assert.equal(
    (await query("SELECT to_regrole('platform_schema_provisioner') AS role"))
      .rows[0].role,
    null,
  );
  // Keep default schema privileges throughout the entire worker workflow.
  await query("DROP FUNCTION public.fixture_job_probe(); SET SESSION AUTHORIZATION platform_bootstrap_admin");
  const publicAcl = async () => (await query(
    "SELECT nspacl::text AS acl FROM pg_namespace WHERE nspname='public'",
  )).rows[0].acl;
  const initialAcl = await publicAcl();
  await query(preflight);
  await query(migration);
  await assert.rejects(
    query(migration),
    /PROVISIONING_IDENTITY_ALREADY_EXISTS/,
  );
  await query("ROLLBACK; RESET SESSION AUTHORIZATION");
  const recovery = readFileSync(
    new URL(
      "../../migrations/platform/0004_provisioning_job_recovery.up.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await assert.rejects(query(recovery), /INVALID_QUEUE_TARGET/);
  await query("ROLLBACK; SET SESSION AUTHORIZATION platform_bootstrap_admin");
  await query(recovery);
  const access = readFileSync(
    new URL(
      "../../migrations/platform/0005_factory_runtime_access.up.sql",
      import.meta.url,
    ),
    "utf8",
  );
  await query("RESET SESSION AUTHORIZATION");
  await assert.rejects(query(access), /INVALID_ACCESS_TARGET/);
  await query("ROLLBACK; SET SESSION AUTHORIZATION platform_bootstrap_admin");
  await query(access);
  await query(
    readFileSync(
      new URL(
        "../../migrations/platform/0006_factory_hub_approval.up.sql",
        import.meta.url,
      ),
      "utf8",
    ),
  );
  await query(readFileSync(new URL("../../migrations/platform/0007_factory_suspension.up.sql",import.meta.url),"utf8"));
  await query(readFileSync(new URL("../../migrations/platform/0008_factory_cloud_operations.up.sql",import.meta.url),"utf8"));
  await query(postflight);
  const activation = readFileSync(new URL("../../migrations/platform/0009_independent_hub_activation.up.sql",import.meta.url),"utf8");
  await query("RESET SESSION AUTHORIZATION");
  await assert.rejects(query(activation), /INVALID_ACTIVATION_TARGET/);
  await query("ROLLBACK; SET SESSION AUTHORIZATION platform_bootstrap_admin");
  // Rehearse the exact forward SQL, with a pending request and its original
  // audit, then roll the entire rehearsal back on this disposable cluster.
  await query(`BEGIN; SET LOCAL ROLE platform_admin_owner;
    INSERT INTO platform_admin.platform_admins VALUES ('test-creator',true);
    WITH f AS (
      INSERT INTO platform_admin.factories(code,name,admin_email)
        VALUES ('TEST-01','Test','admin@example.test') RETURNING *
    ), j AS (
      INSERT INTO platform_admin.factory_provisioning_jobs(factory_id) SELECT id FROM f RETURNING *
    )
    INSERT INTO platform_admin.factory_audit_logs(factory_id,actor_uid,action,details)
      SELECT f.id,'test-creator','FACTORY_CREATED',jsonb_build_object(
        'adminUid','test-member','adminEmail',f.admin_email,'jobId',j.id,
        'status',f.status,'code',f.code,'name',f.name) FROM f,j`);
  const snapshot = async () => (await query(`SELECT f.*,j.id AS job_id,j.attempt,
      j.status AS job_status,a.details,r.admin_uid FROM platform_admin.factories f
      JOIN platform_admin.factory_provisioning_jobs j ON j.factory_id=f.id
      JOIN platform_admin.factory_audit_logs a ON a.factory_id=f.id
      JOIN platform_admin.authorized_factory_jobs r ON r.id=j.id WHERE f.code='TEST-01'`)).rows;
  const before = await snapshot();
  assert.equal(before.length, 1);
  assert.equal(before[0].admin_uid, "test-member");
  await query("RESET ROLE");
  assert.match(activation, /^BEGIN;[\s\S]+COMMIT;\s*$/);
  await query(activation.replace(/^BEGIN;/, "").replace(/COMMIT;\s*$/, ""));
  assert.deepEqual(await snapshot(), before);
  assert.equal((await query("SELECT hub_status FROM platform_admin.factory_provisioning_jobs")).rows[0].hub_status, "DISCONNECTED");
  await query("ROLLBACK");
  assert.equal((await query(`SELECT FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='platform_admin' AND p.proname='factory_hub_link'`)).rowCount, 0);
  await query(activation);
  assert.equal(await publicAcl(), initialAcl);
  assert.equal((await query("SELECT has_schema_privilege('platform_provisioning_worker','public','USAGE') AS lookup")).rows[0].lookup, true);
  await assert.rejects(query(preflight), /EXPECTED_0002_BASELINE/);
  await query("ROLLBACK");
  await query("RESET SESSION AUTHORIZATION");
  const {
    rows: [state],
  } = await query(`SELECT count(*)::int AS total FROM pg_authid
    WHERE rolname IN ('platform_provisioning_worker_login','platform_schema_provisioner_login')
    AND rolcanlogin AND rolpassword IS NULL`);
  assert.equal(state.total, 2);
  const ids = {};
  for (const [kind, user] of Object.entries({
    worker: "platform_provisioning_worker_login",
    provisioner: "platform_schema_provisioner_login",
  })) {
    const secret = randomBytes(32).toString("hex");
    await query(`ALTER ROLE ${user} PASSWORD '${secret}'`);
    ids[kind] = () => connect.pool(user, secret);
  }
  return ids;
}
