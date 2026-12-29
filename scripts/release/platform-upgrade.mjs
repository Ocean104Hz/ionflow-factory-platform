import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

// Exact reviewed Git blobs (LF). Accept only LF or a uniform CRLF checkout.
// The original migration files, including their standalone wrappers, stay intact.
const release = [
  ["0003_factory_provisioning_gateway.up.sql", "8f6c3e98bce495d19e223c80226722545e26b4368cfaae5edee3b53b3b127052"],
  ["0004_provisioning_job_recovery.up.sql", "e1b4babb6949aaf32356ca91dde6ce5d5d6fa50c635960a7373a955c485c25cf"],
  ["0005_factory_runtime_access.up.sql", "c94f21b70872e0a579b0ff1170fa31ae3c0f1aa47add06b574f13635288222d4"],
  ["0006_factory_hub_approval.up.sql", "7d2400947352c7f268b438aa2c9ff1f0b0bde7fbd80d71247b774d732aad98d0"],
  ["0007_factory_suspension.up.sql", "616db2807757be8fed66c291a20250d61e9d2dcf77747cd15359bad4b404c250"],
  ["0008_factory_cloud_operations.up.sql", "cf61acc2bc38eb67f7f209daaf9c9b161222dfb7b12b3e4426259cc38ff5cf9f"],
];

function body(file, digest) {
  const raw = readFileSync(new URL(file, import.meta.url), "utf8");
  const sql = raw.replaceAll("\r\n", "\n");
  if (raw.includes("\r") && raw !== sql.replaceAll("\n", "\r\n"))
    throw new Error("MIXED_LINE_ENDINGS");
  if (digest && createHash("sha256").update(sql).digest("hex") !== digest)
    throw new Error(`MIGRATION_CHECKSUM_MISMATCH: ${file}`);
  const wrapper = digest
    ? /^\s*BEGIN;\n([\s\S]+)\nCOMMIT;\s*$/
    : /^(?:--[^\n]*\n)*BEGIN (?:ISOLATION LEVEL REPEATABLE READ )?READ ONLY;\n([\s\S]+)\nROLLBACK;\s*$/;
  const match = wrapper.exec(sql);
  if (!match || /^\s*(?:BEGIN|COMMIT|ROLLBACK|END TRANSACTION);/im.test(match[1]))
    throw new Error(`UNEXPECTED_TRANSACTION_WRAPPER: ${file}`);
  return match[1];
}

// Compare inside the lock. No audit payload, user ID or secret leaves PostgreSQL.
async function fingerprint(client) {
  const { rows } = await client.query(`
    SELECT sha256(convert_to(jsonb_build_array(
      (SELECT jsonb_agg(f ORDER BY f.id) FROM platform_admin.factories f),
      (SELECT jsonb_agg(to_jsonb(j)-ARRAY['attempt','lease_until','retry_after'] ORDER BY j.id)
         FROM platform_admin.factory_provisioning_jobs j),
      (SELECT jsonb_agg(a ORDER BY to_jsonb(a)) FROM platform_admin.factory_audit_logs a),
      (SELECT jsonb_agg(c ORDER BY c.factory_id) FROM platform_admin.factory_database_configs c)
    )::text,'UTF8')) AS digest`);
  return rows[0].digest;
}

// Caller must verify the instance, history, recovery and maintenance window
// first. Use one dedicated, connected pg.Client, never a pool or a web request.
// No automatic connection, worker invocation, credential setup or retry.
export async function applyPlatformUpgrade(client) {
  const pre = body("platform-preflight.sql");
  const gateway = body("0003-postflight.sql");
  const post = body("platform-postflight.sql");
  const steps = release.map(([name, hash]) => body("../../migrations/platform/" + name, hash));
  if (client.getTransactionStatus() !== "I") throw new Error("EXPECTED_IDLE_BOOTSTRAP");
  let committing = false;
  try {
    await client.query("BEGIN");
    await client.query(`
      SET LOCAL search_path TO pg_catalog,pg_temp;
      SET LOCAL lock_timeout='3s';
      SET LOCAL statement_timeout='15s';
      SET LOCAL idle_in_transaction_session_timeout='30s';
      DO $guard$ BEGIN
        IF current_database()<>'production' OR session_user<>'platform_bootstrap_admin'
          OR current_user<>session_user OR current_setting('server_version_num')<>'180007'
          OR pg_is_in_recovery()
        THEN RAISE EXCEPTION 'INVALID_BOOTSTRAP_TARGET'; END IF;
      END $guard$;
      SET LOCAL ROLE platform_admin_owner;
      LOCK TABLE platform_admin.factories, platform_admin.platform_admins,
        platform_admin.factory_database_configs, platform_admin.factory_audit_logs
        IN SHARE ROW EXCLUSIVE MODE NOWAIT;
      LOCK TABLE platform_admin.factory_provisioning_jobs IN ACCESS EXCLUSIVE MODE NOWAIT;
      SET LOCAL ROLE NONE`);
    await client.query(pre);
    const before = await fingerprint(client);
    for (const [i, step] of steps.entries()) {
      await client.query("SET LOCAL ROLE NONE");
      await client.query(step);
      if (i === 0) await client.query(gateway);
    }
    await client.query("SET LOCAL ROLE NONE");
    await client.query(post);
    await client.query(`DO $jobs$ BEGIN
      IF EXISTS (
        SELECT FROM platform_admin.factory_provisioning_jobs j
        LEFT JOIN platform_admin.authorized_factory_jobs a ON a.id=j.id
        WHERE j.status='PENDING' AND (a.id IS NULL OR a.admin_uid IS NULL
          OR j.attempt<>0 OR j.lease_until IS NOT NULL OR j.retry_after IS NOT NULL)
      ) THEN RAISE EXCEPTION 'PENDING_JOB_NOT_PRESERVED'; END IF;
    END $jobs$`);
    if (!before.equals(await fingerprint(client))) throw new Error("REGISTRY_CHANGED");
    committing = true;
    if ((await client.query("COMMIT")).command !== "COMMIT")
      throw new Error("COMMIT_NOT_CONFIRMED");
  } catch (error) {
    if (committing) throw new Error("VERIFY_COMMIT_BEFORE_RETRY", { cause: error });
    await client.query("ROLLBACK");
    throw error;
  }
}
