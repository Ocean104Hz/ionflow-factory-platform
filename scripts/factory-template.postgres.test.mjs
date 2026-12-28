import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import {
  scratchDatabase,
  templateSnapshot,
} from "./fixtures/factory-postgres.mjs";
import { buildFactoryDatabaseNames } from "../src/server/platform-admin/provisioning/factory-naming.ts";
import { verifyCatalog } from "../src/server/platform-admin/provisioning/database-contract.ts";
import { extractMigrationBody } from "../src/server/platform-admin/provisioning/migration-runner.ts";
import {
  createMigrationHistory,
  isMigrationApplied,
  recordAppliedMigration,
} from "../src/server/platform-admin/provisioning/migration-history.ts";

test("factory templates on disposable PostgreSQL", async (t) => {
  if (!process.env.PG18_BIN)
    return t.skip("Set PG18_BIN to run with disposable PostgreSQL 18");
  const files = templateSnapshot();
  const connect = await scratchDatabase(t);
  const client = await connect();
  const query = (sql) => client.query(sql);
  try {
    const version = (await query("SHOW server_version")).rows[0].server_version;
    t.diagnostic(version);
    assert.match(version, /^18\./);
    async function createFactory(id, testRollback) {
      const {
        schemaName: schema,
        ownerRole: owner,
        appRole: app,
      } = buildFactoryDatabaseNames(id);
      await query(`CREATE ROLE ${owner} NOLOGIN NOINHERIT;
      CREATE ROLE ${app} NOLOGIN NOINHERIT;
      CREATE SCHEMA ${schema} AUTHORIZATION ${owner};
      SET ROLE ${owner};
      GRANT USAGE ON SCHEMA ${schema} TO ${app};
      ALTER DEFAULT PRIVILEGES REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC;
      RESET ROLE`);
      async function migrate(rollback = false, replay = false) {
        await query("BEGIN");
        await query(`SET LOCAL ROLE ${owner}`);
        if (!replay) await createMigrationHistory(client, id);
        for (const { file, sql, checksum } of files) {
          await query(
            `SET LOCAL ROLE ${owner}; SET LOCAL search_path TO pg_catalog, ${schema}`,
          );
          if (await isMigrationApplied(client, id, file, checksum)) continue;
          try {
            await query(
              extractMigrationBody(
                sql
                  .replaceAll("__FACTORY_OWNER__", owner)
                  .replaceAll("__FACTORY_APP__", app)
                  .replaceAll("__FACTORY_SCHEMA__", schema),
              ),
            );
          } catch (err) {
            throw new Error(file + ": " + err.message, { cause: err });
          }
          await recordAppliedMigration(client, id, file, checksum);
        }
        if (rollback) {
          await assert.rejects(query("SELECT 1/0"), { code: "22012" });
          await query("ROLLBACK");
        } else await query("COMMIT");
      }
      if (testRollback) {
        await migrate(true);
        assert.equal(
          (
            await query(
              `SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='${schema}'`,
            )
          ).rows[0].n,
          0,
        );
      }
      await migrate();
      await migrate(false, true);
      await query("BEGIN READ ONLY");
      await verifyCatalog(client, buildFactoryDatabaseNames(id));
      await query("ROLLBACK");
      assert.equal(
        (
          await query(
            `SELECT count(*)::int AS n FROM ${schema}._platform_migrations`,
          )
        ).rows[0].n,
        38,
      );
      await assert.rejects(
        isMigrationApplied(client, id, files[0].file, "changed"),
        /APPLIED_MIGRATION_CHECKSUM_MISMATCH/,
      );
      const { rows } = await query(`SELECT tablename, tableowner,
      has_table_privilege('${app}', format('%I.%I', schemaname, tablename), 'SELECT') AS readable
      FROM pg_tables WHERE schemaname='${schema}'`);
      assert.equal(rows.length, 61);
      for (const row of rows) {
        assert.equal(row.tableowner, owner);
        assert.equal(
          row.readable,
          !["_platform_migrations", "qc_receiving_document_numbers"].includes(
            row.tablename,
          ),
          row.tablename,
        );
      }
      for (const [table, rights] of Object.entries({
        m_material_issues: ["SELECT", "INSERT", "UPDATE"],
        r_material_issue_items: ["SELECT", "INSERT", "DELETE"],
        r_material_issue_history: ["SELECT", "INSERT"],
        _platform_migrations: [],
        qc_receiving_document_numbers: [],
      })) {
        const { rows: grants } = await client.query(
          `SELECT p FROM unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE','REFERENCES','TRIGGER','MAINTAIN']) p
         WHERE has_table_privilege($1::name, $2::text, p)`,
          [app, schema + "." + table],
        );
        assert.deepEqual(
          grants.map((r) => r.p),
          rights,
          table,
        );
      }
      return { schema, app };
    }
    const a = await createFactory(randomUUID(), true);
    const b = await createFactory(randomUUID(), false);
    await query("CREATE TABLE public.fixture_legacy(id int)");
    for (const [local, other] of [
      [a, b],
      [b, a],
    ]) {
      await query(`SET ROLE ${local.app}`);
      assert.equal((await query("SELECT has_schema_privilege('public','USAGE') AS lookup")).rows[0].lookup, true);
      await query(`SELECT id FROM ${local.schema}.m_material_issues`);
      // The same document number must work independently in both schemas.
      await query(`INSERT INTO ${local.schema}.m_qc_receiving_sheet
        (id, document_number, document_date, created_by)
        VALUES (gen_random_uuid(), 'TEST-1', current_date, 'test')`);
      await assert.rejects(
        query(`INSERT INTO ${local.schema}.m_qc_raw_material
        (id, document_number, document_date, location_snapshot, lot_number, sender_snapshot, material_snapshot)
        VALUES (gen_random_uuid(), ' test-1 ', current_date, 'test', 'lot', 'test', 'test')`),
        { code: "23505" },
      );
      for (const sql of [
        "SELECT * FROM public.fixture_legacy",
        "CREATE TABLE public.unexpected (id int)",
        `SELECT * FROM ${other.schema}.app_users`,
        `UPDATE ${other.schema}.app_users SET is_active=false`,
        `INSERT INTO ${other.schema}.app_roles DEFAULT VALUES`,
        `CREATE TABLE ${local.schema}.unexpected (id int)`,
        `SELECT * FROM ${local.schema}._platform_migrations`,
        `DELETE FROM ${local.schema}._platform_migrations`,
        `DELETE FROM ${local.schema}.r_material_issue_history`,
        `SELECT * FROM ${local.schema}.qc_receiving_document_numbers`,
        `SELECT ${local.schema}.qc_receiving_reserve_number()`,
      ])
        await assert.rejects(query(sql), { code: "42501" });
      await query("RESET ROLE");
    }
  } finally {
    await client.end();
  }
});
