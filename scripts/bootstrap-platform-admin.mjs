
import pg from "pg";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import { stdin, stdout } from "node:process";

const TARGET = Object.freeze({
  instance: "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  database: "production",
  host: "127.0.0.1",
  port: 5433,
  bootstrapUser: "platform_bootstrap_admin",
  existingSchema: "foliar_fertilizer",
  platformSchema: "platform_admin",
  platformOwner: "platform_admin_owner",
  platformApp: "platform_admin_app",
});

const EXPECTED_TABLES = [
  "factories",
  "platform_admins",
  "factory_database_configs",
  "factory_provisioning_jobs",
  "factory_audit_logs",
].sort();

function ensure(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function ask(question, hidden = false) {
  ensure(stdin.isTTY, "Interactive terminal required");

  const output = new Writable({
    write(chunk, encoding, callback) {
      if (!hidden) {
        stdout.write(chunk);
      }
      callback();
    },
  });

  const rl = createInterface({
    input: stdin,
    output: hidden ? output : stdout,
    terminal: true,
  });

  try {
    if (hidden) {
      stdout.write(question);
      return await rl.question("");
    }

    return await rl.question(question);
  } finally {
    rl.close();
    stdout.write("\n");
  }
}

async function inspect(client) {
  const { rows: [identity] } = await client.query(`
    SELECT
      current_database() AS database,
      current_user AS username,
      session_user AS session_role,
      has_database_privilege(
        current_user,
        current_database(),
        'CREATE'
      ) AS can_create_schema,
      rolcreaterole AS can_create_role
    FROM pg_roles
    WHERE rolname = current_user
  `);

  ensure(
    identity.database === TARGET.database &&
    identity.username === TARGET.bootstrapUser &&
    identity.session_role === TARGET.bootstrapUser,
    "Database identity mismatch"
  );

  const { rows: schemas } = await client.query(`
    SELECT
      nspname AS schema,
      pg_get_userbyid(nspowner) AS owner
    FROM pg_namespace
    WHERE nspname IN (
      'foliar_fertilizer',
      'platform_admin'
    )
    ORDER BY nspname
  `);

  const { rows: roles } = await client.query(`
    SELECT
      rolname AS role,
      rolcanlogin AS can_login,
      rolcreatedb AS can_create_database,
      rolcreaterole AS can_create_role,
      rolsuper AS is_superuser,
      rolreplication AS can_replicate,
      rolbypassrls AS bypass_rls
    FROM pg_roles
    WHERE rolname IN (
      'platform_admin_owner',
      'platform_admin_app'
    )
    ORDER BY rolname
  `);

  const { rows: tables } = await client.query(`
    SELECT
      c.relname AS table_name,
      pg_get_userbyid(c.relowner) AS owner
    FROM pg_class c
    JOIN pg_namespace n
      ON n.oid = c.relnamespace
    WHERE n.nspname = 'platform_admin'
      AND c.relkind IN ('r', 'p')
    ORDER BY c.relname
  `);

  ensure(
    schemas.some(
      row =>
        row.schema === TARGET.existingSchema &&
        row.owner === "foliar_fertilizer_owner"
    ),
    "Existing factory schema mismatch"
  );

  console.log("\nDATABASE CONNECTION");
  console.table([identity]);

  console.log("\nSCHEMAS");
  console.table(schemas);

  console.log("\nPLATFORM ROLES");
  console.table(roles);

  console.log("\nPLATFORM TABLES");
  console.table(tables);

  return { identity, schemas, roles, tables };
}

function assertFresh(state) {
  ensure(
    state.identity.can_create_schema &&
    state.identity.can_create_role,
    "Bootstrap permissions are insufficient"
  );

  ensure(
    !state.schemas.some(
      row => row.schema === TARGET.platformSchema
    ) &&
    state.roles.length === 0 &&
    state.tables.length === 0,
    "Platform objects already exist. Stop and inspect."
  );
}

async function verify(client, state) {
  ensure(
    state.schemas.some(
      row =>
        row.schema === TARGET.platformSchema &&
        row.owner === TARGET.platformOwner
    ),
    "Platform schema owner mismatch"
  );

  ensure(
    JSON.stringify(
      state.tables.map(row => row.table_name).sort()
    ) === JSON.stringify(EXPECTED_TABLES),
    "Platform table list mismatch"
  );

  ensure(
    state.tables.every(
      row => row.owner === TARGET.platformOwner
    ),
    "Platform table owner mismatch"
  );

  const owner = state.roles.find(
    row => row.role === TARGET.platformOwner
  );

  const app = state.roles.find(
    row => row.role === TARGET.platformApp
  );

  ensure(
    owner && !owner.can_login &&
    app && app.can_login,
    "Platform role configuration mismatch"
  );

  for (const role of [owner, app]) {
    ensure(
      !role.is_superuser &&
      !role.can_create_database &&
      !role.can_create_role &&
      !role.can_replicate &&
      !role.bypass_rls,
      "Unexpected privileged platform role"
    );
  }

  const { rows: [permissions] } = await client.query(`
    SELECT
      has_schema_privilege(
        'platform_admin_app',
        'platform_admin',
        'USAGE'
      ) AS can_use_schema,

      has_schema_privilege(
        'platform_admin_app',
        'platform_admin',
        'CREATE'
      ) AS can_create_objects,

      has_schema_privilege(
        'platform_admin_app',
        'foliar_fertilizer',
        'USAGE'
      ) AS can_access_nan,

      pg_has_role(
        'platform_admin_app',
        'platform_admin_owner',
        'MEMBER'
      ) AS is_owner_member,

      has_column_privilege(
        'platform_admin_app',
        'platform_admin.factories',
        'code',
        'INSERT'
      ) AS can_insert_factory,

      has_column_privilege(
        'platform_admin_app',
        'platform_admin.factories',
        'status',
        'INSERT'
      ) AS can_insert_status,

      has_column_privilege(
        'platform_admin_app',
        'platform_admin.factories',
        'status',
        'UPDATE'
      ) AS can_update_status,

      has_table_privilege(
        'platform_admin_app',
        'platform_admin.factories',
        'DELETE'
      ) AS can_delete_factory
  `);

  console.log("\nPLATFORM PERMISSIONS");
  console.table([permissions]);

  ensure(
    permissions.can_use_schema &&
    permissions.can_insert_factory &&
    !permissions.can_create_objects &&
    !permissions.can_access_nan &&
    !permissions.is_owner_member &&
    !permissions.can_insert_status &&
    !permissions.can_update_status &&
    !permissions.can_delete_factory,
    "Platform permissions verification failed"
  );
}

async function main() {
  const args = process.argv.slice(2);
  const mode = args[0];

  ensure(
    args.length === 1 &&
    ["--check", "--apply", "--verify"].includes(mode),
    "Use --check, --apply or --verify"
  );

  console.log("\nTARGET INSTANCE:", TARGET.instance);
  console.log("DATABASE:", TARGET.database);
  console.log("MODE:", mode);

  const password = await ask(
    "Bootstrap password: ",
    true
  );

  ensure(password.length > 0, "Password required");

  const client = new pg.Client({
    host: TARGET.host,
    port: TARGET.port,
    database: TARGET.database,
    user: TARGET.bootstrapUser,
    password,
    connectionTimeoutMillis: 5000,
    application_name: "platform-admin-bootstrap",
    options:
      "-c search_path=pg_catalog " +
      "-c default_transaction_read_only=on " +
      "-c lock_timeout=5000 " +
      "-c statement_timeout=60000",
  });

  try {
    await client.connect();

    await client.query(
      mode === "--apply"
        ? "BEGIN READ WRITE"
        : "BEGIN READ ONLY"
    );

    if (mode === "--apply") {
      await client.query(
        "SELECT pg_advisory_xact_lock(8100261225)"
      );
    }

    const state = await inspect(client);

    if (mode === "--check") {
      assertFresh(state);

      await client.query("COMMIT");

      console.log("\nBOOTSTRAP PREFLIGHT PASSED");
      console.log("No database changes were made.");
      return;
    }

    if (mode === "--verify") {
      await verify(client, state);

      await client.query("COMMIT");

      console.log("\nPLATFORM VERIFICATION PASSED");
      return;
    }

    assertFresh(state);

    const confirmation = await ask(
      "Confirm successful backup and verified proxy " +
      "routing. Type APPLY platform_admin: "
    );

    ensure(
      confirmation === "APPLY platform_admin",
      "Installation cancelled"
    );

    const sql = await readFile(
      new URL(
        "../migrations/platform/0001_platform_registry.up.sql",
        import.meta.url
      ),
      "utf8"
    );

    ensure(
      /^\s*BEGIN\s*;/i.test(sql) &&
      /COMMIT\s*;\s*$/i.test(sql),
      "Unexpected migration transaction format"
    );

    const migration = sql
      .replace(/^\s*BEGIN\s*;/i, "")
      .replace(/COMMIT\s*;\s*$/i, "");

    await client.query(`
      CREATE ROLE platform_admin_owner
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS
      NOINHERIT
    `);

    await client.query(`
      CREATE ROLE platform_admin_app
      LOGIN
      PASSWORD NULL
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOREPLICATION
      NOBYPASSRLS
      NOINHERIT
    `);

    await client.query(`
      GRANT platform_admin_owner
      TO platform_bootstrap_admin
      WITH SET TRUE
    `);

    await client.query(migration);

    await client.query("RESET ROLE");

    const installed = await inspect(client);

    await verify(client, installed);

    await client.query("COMMIT");

    console.log("\nPLATFORM BOOTSTRAP COMPLETED");
    console.log("Schema and five tables installed.");
    console.log("Runtime password is not configured yet.");

  } catch (error) {
    await client.query("ROLLBACK")
      .catch(() => undefined);

    throw error;
  } finally {
    await client.end()
      .catch(() => undefined);
  }
}

main().catch(error => {
  console.error(
    "\nBOOTSTRAP FAILED:",
    error instanceof Error
      ? error.message
      : "Unknown error"
  );

  process.exitCode = 1;
});
