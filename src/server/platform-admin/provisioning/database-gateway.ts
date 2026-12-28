import "server-only";
import { unsafePublicAccess } from "../../factory-runtime/public-access.ts";

import type { PoolClient } from "pg";
import type { FactoryProvisioningGateway } from "./database-backend.ts";
import { verifyCatalog } from "./database-contract.ts";
import { inspectRuntimeLogin } from "../../factory-runtime/runtime-role.ts";
import {
  buildFactoryDatabaseNames,
  type FactoryDatabaseNames,
} from "./factory-naming.ts";
import {
  createMigrationHistory,
  recordAppliedMigration,
} from "./migration-history.ts";
import {
  prepareFactoryMigrations,
  type PreparedMigration,
} from "./migration-runner.ts";
import { checkProvisionerConnection } from "./provisioner-connection.ts";
import { activateJobRole } from "./job-identity.ts";
import { getJobPool, roles } from "./job-pools.ts";

export {
  checkProvisionerConnection,
  closeProvisionerConnection,
} from "./provisioner-connection.ts";

type Plan = {
  factoryId: string;
  names: FactoryDatabaseNames;
  migrations: PreparedMigration[];
};

async function prepare(id: string): Promise<Plan> {
  const factoryId = id.trim().toLowerCase();
  const names = buildFactoryDatabaseNames(factoryId);
  const migrations = await prepareFactoryMigrations(factoryId);
  if (!migrations.length) throw new Error("FACTORY_MIGRATIONS_EMPTY");
  return { factoryId, names, migrations };
}

async function inspect(client: PoolClient, names: FactoryDatabaseNames) {
  const {
    rows: [state],
  } = await client.query(
    `
    SELECT n.oid IS NOT NULL AS schema_exists,
           o.oid IS NOT NULL AS owner_exists,
           a.oid IS NOT NULL AS app_exists,
           n.nspowner = o.oid AS owned,
           pg_has_role(current_user, o.oid, 'SET') AS can_set_owner,
           NOT EXISTS (
             SELECT 1 FROM pg_roles r WHERE r.oid IN (o.oid, a.oid)
               AND (r.rolcanlogin OR r.rolsuper OR r.rolcreatedb OR r.rolcreaterole
                 OR r.rolreplication OR r.rolbypassrls OR r.rolinherit)
           ) AND NOT EXISTS (
             SELECT 1 FROM pg_auth_members m
             WHERE m.member IN (o.oid, a.oid)
                OR (m.roleid IN (o.oid, a.oid)
                  AND NOT (m.roleid=a.oid AND m.member=coalesce(to_regrole($1 || '_login')::oid,0))
                  AND (m.member <> current_user::regrole OR m.inherit_option
                    OR (m.roleid = a.oid AND m.set_option)))
           ) AS safe_roles,
           has_schema_privilege(a.oid, n.oid, 'USAGE')
             AND NOT has_schema_privilege(a.oid, n.oid, 'CREATE')
             AND NOT has_database_privilege(a.oid, current_database(), 'CREATE')
             AND NOT has_database_privilege(o.oid, current_database(), 'CREATE')
             AND NOT EXISTS (
               SELECT 1 FROM pg_namespace other
               WHERE other.oid <> n.oid AND other.nspname !~ '^pg_'
                 AND other.nspname NOT IN ('information_schema','public')
                 AND (has_schema_privilege(a.oid, other.oid, 'USAGE, CREATE')
                   OR has_schema_privilege(o.oid, other.oid, 'USAGE, CREATE'))
             ) AND NOT EXISTS (SELECT FROM pg_namespace pub CROSS JOIN (VALUES (o.oid),(a.oid)) guarded(id)
        WHERE pub.nspname='public' AND (${unsafePublicAccess})) AS isolated
    FROM (VALUES (1)) AS base(i)
    LEFT JOIN pg_namespace n ON n.nspname = $1::text
    LEFT JOIN pg_roles o ON o.rolname = $2
    LEFT JOIN pg_roles a ON a.rolname = $3
  `,
    [names.schemaName, names.ownerRole, names.appRole],
  );
  const hasLogin = await inspectRuntimeLogin(client, names);
  if (
    !hasLogin &&
    !state.schema_exists &&
    !state.owner_exists &&
    !state.app_exists
  )
    return "absent";
  if (!state.schema_exists || !state.owner_exists || !state.app_exists) {
    throw new Error("FACTORY_DATABASE_PARTIAL_STATE");
  }
  if (!state.owned || !state.can_set_owner || !state.safe_roles) {
    throw new Error("FACTORY_DATABASE_OWNERSHIP_INVALID");
  }
  if (!state.isolated) throw new Error("FACTORY_PERMISSIONS_INVALID");
  return "present";
}

async function createFresh(client: PoolClient, plan: Plan) {
  const {
    names: { schemaName, ownerRole, appRole },
    factoryId,
    migrations,
  } = plan;
  // Only UUID-derived identifiers reach these statements. No IF NOT EXISTS or
  // cleanup DDL: a collision must abort the entire transaction.
  await client.query(`CREATE ROLE "${ownerRole}" NOLOGIN NOINHERIT`);
  await client.query(`CREATE ROLE "${appRole}" NOLOGIN NOINHERIT`);
  await client.query(
    `GRANT "${ownerRole}" TO CURRENT_USER WITH SET TRUE, INHERIT FALSE`,
  );
  await client.query(
    `CREATE SCHEMA "${schemaName}" AUTHORIZATION "${ownerRole}"`,
  );
  await client.query(`SET LOCAL ROLE "${ownerRole}"`);
  await client.query(`REVOKE ALL ON SCHEMA "${schemaName}" FROM PUBLIC`);
  await client.query(`GRANT USAGE ON SCHEMA "${schemaName}" TO "${appRole}"`);
  await client.query(
    "ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC",
  );
  await client.query(`SET LOCAL ROLE "${roles.provisioner}"`);
  if ((await inspect(client, plan.names)) !== "present")
    throw new Error("FACTORY_SCHEMA_INVALID");

  await client.query(`SET LOCAL ROLE "${ownerRole}"`);
  await createMigrationHistory(client, factoryId);
  for (const migration of migrations) {
    await client.query(
      `SET LOCAL search_path TO pg_catalog, "${schemaName}", pg_temp`,
    );
    await client.query(migration.sql);
    await client.query(`SET LOCAL ROLE "${ownerRole}"`);
    await recordAppliedMigration(
      client,
      factoryId,
      migration.file,
      migration.checksum,
    );
  }
  // Verify the untouched template before adding the business DML grants.
  // Only for a new database, never repair grants during reconciliation.
  await verifyCatalog(client, plan.names, "template");
  // Initial application configuration only. Preserve the legacy seed and all
  // existing factories. Demo stores have no tenant persistence or authorization.
  const hidden = await client.query(`UPDATE "${schemaName}".app_modules SET is_active=false
    WHERE is_active AND module_key IN ('inventory','equipment','repair_requests','maintenance_work','maintenance_reports')`);
  if (hidden.rowCount !== 5) throw new Error("FACTORY_MODULE_SEED_INVALID");
  await client.query(`INSERT INTO "${schemaName}".app_modules(module_key,title,group_key,href,sort_order) VALUES
    ('stock_raw_material_codes','ทะเบียนรหัสวัตถุดิบ RM','WAREHOUSE','/stock_raw_material_codes',201),
    ('stock_customer_materials','วัสดุคงเหลือลูกค้า','WAREHOUSE','/stock_customer_materials',202),
    ('production_pending_packing','สินค้ารอบรรจุ','PRODUCTION','/production_pending_packing',203)`);
  const assigned = await client.query(`INSERT INTO "${schemaName}".app_role_modules(role_id,module_key)
    SELECT r.id,m.module_key FROM "${schemaName}".app_roles r CROSS JOIN "${schemaName}".app_modules m
    WHERE r.is_active AND r.is_system AND r.code='factory_admin'
      AND m.module_key IN ('stock_raw_material_codes','stock_customer_materials','production_pending_packing')`);
  if (assigned.rowCount !== 3) throw new Error("FACTORY_MODULE_GRANTS_INVALID");
  await client.query(`GRANT DELETE ON TABLE
    "${schemaName}".settings_masters, "${schemaName}".m_stock_items,
    "${schemaName}".m_stock_documents, "${schemaName}".r_stock_document_lines TO "${appRole}"`);
  await client.query(`GRANT INSERT, UPDATE, DELETE ON TABLE
    "${schemaName}".m_stock_raw_material_codes TO "${appRole}"`);
  await client.query(`SET LOCAL ROLE "${roles.provisioner}"`);
  await client.query("SET LOCAL search_path TO pg_catalog, pg_temp");
}

async function verifyComplete(client: PoolClient, plan: Plan) {
  const { names, migrations } = plan;
  // Check object types, owners, grants and constraints before selecting from
  // any existing tenant object. Never try to patch an unfamiliar schema.
  const tableCount = await verifyCatalog(client, names, "runtime");
  await client.query(`SET LOCAL ROLE "${names.ownerRole}"`);
  const { rows } = await client.query<{ filename: string; checksum: string }>(`
    SELECT filename, checksum FROM "${names.schemaName}"."_platform_migrations"
    LIMIT ${migrations.length + 1}
  `);
  const history = new Map(rows.map((row) => [row.filename, row.checksum]));
  if (rows.length !== migrations.length || history.size !== migrations.length) {
    throw new Error("FACTORY_MIGRATION_COUNT_INVALID");
  }
  for (const { file, checksum } of migrations) {
    if (history.get(file) !== checksum)
      throw new Error(`FACTORY_MIGRATION_INVALID: ${file}`);
  }
  await client.query(`SET LOCAL ROLE "${roles.provisioner}"`);
  return {
    schemaName: names.schemaName,
    tableCount,
    migrationCount: history.size,
  };
}

class CommitUncertain extends Error {}
class DatabaseAbsent extends Error {}

// The access transaction holds the same lock through the membership write.
export async function lockVerifiedDatabase(
  client: PoolClient,
  factoryId: string,
) {
  const plan = await prepare(factoryId);
  await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [
    plan.names.schemaName,
  ]);
  if ((await inspect(client, plan.names)) !== "present")
    throw new DatabaseAbsent("FACTORY_DATABASE_ABSENT");
  await verifyComplete(client, plan);
  return plan.names;
}

async function transact(plan: Plan, create: boolean) {
  const client = await getJobPool("provisioner").connect();
  let discard = false;
  // pg-pool removes its idle error listener during checkout. A socket failure
  // can emit an error as well as rejecting the in-flight query.
  const onDisconnect = () => {
    discard = true;
  };
  client.on("error", onDisconnect);
  try {
    // READ COMMITTED gives the inspection after a lock wait a fresh snapshot.
    await client.query(
      create
        ? "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE"
        : "BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY",
    );
    await activateJobRole(client, "provisioner");
    await client.query(
      "SELECT pg_advisory_xact_lock(hashtextextended($1, 0))",
      [plan.names.schemaName],
    );
    const state = await inspect(client, plan.names);
    if (state === "absent") {
      if (!create) throw new DatabaseAbsent("FACTORY_DATABASE_ABSENT");
      await createFresh(client, plan);
      if ((await inspect(client, plan.names)) !== "present")
        throw new Error("FACTORY_SCHEMA_INVALID");
    }
    const result = await verifyComplete(client, plan);
    if (state === "present") {
      await client.query("ROLLBACK");
      return result;
    }
    // A dropped acknowledgement is not proof of rollback. Discard the
    // connection before checking the outcome under the same lock.
    let command;
    try {
      ({ command } = await client.query("COMMIT"));
    } catch {
      discard = true;
      throw new CommitUncertain("FACTORY_COMMIT_UNCERTAIN");
    }
    if (command !== "COMMIT") throw new Error("FACTORY_COMMIT_NOT_CONFIRMED");
    return result;
  } catch (error) {
    if (!discard) {
      try {
        await client.query("ROLLBACK");
      } catch {
        discard = true;
      }
    }
    throw error;
  } finally {
    client.removeListener("error", onDisconnect);
    client.release(discard);
  }
}

export async function verifyFactoryDatabase(factoryId: string) {
  return transact(await prepare(factoryId), false);
}

export const factoryProvisioningGateway: FactoryProvisioningGateway = {
  assertReady: checkProvisionerConnection,

  async provision(factoryId) {
    const plan = await prepare(factoryId);
    try {
      await transact(plan, true);
    } catch (error) {
      if (!(error instanceof CommitUncertain)) throw error;
      // One read-only reconciliation. A missing or unverifiable target
      // never triggers a second write in this call.
      try {
        await transact(plan, false);
      } catch (verificationError) {
        if (verificationError instanceof DatabaseAbsent) {
          throw new Error("FACTORY_COMMIT_NOT_APPLIED");
        }
        throw error;
      }
    }
    return {
      factoryId: plan.factoryId,
      ...plan.names,
      migrationCount: plan.migrations.length,
    };
  },
};
