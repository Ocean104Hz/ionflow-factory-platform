
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { Client } from "pg";

const TARGET = {
  instance:
    "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  host: "127.0.0.1",
  port: 5433,
  database: "production",
  user: "platform_bootstrap_admin",
};

const WORKER = "platform_provisioning_worker";

const migrationPath = new URL(
  "../migrations/platform/0002_provisioning_permissions.up.sql",
  import.meta.url,
);

const mode = process.argv[2] ?? "--check";

if (!["--check", "--apply", "--verify"].includes(mode)) {
  throw new Error("INVALID_BOOTSTRAP_MODE");
}

async function readPassword() {
  process.stdout.write("Bootstrap password: ");

  const mutedOutput = new Writable({
    write(_chunk, _encoding, callback) {
      callback();
    },
  });

  const rl = createInterface({
    input: process.stdin,
    output: mutedOutput,
    terminal: true,
  });

  try {
    return await rl.question("");
  } finally {
    rl.close();
    process.stdout.write("\n");
  }
}

async function confirmApply() {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  try {
    const answer = await rl.question(
      "Type APPLY provisioning_worker to continue: ",
    );

    if (answer !== "APPLY provisioning_worker") {
      throw new Error("APPLY_CANCELLED");
    }
  } finally {
    rl.close();
  }
}

async function inspect(client) {
  const { rows } = await client.query(`
    SELECT
      current_database() AS database,
      current_user AS username,
      session_user AS session_role,
      rolcreaterole AS can_create_role,
      EXISTS (
        SELECT 1
        FROM pg_namespace
        WHERE nspname = 'platform_admin'
      ) AS platform_exists,
      EXISTS (
        SELECT 1
        FROM pg_roles
        WHERE rolname = 'platform_provisioning_worker'
      ) AS worker_exists
    FROM pg_roles
    WHERE rolname = current_user
  `);

  const state = rows[0];

  if (
    !state ||
    state.database !== TARGET.database ||
    state.username !== TARGET.user ||
    state.session_role !== TARGET.user ||
    !state.can_create_role ||
    !state.platform_exists
  ) {
    throw new Error("BOOTSTRAP_TARGET_INVALID");
  }

  return state;
}

async function verifyWorker(client) {
  const { rows } = await client.query(`
    SELECT
      rolname,
      rolcanlogin,
      rolsuper,
      rolcreatedb,
      rolcreaterole,
      rolreplication,
      rolbypassrls,
      rolinherit,

      has_schema_privilege(
        rolname,
        'platform_admin',
        'USAGE'
      ) AS platform_usage,

      has_schema_privilege(
        rolname,
        'platform_admin',
        'CREATE'
      ) AS platform_create,

      has_schema_privilege(
        rolname,
        'foliar_fertilizer',
        'USAGE'
      ) AS nan_usage,

      pg_has_role(
        rolname,
        'foliar_fertilizer_owner',
        'MEMBER'
      ) AS nan_owner_member,

      pg_has_role(
        rolname,
        'platform_admin_owner',
        'MEMBER'
      ) AS platform_owner_member,

      has_table_privilege(
        rolname,
        'platform_admin.factories',
        'SELECT'
      ) AS factory_read,

      has_column_privilege(
        rolname,
        'platform_admin.factories',
        'status',
        'UPDATE'
      ) AS factory_status_update,

      has_column_privilege(
        rolname,
        'platform_admin.factories',
        'name',
        'UPDATE'
      ) AS factory_name_update,

      has_table_privilege(
        rolname,
        'platform_admin.factories',
        'DELETE'
      ) AS factory_delete,

      has_column_privilege(
        rolname,
        'platform_admin.factory_provisioning_jobs',
        'status',
        'UPDATE'
      ) AS job_status_update,

      has_table_privilege(
        rolname,
        'platform_admin.factory_database_configs',
        'INSERT'
      ) AS config_insert,

      has_table_privilege(
        rolname,
        'platform_admin.factory_audit_logs',
        'INSERT'
      ) AS audit_insert,

      has_table_privilege(
        rolname,
        'platform_admin.platform_admins',
        'SELECT'
      ) AS admin_read

    FROM pg_roles
    WHERE rolname = $1
  `, [WORKER]);

  const role = rows[0];

  if (
    !role ||
    role.rolcanlogin ||
    role.rolsuper ||
    role.rolcreatedb ||
    role.rolcreaterole ||
    role.rolreplication ||
    role.rolbypassrls ||
    role.rolinherit ||
    !role.platform_usage ||
    role.platform_create ||
    role.nan_usage ||
    role.nan_owner_member ||
    role.platform_owner_member ||
    !role.factory_read ||
    !role.factory_status_update ||
    role.factory_name_update ||
    role.factory_delete ||
    !role.job_status_update ||
    !role.config_insert ||
    !role.audit_insert ||
    role.admin_read
  ) {
    throw new Error("WORKER_PERMISSION_VERIFICATION_FAILED");
  }

  console.table(role);
}

async function main() {
  console.log("PROVISIONING WORKER BOOTSTRAP");
  console.log("Mode:", mode);
  console.log("Expected instance:", TARGET.instance);
  console.log("Database:", TARGET.database);

  const password = await readPassword();

  if (!password) {
    throw new Error("PASSWORD_REQUIRED");
  }

  const client = new Client({
    host: TARGET.host,
    port: TARGET.port,
    database: TARGET.database,
    user: TARGET.user,
    password,
    connectionTimeoutMillis: 5000,
    application_name: "provisioning-bootstrap",
    options: "-c search_path=pg_catalog",
  });

  await client.connect();

  let transactionOpen = false;

  try {
    await client.query(
      mode === "--apply"
        ? "BEGIN READ WRITE"
        : "BEGIN READ ONLY",
    );

    transactionOpen = true;

    const state = await inspect(client);

    console.table(state);

    if (mode === "--check") {
      if (state.worker_exists) {
        await verifyWorker(client);
      }

      console.log("CHECK PASSED");
      console.log("Database changes: none");
      return;
    }

    if (mode === "--verify") {
      await verifyWorker(client);

      console.log("VERIFICATION PASSED");
      console.log("Database changes: none");
      return;
    }

    if (state.worker_exists) {
      throw new Error("WORKER_ROLE_ALREADY_EXISTS");
    }

    await client.query(`
      SELECT pg_advisory_xact_lock(
        hashtext('platform_provisioning_worker_bootstrap')
      )
    `);

    const lockedState = await inspect(client);

    if (lockedState.worker_exists) {
      throw new Error("WORKER_ROLE_ALREADY_EXISTS");
    }

    await confirmApply();

    const source = (
      await readFile(migrationPath, "utf8")
    ).trim();

    if (
      !/^BEGIN\s*;/i.test(source) ||
      !/COMMIT\s*;$/i.test(source)
    ) {
      throw new Error("INVALID_MIGRATION_WRAPPER");
    }

    const sql = source
      .replace(/^BEGIN\s*;/i, "")
      .replace(/COMMIT\s*;$/i, "");

    await client.query(sql);

    await verifyWorker(client);

    await client.query("COMMIT");

    transactionOpen = false;

    console.log("MIGRATION APPLIED");
    console.log("WORKER PERMISSIONS VERIFIED");
    console.log("Worker login: disabled");

  } finally {
    try {
      if (transactionOpen) {
        await client.query("ROLLBACK");
      }
    } finally {
      await client.end();
    }
  }
}

main().catch((error) => {
  console.error(
    "BOOTSTRAP FAILED:",
    error.message,
  );

  process.exitCode = 1;
});
