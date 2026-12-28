import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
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
        files.length,
      );
      await assert.rejects(
        isMigrationApplied(client, id, files[0].file, "changed"),
        /APPLIED_MIGRATION_CHECKSUM_MISMATCH/,
      );
      const { rows } = await query(`SELECT tablename, tableowner,
      has_table_privilege('${app}', format('%I.%I', schemaname, tablename), 'SELECT') AS readable
      FROM pg_tables WHERE schemaname='${schema}'`);
      assert.equal(rows.length, 66);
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
        finished_goods_movement_reports: ["SELECT", "INSERT", "UPDATE"],
        finished_goods_movement_report_lines: ["SELECT", "INSERT", "DELETE"],
        production_pending_packing_items: ["SELECT", "INSERT", "UPDATE"],
        production_pending_packing_movements: ["SELECT", "INSERT", "UPDATE"],
        production_pending_packing_history: ["SELECT", "INSERT"],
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
      await query(`INSERT INTO ${schema}.app_users(firebase_uid,email,display_name)
        VALUES ('user1','one@example.invalid','Test')`);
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
      const {schema} = local;
      assert.deepEqual((await query(`SELECT prefix,year_format,sequence_digits,use_warehouse_code
        FROM ${schema}.document_number_settings WHERE document_type='finished_goods_movements'`)).rows,
        [{prefix:"FGM", year_format:"YY", sequence_digits:3, use_warehouse_code:false}]);
      await query(`INSERT INTO ${schema}.r_qc_receiving_sheet_lines
        (sheet_id,line_no,material_code,material_name,supplier_code,quantity,unit,weight,contamination,physical,color)
        SELECT id,1,'RM','${schema}','S',1,'kg','pass','pass','pass','pass'
        FROM ${schema}.m_qc_receiving_sheet WHERE document_number='TEST-1'`);
      assert.deepEqual((await query(`SELECT material_name FROM ${schema}.r_qc_receiving_sheet_lines`)).rows,
        [{material_name:schema}]);
      const insertReport = `INSERT INTO ${schema}.finished_goods_movement_reports
        (id,report_date,product_type,created_by,updated_by,document_no)
        SELECT gen_random_uuid(),current_date,'FACTORY',id,id,'FGM2612001' FROM ${schema}.app_users`;
      await query(insertReport);
      await assert.rejects(query(insertReport.replace("FACTORY","ODM")), {code:"23505"});
      await assert.rejects(query(insertReport.replace("FGM2612001","FGM2612002")), {code:"23505"});
      await query(`INSERT INTO ${schema}.finished_goods_movement_report_lines
        (report_id,line_no,product_name,unit,opening_quantity,produced_quantity,issued_quantity)
        SELECT id,1,'${schema}','kg',2.1,4,1.5 FROM ${schema}.finished_goods_movement_reports`);
      assert.deepEqual((await query(`SELECT product_name,remaining_quantity FROM ${schema}.finished_goods_movement_report_lines`)).rows,
        [{product_name:schema,remaining_quantity:"4.600"}]);
      for (const sql of [
        `SELECT * FROM ${other.schema}.finished_goods_movement_reports`,
        `UPDATE ${other.schema}.finished_goods_movement_reports SET revision=2`,
        `DELETE FROM ${other.schema}.finished_goods_movement_report_lines`,
        `SELECT material_name FROM ${other.schema}.r_qc_receiving_sheet_lines`,
        `SELECT code,name FROM ${other.schema}.m_stock_raw_material_codes`,
        `DELETE FROM ${schema}.finished_goods_movement_reports`,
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
    await t.test("original Foliar 0034–0041 preserve old QC lines and backfill existing reports only in scratch", async () => {
      // Minimal pre-0034 dependencies in this cluster only. Never run legacy bootstrap.
      await query(`CREATE ROLE foliar_fertilizer_owner NOLOGIN;
        CREATE ROLE foliar_fertilizer_app NOLOGIN;
        CREATE SCHEMA foliar_fertilizer AUTHORIZATION foliar_fertilizer_owner;
        SET ROLE foliar_fertilizer_owner;
        GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
        SET search_path = pg_catalog, foliar_fertilizer;
        CREATE TABLE foliar_fertilizer.r_qc_receiving_sheet_lines(material_code text);
        INSERT INTO foliar_fertilizer.r_qc_receiving_sheet_lines VALUES ('RM1');
        CREATE TABLE foliar_fertilizer.app_users(id bigint PRIMARY KEY);
        INSERT INTO foliar_fertilizer.app_users VALUES (1);
        CREATE TABLE foliar_fertilizer.app_roles(id bigint PRIMARY KEY,code text,is_active boolean);
        INSERT INTO foliar_fertilizer.app_roles VALUES (1,'factory_admin',true);
        CREATE TABLE foliar_fertilizer.app_modules(module_key text PRIMARY KEY,title text,
          group_key text,href text UNIQUE,sort_order int,is_active boolean DEFAULT true);
        CREATE TABLE foliar_fertilizer.app_role_modules(role_id bigint,module_key text);
        CREATE TABLE foliar_fertilizer.document_number_settings(document_type text PRIMARY KEY
          REFERENCES foliar_fertilizer.app_modules(module_key),prefix text,year_format text,
          sequence_digits int,use_warehouse_code boolean);
        CREATE TABLE foliar_fertilizer.document_number_counters(document_type text,period_key text,
          scope_key text,last_seq int,PRIMARY KEY(document_type,period_key,scope_key))`);
      const apply = file => query(readFileSync(new URL("../migrations/"+file+".up.sql",import.meta.url),"utf8"));
      await apply("0034_qc_receiving_sheet_material_name");
      await apply("0035_finished_goods_movement_reports");
      await query(`INSERT INTO foliar_fertilizer.finished_goods_movement_reports
        (id,report_date,product_type,created_by,updated_by,deleted_at) VALUES
        (gen_random_uuid(),'2026-12-28','FACTORY',1,1,NULL),
        (gen_random_uuid(),'2026-12-27','FACTORY',1,1,now())`);
      await apply("0036_finished_goods_movement_document_numbers");
      assert.deepEqual((await query("SELECT * FROM foliar_fertilizer.r_qc_receiving_sheet_lines")).rows,
        [{material_code:"RM1",material_name:""}]);
      assert.deepEqual((await query("SELECT document_no FROM foliar_fertilizer.finished_goods_movement_reports ORDER BY report_date")).rows,
        [{document_no:"FGM2612001"},{document_no:"FGM2612002"}]);
      assert.deepEqual((await query("SELECT last_seq FROM foliar_fertilizer.document_number_counters WHERE period_key='202612' AND document_type='finished_goods_movements'")).rows,
        [{last_seq:2}]);
      await query(`CREATE TABLE foliar_fertilizer.r_material_issue_items(damaged_quantity numeric, additional_quantity numeric);
        INSERT INTO foliar_fertilizer.r_material_issue_items VALUES (1,0),(0,1);
        CREATE TABLE foliar_fertilizer.production_v1_documents(id uuid);
        CREATE TABLE foliar_fertilizer.qc_documents(id uuid DEFAULT gen_random_uuid(),kind text,payload jsonb,deleted_at timestamptz);
        CREATE TABLE foliar_fertilizer.organic_documents(LIKE foliar_fertilizer.qc_documents INCLUDING DEFAULTS,document_date date);
        INSERT INTO foliar_fertilizer.app_modules(module_key) VALUES ('material_receiving_inspection'),
          ('organic_extraction_material_ledger'),('effervescent_material_ledger'),('lab_sample_receiving');
        INSERT INTO foliar_fertilizer.qc_documents(kind,payload) VALUES
          ('material_receiving_inspection','{"receive_date":"2026-11-01","doc_no":"PO-1"}'),
          ('lab_sample_receiving','{"created_at":"2026-11-30T20:00:00Z"}');
        INSERT INTO foliar_fertilizer.organic_documents(kind,payload,document_date)
          VALUES ('organic_extraction_material_ledger','{}','2026-11-01')`);
      await apply("0037_material_issue_item_flags");
      await apply("0038_finished_goods_movement_group_code");
      await apply("0039_warehouse_ledger_document_numbers");
      await apply("0040_lab_sample_receiving_document_numbers");
      await apply("0041_production_pending_packing");
      assert.deepEqual((await query("SELECT is_damaged,is_additional FROM foliar_fertilizer.r_material_issue_items ORDER BY damaged_quantity")).rows,
        [{is_damaged:false,is_additional:true},{is_damaged:true,is_additional:false}]);
      assert.equal((await query("SELECT group_code FROM foliar_fertilizer.finished_goods_movement_report_lines")).rowCount,0);
      assert.deepEqual((await query("SELECT payload FROM foliar_fertilizer.qc_documents ORDER BY kind")).rows.map(r=>r.payload.doc_no),
        ["LAB-2612001","PO-1"]);
      assert.equal((await query("SELECT payload->>'document_no' AS no FROM foliar_fertilizer.qc_documents WHERE kind='material_receiving_inspection'")).rows[0].no,"MRI-2611001");
      assert.equal((await query("SELECT payload->>'doc_no' AS no FROM foliar_fertilizer.organic_documents")).rows[0].no,"EXM-2611001");
      await query("SET ROLE foliar_fertilizer_app");
      await query("SELECT id FROM foliar_fertilizer.production_pending_packing_history");
      await query("RESET ROLE; RESET search_path");
    });
  } finally {
    await client.end();
  }
});
