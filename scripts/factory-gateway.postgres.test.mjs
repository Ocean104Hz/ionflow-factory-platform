import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  scratchDatabase,
  templateSnapshot,
} from "./fixtures/factory-postgres.mjs";
import { buildFactoryDatabaseNames as names } from "../src/server/platform-admin/provisioning/factory-naming.ts";
import { extractMigrationBody } from "../src/server/platform-admin/provisioning/migration-runner.ts";
import { roles } from "../src/server/platform-admin/provisioning/job-pools.ts";
import { installTestIdentities } from "./fixtures/job-identities.mjs";

test("transactional provisioning on isolated PostgreSQL 18", async (t) => {
  if (!process.env.PG18_BIN)
    return t.skip("Set PG18_BIN for the disposable database");
  assert.equal(
    typeof t.mock.module,
    "function",
    "Run with --experimental-test-module-mocks",
  );
  const files = templateSnapshot();
  const connect = await scratchDatabase(t);
  const admin = await connect();
  const identities = await installTestIdentities(admin, connect).catch(
    async (error) => {
      await admin.end();
      throw error;
    },
  );
  const worker = identities.worker();
  const pending = [];
  const releases = [];
  let fault;
  let writes = 0;
  let migrations = 0;
  // Only these two boundaries are replaced. No production env, login or flag.
  const pool = {
    async connect() {
      if (fault === "unreachable") throw new Error("reconciliation offline");
      const session = identities.provisioner();
      const client = await session.connect();
      return {
        on: client.on.bind(client),
        removeListener: client.removeListener.bind(client),
        async query(sql, params) {
          if (sql.includes("CREATE ROLE")) writes++;
          if (
            sql.includes("INSERT INTO") &&
            sql.includes("_platform_migrations")
          )
            migrations++;
          if (fault === "rollback" && sql === "ROLLBACK")
            throw new Error("rollback offline");
          if (fault === "rollback" && sql.startsWith("CREATE SCHEMA"))
            return client.query("SELECT 1/0");
          if (
            fault === "migration" &&
            sql.includes("CREATE TABLE") &&
            sql.includes(".warehouse_receipt_images")
          ) {
            return client.query("SELECT 1/0");
          }
          if (sql === "COMMIT" && fault === "before") {
            await client.end();
            throw new Error("simulated disconnect before commit");
          }
          const result = await client.query(sql, params);
          if (
            fault === "verification" &&
            sql.includes("CREATE TABLE") &&
            sql.includes(".warehouse_receipt_images")
          ) {
            const {
              rows: [{ schema }],
            } = await client.query(
              "SELECT replace(current_user::text, '_owner', '') AS schema",
            );
            await client.query(
              `ALTER TABLE ${schema}.warehouse_receipt_images ADD COLUMN unexpected integer`,
            );
          }
          if (sql === "COMMIT" && (fault === "after" || fault === "lost")) {
            if (fault === "lost") fault = "unreachable";
            client.emit("error", new Error("lost socket"));
            throw new Error("simulated lost acknowledgement");
          }
          return result;
        },
        release(discard) {
          releases.push(discard);
          client.release(discard);
          pending.push(session.end());
        },
      };
    },
  };
  const dir = "../src/server/platform-admin/provisioning/";
  t.mock.module(dir + "job-pools.ts", {
    exports: {
      roles,
      getJobPool: (kind) => (kind === "worker" ? worker : pool),
      closeJobPool: assert.fail,
    },
  });
  t.mock.module(dir + "migration-runner.ts", {
    exports: {
      prepareFactoryMigrations(id) {
        const n = names(id);
        return files.map(({ file, checksum, sql }) => ({
          file,
          checksum,
          sql: extractMigrationBody(
            sql
              .replaceAll("__FACTORY_OWNER__", n.ownerRole)
              .replaceAll("__FACTORY_APP__", n.appRole)
              .replaceAll("__FACTORY_SCHEMA__", n.schemaName),
          ),
        }));
      },
    },
  });
  const { factoryProvisioningGateway: gateway, verifyFactoryDatabase } =
    await import(dir + "database-gateway.ts");
  const { withProvisioningTransaction } = await import(
    dir + "provisioning-database.ts"
  );
  const query = (sql) => admin.query(sql);
  async function assertAbsent(id) {
    const n = names(id);
    const {
      rows: [row],
    } = await query(`SELECT to_regnamespace('${n.schemaName}') AS schema,
      to_regrole('${n.ownerRole}') AS owner, to_regrole('${n.appRole}') AS app`);
    assert.deepEqual(row, { schema: null, owner: null, app: null });
  }
  try {
    await gateway.assertReady();
    await t.test(
      "real logins cannot read registry, create schemas directly or assume each other's role",
      async () => {
        for (const kind of ["worker", "provisioner"]) {
          const session = identities[kind]();
          const login = await session.connect();
          const opposite = kind === "worker" ? roles.provisioner : roles.worker;
          try {
            await assert.rejects(
              login.query("SELECT * FROM platform_admin.factories"),
              { code: "42501" },
            );
            await assert.rejects(login.query(`SET ROLE ${opposite}`), {
              code: "42501",
            });
            assert.equal((await login.query(
              "SELECT pg_has_role(current_user,$1::name,'MEMBER WITH ADMIN OPTION') AS delegate",
              [roles[kind]],
            )).rows[0].delegate, false);
            await login.query("BEGIN READ WRITE");
            await assert.rejects(login.query("CREATE SCHEMA unexpected"), {
              code: "42501",
            });
            await login.query("ROLLBACK");
            await login.query("BEGIN READ ONLY");
            await login.query(`SET LOCAL ROLE ${roles[kind]}`);
            await assert.rejects(
              login.query("SELECT * FROM platform_admin.platform_admins"),
              { code: "42501" },
            );
            await login.query("ROLLBACK");
            assert.equal(
              (await login.query("SELECT current_user")).rows[0].current_user,
              roles[kind] + "_login",
            );
          } finally {
            login.release();
            await session.end();
          }
        }
      },
    );
    await t.test(
      "worker uses a real isolated login and SET LOCAL ROLE",
      async () => {
        const result = await withProvisioningTransaction(async (client) => {
          await client.query(
            "SELECT id FROM platform_admin.factory_provisioning_jobs",
          );
          return (await client.query("SELECT current_user,session_user"))
            .rows[0];
        }, "write");
        assert.deepEqual(result, {
          current_user: roles.worker,
          session_user: roles.worker + "_login",
        });
        assert.equal(
          (await worker.query("SELECT current_user")).rows[0].current_user,
          roles.worker + "_login",
        );
        await assert.rejects(
          withProvisioningTransaction((client) =>
            client.query("UPDATE platform_admin.factories SET name='other'"),
          ),
          { code: "25006" },
        );
        await assert.rejects(
          withProvisioningTransaction(
            (client) =>
              client.query("UPDATE platform_admin.factories SET name='other'"),
            "write",
          ),
          { code: "42501" },
        );
        assert.equal(
          (await worker.query("SELECT current_user")).rows[0].current_user,
          roles.worker + "_login",
        );
      },
    );
    await t.test(
      "worker refuses extra column grants, missing grants and unsafe membership before callbacks",
      async () => {
        const denied = async (grant, restore, reason) => {
          await query(grant);
          try {
            await assert.rejects(
              withProvisioningTransaction(assert.fail),
              reason,
            );
          } finally {
            await query(restore);
          }
        };
        await denied(
          "GRANT UPDATE(name) ON platform_admin.factories TO platform_provisioning_worker",
          "REVOKE UPDATE(name) ON platform_admin.factories FROM platform_provisioning_worker",
          /INVALID_WORKER_GRANTS/,
        );
        await denied(
          "REVOKE SELECT ON platform_admin.factories FROM platform_provisioning_worker",
          "GRANT SELECT ON platform_admin.factories TO platform_provisioning_worker",
          /INVALID_WORKER_GRANTS/,
        );
        await denied(
          "GRANT platform_provisioning_worker TO platform_admin_app",
          "REVOKE platform_provisioning_worker FROM platform_admin_app",
          /PROVISIONING_DATABASE_IDENTITY_INVALID/,
        );
        await denied(
          "GRANT platform_schema_provisioner TO platform_provisioning_worker_login WITH INHERIT FALSE, SET TRUE",
          "REVOKE platform_schema_provisioner FROM platform_provisioning_worker_login",
          /PROVISIONING_DATABASE_IDENTITY_INVALID/,
        );
        for (const option of ["ADMIN TRUE", "INHERIT TRUE", "SET FALSE"]) {
          const change = (
            settings,
          ) => `SET SESSION AUTHORIZATION platform_bootstrap_admin;
          GRANT platform_provisioning_worker TO platform_provisioning_worker_login WITH ${settings};
          RESET SESSION AUTHORIZATION`;
          await denied(
            change(option),
            change("ADMIN FALSE, INHERIT FALSE, SET TRUE"),
            /PROVISIONING_DATABASE_IDENTITY_INVALID/,
          );
        }
        await withProvisioningTransaction((client) =>
          client.query("SELECT id FROM platform_admin.factories"),
        );
      },
    );
    await t.test(
      "public lookup works but an executable definer blocks both jobs and postflight before any write",
      async () => {
        const id = randomUUID();
        await assert.rejects(
          verifyFactoryDatabase(id),
          /FACTORY_DATABASE_ABSENT/,
        );
        await assertAbsent(id);
        await query(`CREATE FUNCTION public.fixture_definer() RETURNS int LANGUAGE sql
          SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS 'SELECT 1'`);
        await assert.rejects(
          withProvisioningTransaction(assert.fail),
          /PROVISIONING_DATABASE_IDENTITY_INVALID/,
        );
        await assert.rejects(
          gateway.provision(id),
          /PROVISIONER_IDENTITY_INVALID/,
        );
        await assertAbsent(id);
        const {
          rows: [row],
        } = await query(
          "SELECT has_schema_privilege('platform_admin_app','public','USAGE') AS public_usage",
        );
        assert.equal(row.public_usage, true);
        const postflight = readFileSync(
          new URL("./release/platform-postflight.sql", import.meta.url),
          "utf8",
        );
        await query("SET SESSION AUTHORIZATION platform_bootstrap_admin");
        try {
          await assert.rejects(query(postflight), /UNSAFE_JOB_IDENTITY/);
        } finally {
          await query("ROLLBACK; RESET SESSION AUTHORIZATION");
        }
      },
    );
    await query("DROP FUNCTION public.fixture_definer()");
    await t.test("rejects effective public privileges on either job identity and unapproved registry functions", async () => {
      await query("CREATE TABLE public.fixture_private(id int)");
      for (const kind of ["worker", "provisioner"]) {
        for (const role of [roles[kind], roles[kind] + "_login"]) {
          await query(`GRANT SELECT(id) ON public.fixture_private TO ${role}`);
          try {
            if (kind === "worker")
              await assert.rejects(withProvisioningTransaction(assert.fail), /PROVISIONING_DATABASE_IDENTITY_INVALID/);
            else
              await assert.rejects(gateway.assertReady(), /PROVISIONER_IDENTITY_INVALID/);
          } finally {
            await query(`REVOKE SELECT(id) ON public.fixture_private FROM ${role}`);
          }
        }
      }
      await query(`CREATE FUNCTION platform_admin.fixture_extra() RETURNS int LANGUAGE sql
        SECURITY DEFINER SET search_path=pg_catalog,pg_temp AS 'SELECT 1'`);
      try {
        await assert.rejects(withProvisioningTransaction(assert.fail), /INVALID_WORKER_GRANTS/);
      } finally {
        await query("DROP FUNCTION platform_admin.fixture_extra()");
      }
      await gateway.assertReady();
    });
    await t.test(
      "rejects a shared privileged identity before creating either role",
      async () => {
        const id = randomUUID();
        const before = writes;
        await query("GRANT platform_schema_provisioner TO platform_admin_app");
        try {
          await assert.rejects(
            gateway.provision(id),
            /PROVISIONER_IDENTITY_INVALID/,
          );
          await assertAbsent(id);
          assert.equal(writes, before);
        } finally {
          await query(
            "REVOKE platform_schema_provisioner FROM platform_admin_app",
          );
        }
      },
    );
    await t.test(
      "late migration failure rolls back both roles, schema and history; retry once",
      async () => {
        const id = randomUUID();
        fault = "migration";
        await assert.rejects(gateway.provision(id), { code: "22012" });
        assert.equal(migrations, 37);
        await assertAbsent(id);
        fault = undefined;
        const result = await gateway.provision(id);
        assert.deepEqual(result, {
          factoryId: id,
          ...names(id),
          migrationCount: files.length,
        });
        const before = writes;
        assert.deepEqual(await gateway.provision(id), result);
        assert.equal((await verifyFactoryDatabase(id)).tableCount, 65);
        assert.equal(writes, before);
        assert.equal(migrations, 37 + files.length);
        const {schemaName} = names(id);
        const {businessModules} = await import("../src/lib/business-modules.ts");
        const {rows} = await query(`SELECT m.href,m.module_key,r.code
          FROM "${schemaName}".app_modules m
          JOIN "${schemaName}".app_role_modules rm USING (module_key)
          JOIN "${schemaName}".app_roles r ON r.id=rm.role_id
          WHERE m.is_active AND r.is_active AND m.module_key IN
            ('finished_goods_movements','production_pending_packing','material_receiving_inspection')
          ORDER BY m.module_key`);
        assert.deepEqual(rows.map(({href,module_key,code})=>[href,module_key,code]),[
          ["/finished-goods-movements","finished_goods_movements","factory_admin"],
          ["/material-receiving-inspection","material_receiving_inspection","factory_admin"],
          ["/production_pending_packing","production_pending_packing","factory_admin"],
        ]);
        for (const row of rows) assert.equal(businessModules.get(row.href.slice(1)),row.module_key);
      },
    );
    await t.test(
      "pre-commit drift aborts DDL; failed rollback discards connection",
      async () => {
        const id = randomUUID();
        fault = "verification";
        await assert.rejects(
          gateway.provision(id),
          /FACTORY_CATALOG_MISMATCH: columns/,
        );
        await assertAbsent(id);
        fault = "rollback";
        await assert.rejects(gateway.provision(id), { code: "22012" });
        assert.equal(releases.at(-1), true);
        await Promise.all(pending);
        await assertAbsent(id);
        fault = undefined;
      },
    );
    await t.test(
      "connection lost before COMMIT, no automatic second write",
      async () => {
        const id = randomUUID();
        const before = writes;
        fault = "before";
        await assert.rejects(
          gateway.provision(id),
          /FACTORY_COMMIT_NOT_APPLIED/,
        );
        assert.deepEqual(releases.slice(-2), [true, false]);
        assert.equal(writes, before + 2);
        await assertAbsent(id);
        fault = undefined;
        await gateway.provision(id);
      },
    );
    await t.test(
      "lost COMMIT reply reconciles on a new connection",
      async () => {
        const id = randomUUID();
        const before = migrations;
        fault = "after";
        assert.equal((await gateway.provision(id)).migrationCount, files.length);
        assert.deepEqual(releases.slice(-2), [true, false]);
        assert.equal(migrations, before + files.length);
        fault = undefined;
      },
    );
    await t.test(
      "unavailable reconciliation remains uncertain until verified on retry",
      async () => {
        const id = randomUUID();
        const before = migrations;
        fault = "lost";
        await assert.rejects(gateway.provision(id), /FACTORY_COMMIT_UNCERTAIN/);
        fault = undefined;
        await gateway.provision(id);
        assert.equal(migrations, before + files.length);
      },
    );
    await t.test(
      "two concurrent calls for one factory execute the SQL once",
      async () => {
        const id = randomUUID();
        const before = migrations;
        const [first, second] = await Promise.all([
          gateway.provision(id),
          gateway.provision(id),
        ]);
        assert.deepEqual(first, second);
        assert.equal(migrations, before + files.length);
      },
    );
    await t.test(
      "partial objects and unexpected owners are preserved",
      async () => {
        const id = randomUUID();
        const { ownerRole, appRole, schemaName } = names(id);
        await query(`CREATE ROLE ${ownerRole} NOLOGIN NOINHERIT`);
        await assert.rejects(gateway.provision(id), /PARTIAL_STATE/);
        await query(
          `CREATE ROLE ${appRole} NOLOGIN NOINHERIT; CREATE SCHEMA ${schemaName}`,
        );
        await assert.rejects(gateway.provision(id), /OWNERSHIP_INVALID/);
        assert.equal(
          (
            await query(
              `SELECT pg_get_userbyid(nspowner) AS owner FROM pg_namespace WHERE nspname='${schemaName}'`,
            )
          ).rows[0].owner,
          "audit_root",
        );
      },
    );
    await t.test(
      "retry refuses history, schema, grants, membership and default ACL drift",
      async () => {
        const id = randomUUID();
        const {
          schemaName: s,
          appRole: a,
          ownerRole: o,
        } = await gateway.provision(id);
        const before = migrations;
        const history = s + "._platform_migrations";
        const first = files[0];
        for (const role of [o, a]) {
          await query(`GRANT SELECT ON public.fixture_private TO ${role}`);
          try {
            await assert.rejects(gateway.provision(id), /FACTORY_PERMISSIONS_INVALID/);
            assert.equal(migrations, before);
          } finally {
            await query(`REVOKE SELECT ON public.fixture_private FROM ${role}`);
          }
        }
        await query(
          `UPDATE ${history} SET checksum='wrong' WHERE filename='${first.file}'`,
        );
        await assert.rejects(
          gateway.provision(id),
          /FACTORY_MIGRATION_INVALID/,
        );
        await query(
          `UPDATE ${history} SET checksum='${first.checksum}' WHERE filename='${first.file}'`,
        );
        await query(`GRANT UPDATE ON ${history} TO ${a}`);
        await assert.rejects(gateway.provision(id), /MISMATCH: privileges/);
        await query(`REVOKE UPDATE ON ${history} FROM ${a}`);
        await query(
          `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} GRANT INSERT ON TABLES TO ${a}`,
        );
        await assert.rejects(gateway.provision(id), /MISMATCH: privileges/);
        await query(
          `ALTER DEFAULT PRIVILEGES FOR ROLE ${o} REVOKE INSERT ON TABLES FROM ${a}`,
        );
        await query(`GRANT USAGE ON SCHEMA foliar_fertilizer TO ${a}`);
        await assert.rejects(gateway.provision(id), /PERMISSIONS_INVALID/);
        await query(`REVOKE USAGE ON SCHEMA foliar_fertilizer FROM ${a}`);
        await query(`GRANT ${o} TO ${a}`);
        await assert.rejects(gateway.provision(id), /OWNERSHIP_INVALID/);
        await query(`REVOKE ${o} FROM ${a}`);
        await query(`DELETE FROM ${history} WHERE filename='${first.file}'`);
        await assert.rejects(gateway.provision(id), /MIGRATION_COUNT_INVALID/);
        await query(
          `ALTER TABLE ${s}.qc_documents DROP CONSTRAINT qc_documents_kind_check`,
        );
        await assert.rejects(gateway.provision(id), /MISMATCH: constraints/);
        assert.equal(migrations, before);
      },
    );
    await t.test("two provisioned factories use independent FGM numbers, documents and QC names", async (t) => {
      // Registry, session and secret lookups are fixtures. Runtime SQL, role verification,
      // transactions and two independent SCRAM connections use the real scratch cluster.
      const runtime = "../src/server/factory-runtime/";
      const factories = [randomUUID(), randomUUID()];
      const secrets = new Map();
      const user = {id:"1", roles:["factory_admin"], modules:["finished_goods_movements","qc_raw_material"]};
      for (const id of factories) {
        const {schemaName:s,appRole} = await gateway.provision(id);
        const password = randomUUID();
        secrets.set(id,password);
        await admin.query("SELECT set_config('fixture.runtime_password',$1,false)",[password]);
        await query(`SET ROLE platform_schema_provisioner;
          DO $$ BEGIN
            EXECUTE format('CREATE ROLE %I LOGIN NOINHERIT PASSWORD %L',
              '${s}_login',current_setting('fixture.runtime_password'));
          END $$;
          GRANT ${appRole} TO ${s}_login WITH SET TRUE, INHERIT FALSE, ADMIN FALSE;
          RESET ROLE;
          INSERT INTO ${s}.app_users(firebase_uid,email,display_name)
            VALUES ('member','member@example.invalid','Test');
          INSERT INTO ${s}.m_stock_raw_material_codes(code,name,category_code,category_name)
            VALUES ('RM1','${id}','C','category')`);
      }
      t.mock.module(runtime+"admin.ts",{exports:{activeFactory:async id=>({factoryId:id,code:id,jobId:id})}});
      t.mock.module(runtime+"routing.ts",{exports:{withFactorySession:async (session,id,work)=>{
        assert.equal(session,id);
        return work({factory:{id,code:id},schema:names(id).schemaName,user,jobId:id});
      }}});
      t.mock.module(runtime+"secret.ts",{exports:{readRuntimePassword:async id=>secrets.get(id)}});
      t.mock.module(runtime+"connection.ts",{exports:{runtimePool:connect.pool}});
      const {withBusinessSession} = await import(runtime+"business.ts");
      const {reserveNumber} = await import("../src/server/document-number/service.ts");
      const {listPaperRawMaterials} = await import("../src/server/raw-material-inspections/paper-repository.ts");
      const {saveMovementReport,listMovementReports,listMovementProducts,deleteMovementReport} =
        await import("../src/server/finished-goods-movements.ts");
      await t.test("dashboard reads only permitted stock sections using each tenant schema",async()=>{
        const {readDashboard} = await import("../src/server/dashboard.ts");
        for (const [i,id] of factories.entries()) {
          await withBusinessSession(id,id,false,async ({pool,schema})=>{
            const db=await pool.connect();
            try {
              await db.query("BEGIN READ ONLY");
              const modules = i ? ["stock_rm_ff"] : ["stock_rm_ff","stock_wip_ff","stock_products",
                "stock_products_bio","stock_remaining_materials_ff","stock_customer_materials"];
              const result=await readDashboard({...user,modules:["dashboard",...modules]},
                {from:"2026-12-01",to:"2026-12-28"},{client:db,schema,transactional:true});
              assert.deepEqual(result.failed,[]);
              assert.equal(result.stock.length,modules.length);
              if (i) assert.equal(result.totals.salesOrders,null);
              await db.query("COMMIT");
            } finally { db.release(); }
          });
        }
      });
      const packing = await import("../src/server/production-pending-packing.ts");
      const {readIssueMaterials} = await import("../src/server/material-issues/material-issue-stock.ts");
      const date="2026-12-28", documentNumber="FGM2612001";
      await t.test("pending packing movement retries, balances, picker and audit stay in the selected factory", async () => {
        const movements = [];
        for (const [i,id] of factories.entries()) {
          await withBusinessSession(id,id,true,async ({pool})=>{
            const db = await pool.connect();
            try {
              await db.query("BEGIN");
              const input = {item:{codeOld:"OLD-1",name:id,unit:"kg"},movementDate:date,
                movementType:"RECEIVED",quantity:String(2+i),sourceType:"PRODUCTION_ORDER",
                sourceDocumentId:"same-id",sourceLineId:"same-line",actorId:"1"};
              const first = await packing.savePendingPackingMovement(db,{...input,quantity:"1"});
              assert.equal((await packing.savePendingPackingMovement(db,input)).id,first.id);
              movements.push(first);
              assert.equal((await packing.savePendingPackingMovement(db,input)).id,first.id);
              assert.deepEqual((await readIssueMaterials({query:async (sql,args)=>(await db.query(sql,args)).rows},date)).items,[]);
              await db.query("COMMIT");
              await db.query("BEGIN");
              await assert.rejects(packing.savePendingPackingMovement(db,{
                ...input,sourceDocumentId:"too-large",movementType:"OTHER_ISSUES",quantity:"20",
              }),{status:409});
              await db.query("ROLLBACK");
            } finally { db.release(); }
          });
        }
        for (const [i,id] of factories.entries()) {
          await withBusinessSession(id,id,false,async ({pool})=>{
            assert.deepEqual((await packing.readPendingPackingItems(pool)).map(r=>[r.name,r.code_new,r.code_old]),[[id,null,"OLD-1"]]);
            assert.equal(await packing.readPendingPackingBalance(pool,movements[i].item_id,date),String(i+2));
            assert.equal(await packing.readPendingPackingBalance(pool,movements[1-i].item_id,date),"0");
            const history = await pool.query("SELECT action, movement_id FROM foliar_fertilizer.production_pending_packing_history ORDER BY action");
            assert.deepEqual(history.rows.map(r=>[r.action,r.movement_id]),[["CREATE",movements[i].id],["UPDATE",movements[i].id]]);
          });
        }
      });
      await t.test("finished goods edits retain replacement lines and cancel only this factory's receipt", async () => {
        const {postFinishedGoodsToPendingPacking, cancelFinishedGoodsPendingPacking} =
          await import("../src/server/finished-goods-orders-pending-packing.ts");
        const orderId = randomUUID();
        for (const [i, id] of factories.entries()) {
          await withBusinessSession(id, id, true, async ({pool}) => {
            const db = await pool.connect();
            try {
              await db.query("BEGIN");
              const itemId = (await packing.readPendingPackingItems(db))[0].id;
              const receipt = quantity => ({
                id: orderId, documentNumber: "FG-2612001", date, stock: true,
                unitNames: {unit: "kg"},
                items: [{pendingItemId: itemId, code: "OLD-1", unit: "unit", quantity}],
              });
              await postFinishedGoodsToPendingPacking(db, "1", receipt("1"));
              await postFinishedGoodsToPendingPacking(db, "1", receipt("4"), receipt("1"));
              await postFinishedGoodsToPendingPacking(db, "1", receipt("4"), receipt("4"));
              assert.equal(await packing.readPendingPackingBalance(db, itemId, date), String(i + 6));
              await db.query("COMMIT");
            } finally { db.release(); }
          });
        }
        await withBusinessSession(factories[0], factories[0], true, async ({pool}) => {
          const db = await pool.connect();
          try {
            await db.query("BEGIN");
            await cancelFinishedGoodsPendingPacking(db, "1", orderId);
            await cancelFinishedGoodsPendingPacking(db, "1", orderId);
            await db.query("COMMIT");
          } finally { db.release(); }
        });
        for (const [i, id] of factories.entries()) {
          await withBusinessSession(id, id, false, async ({pool}) => {
            const itemId = (await packing.readPendingPackingItems(pool))[0].id;
            assert.equal(await packing.readPendingPackingBalance(pool, itemId, date), i === 0 ? "2" : "7");
            const audit = await pool.query(`SELECT h.action FROM foliar_fertilizer.production_pending_packing_history h
              JOIN foliar_fertilizer.production_pending_packing_movements m ON m.id=h.movement_id
              WHERE m.source_type='FINISHED_GOODS_ORDER' AND m.source_document_id=$1 ORDER BY h.action`, [orderId]);
            assert.deepEqual(audit.rows.map(row => row.action), i === 0
              ? ["CANCEL", "CANCEL", "CREATE", "CREATE"] : ["CANCEL", "CREATE", "CREATE"]);
          });
        }
      });
      const saved=await Promise.all(factories.map(id=>withBusinessSession(id,id,true,async ({user})=>{
        const reserved=await reserveNumber(user,"finished_goods_movements",{date,prefix:"FGM",expected:documentNumber});
        assert.equal(reserved.documentNo,documentNumber);
        return saveMovementReport(user,{numberReservationId:reserved.id,report:{
          date,documentNumber,productType:"FACTORY",preparedBy:"",checkedBy:"",
          lines:[{group:"",code:"P1",name:id,unit:"kg",opening:"1",produced:"3",issued:"2",remark:""}],
        }});
      })));
      for (const [i,id] of factories.entries()) {
        await withBusinessSession(id,id,true,async ({user})=>{
          const foreign = saved[1-i];
          await assert.rejects(deleteMovementReport(user,{id:foreign.id,revision:1}),{status:404});
          assert.deepEqual(await listMovementProducts(user),[]);
          assert.deepEqual(await listMovementReports(user),[saved[i]]);
          assert.equal(saved[i].lines[0].name,id);
          assert.equal(saved[i].lines[0].remaining,"2");
          assert.deepEqual((await listPaperRawMaterials()).map(m=>m.name),[id]);
        });
      }
    });
  } finally {
    await Promise.all(pending);
    await worker.end();
    await admin.end();
  }
});
