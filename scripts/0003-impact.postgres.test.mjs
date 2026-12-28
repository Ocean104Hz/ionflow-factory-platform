import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";
import { installRegistryBaseline } from "./fixtures/job-identities.mjs";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");
const report = read("scripts/release/0003-impact.sql");
const reviewed = (roles) => roles.filter((r) => r.kind !== "unreviewed");
const preflight = read("scripts/release/platform-preflight.sql");
const postflight = read("scripts/release/0003-postflight.sql");
const migration = read("migrations/platform/0003_factory_provisioning_gateway.up.sql");

test("0003 remediation rehearsal on a disposable cluster only", async (t) => {
  if (!process.env.PG18_BIN) return t.skip("Needs PG18_BIN");
  const connect = await scratchDatabase(t);
  const db = await connect();
  const query = (sql) => db.query(sql);
  const bootstrap = "SET SESSION AUTHORIZATION platform_bootstrap_admin";
  const reset = "RESET SESSION AUTHORIZATION";
  // Synthetic identities and objects only. Never load credentials or production data.
  const membership = `GRANT platform_provisioning_worker TO platform_bootstrap_admin
    WITH ADMIN TRUE, INHERIT FALSE, SET FALSE`;
  const narrow = `GRANT USAGE ON SCHEMA public TO fixture_consumer;
    REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT`;
  async function inspect() {
    const results = await query(report);
    const [[target], [worker], [acl], roles, [objects], dependencies, apps, [scope], admins] =
      results.filter((r) => r.command === "SELECT").map((r) => r.rows);
    assert.equal(target.ro, "on");
    assert.equal(results.at(-1).command, "ROLLBACK");
    assert.equal(apps.length, 2);
    for (const app of apps) {
      assert.equal(app.home_usage, true);
      assert.equal(app.home_create, false);
      assert.equal(app.cross_schema, false);
      assert.equal(app.probe_select, true);
      assert.equal(app.worker_member, false);
    }
    assert.ok(Number(scope.other_databases) >= 1);
    return { worker, acl, roles, objects, dependencies, admins };
  }
  async function blocked(sql, pattern) {
    await query(bootstrap);
    try {
      await assert.rejects(query(sql), pattern);
    } finally {
      await query("ROLLBACK");
      await query(reset);
    }
  }
  async function verifyApps() {
    for (const [app, own, other] of [
      ["foliar_fertilizer_app", "foliar_fertilizer.app_modules", "ionflow_sales_hub.factory_orders"],
      ["ionflow_sales_hub_app", "ionflow_sales_hub.factory_orders", "foliar_fertilizer.app_modules"],
    ]) {
      await query(`SET ROLE ${app}`);
      try {
        assert.equal((await query(`SELECT id FROM ${own}`)).rows[0].id, 1);
        await assert.rejects(query(`SELECT id FROM ${other}`), { code: "42501" });
        await assert.rejects(query("CREATE TABLE public.forbidden(id int)"), { code: "42501" });
      } finally {
        await query("RESET ROLE");
      }
    }
  }
  try {
    await installRegistryBaseline(db);
    await query(`
      REVOKE platform_provisioning_worker FROM platform_bootstrap_admin RESTRICT;
      CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD NULL;
      CREATE ROLE ionflow_sales_hub_app LOGIN PASSWORD NULL;
      CREATE ROLE fixture_consumer LOGIN PASSWORD NULL;
      CREATE SCHEMA ionflow_sales_hub;
      CREATE TABLE foliar_fertilizer.app_modules (id int);
      CREATE TABLE ionflow_sales_hub.factory_orders (id int);
      INSERT INTO foliar_fertilizer.app_modules VALUES (1);
      INSERT INTO ionflow_sales_hub.factory_orders VALUES (1);
      GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
      GRANT SELECT ON foliar_fertilizer.app_modules TO foliar_fertilizer_app;
      GRANT USAGE ON SCHEMA ionflow_sales_hub TO ionflow_sales_hub_app;
      GRANT SELECT ON ionflow_sales_hub.factory_orders TO ionflow_sales_hub_app;`);
    await t.test("distinguishes absent direct membership and a shared PUBLIC grant", async () => {
      const { worker, acl, objects, roles } = await inspect();
      assert.equal(worker.required_edges, "0");
      assert.equal(acl.public_usage, true);
      assert.equal(acl.public_create, false);
      assert.equal(objects.relations, "0");
      for (const app of ["foliar_fertilizer_app", "ionflow_sales_hub_app"])
        assert.equal(roles.find((r) => r.principal === app).public_only, "1");
      await verifyApps();
      await blocked(preflight, /CHECK_0003_WORKER_MEMBERSHIP/);
      await blocked(migration, /INVALID_WORKER_MEMBERSHIP/);
    });
    await t.test("review inventory identifies all groups, missing accounts and unreviewed logins", async () => {
      const { roles, admins } = await inspect();
      const row = (name) => roles.find((r) => r.principal === name);
      for (const [kind, count] of [["runtime", 5], ["owner", 4], ["managed", 3]])
        assert.equal(roles.filter((r) => r.kind === kind).length, count);
      // Both fixture_consumer and the non-owner bootstrap login use PUBLIC here.
      assert.equal(row("other_logins").public_only, "2");
      assert.ok(!JSON.stringify(roles).includes("fixture_consumer"));
      assert.equal(row("cloudsqlobservability").roles, "0");
      assert.equal(row("foliar_fertilizer_app").home_usage, true);
      assert.equal(row("ionflow_sales_hub_app").home_create, false);
      assert.equal(row("foliar_fertilizer_owner").owns_home, true);
      assert.equal(row("foliar_fertilizer_owner").logins, "0");
      const candidate = admins.find((r) => r.principal === "platform_bootstrap_admin");
      assert.equal(candidate.logins, "1");
      assert.equal(candidate.registry_owner_set, true);
      assert.equal(candidate.db_create_grant, true);
      assert.equal(candidate.db_connect_grant, true);
      assert.equal(candidate.create_role, true);
      assert.equal(candidate.worker_inherit, false);
      assert.equal(candidate.direct_admin, false);
      assert.equal(candidate.worker_set, false);
      await query("GRANT USAGE ON SCHEMA public TO foliar_fertilizer_app");
      try {
        const after = await inspect();
        assert.equal(after.roles.find((r) => r.principal === "foliar_fertilizer_app").public_only, "0");
        assert.equal(after.roles.find((r) => r.principal === "foliar_fertilizer_app").effective_public_usage, true);
      } finally {
        await query("REVOKE USAGE ON SCHEMA public FROM foliar_fertilizer_app");
      }
    });
    await t.test("compares all 12 synthetic accounts before, after and on ACL rollback", async () => {
      // Names only, including local placeholders for the three managed roles.
      await query(`
        ALTER ROLE platform_admin_app LOGIN PASSWORD NULL;
        ALTER ROLE foliar_fertilizer_owner LOGIN PASSWORD NULL;
        CREATE ROLE ionflow_sales_hub_owner LOGIN PASSWORD NULL;
        ALTER SCHEMA ionflow_sales_hub OWNER TO ionflow_sales_hub_owner;
        CREATE ROLE iflow_asset_fleet_app LOGIN PASSWORD NULL;
        CREATE ROLE iflow_asset_fleet_owner LOGIN PASSWORD NULL;
        CREATE SCHEMA iflow_asset_fleet AUTHORIZATION iflow_asset_fleet_owner;
        GRANT USAGE ON SCHEMA iflow_asset_fleet TO iflow_asset_fleet_app;
        CREATE ROLE ifoam_app LOGIN PASSWORD NULL;
        CREATE ROLE ifoam_owner LOGIN PASSWORD NULL;
        CREATE SCHEMA ifoam AUTHORIZATION ifoam_owner;
        GRANT USAGE ON SCHEMA ifoam TO ifoam_app;
        CREATE SCHEMA shared;
        GRANT USAGE ON SCHEMA shared TO ionflow_sales_hub_app,ionflow_sales_hub_owner,ifoam_app;
        CREATE ROLE cloudsqlconnpooladmin LOGIN PASSWORD NULL;
        CREATE ROLE cloudsqlobservability LOGIN PASSWORD NULL;
        CREATE ROLE cloudsqlreplica LOGIN PASSWORD NULL;`);
      const before = reviewed((await inspect()).roles);
      assert.equal(before.length, 12);
      for (const row of before) {
        assert.equal(row.logins, "1");
        assert.equal(row.public_only, "1");
        assert.equal(row.effective_public_usage, true);
        assert.equal(row.creators, "0");
        assert.equal(row.worker_admin, false);
        assert.equal(row.shared_usage, ["ionflow_sales_hub_app", "ionflow_sales_hub_owner", "ifoam_app"].includes(row.principal));
        if (row.kind !== "managed") {
          assert.equal(row.home_usage, true);
          assert.equal(row.home_create, row.kind === "owner");
          assert.equal(row.owns_home, row.kind === "owner");
        }
      }
      // Only the SELECT inside the open transaction, never nest the report's BEGIN.
      const [, inventory] = report.match(/-- BEGIN reviewed accounts([\s\S]+?)-- END reviewed accounts/);
      await query("BEGIN; REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT");
      try {
        assert.deepEqual(reviewed((await query(inventory)).rows),
          before.map((r) => ({ ...r, public_only: "0", effective_public_usage: false })));
      } finally {
        await query("ROLLBACK");
      }
      assert.deepEqual(reviewed((await inspect()).roles), before);
      // Compatibility experiment only. No managed principal is granted anything.
      const legacy = before.filter((r) => r.kind !== "managed").map((r) => r.principal);
      assert.equal(legacy.length, 9);
      await query("BEGIN");
      try {
        for (const role of legacy) {
          assert.match(role, /^[a-z_]+$/);
          await query(`GRANT USAGE ON SCHEMA public TO "${role}"`);
        }
        await query("REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT");
        const rows = reviewed((await query(inventory)).rows);
        assert.deepEqual(rows, before.map((r) => ({
          ...r, public_only: "0", effective_public_usage: r.kind !== "managed",
        })));
        const { rows: [state] } = await query(`SELECT
          has_schema_privilege('platform_provisioning_worker','public','USAGE,CREATE') AS worker,
          has_schema_privilege('ionflow_sales_hub_app','foliar_fertilizer','USAGE,CREATE') AS hub,
          has_schema_privilege('foliar_fertilizer_app','ionflow_sales_hub','USAGE,CREATE') AS foliar`);
        assert.deepEqual(state, { worker: false, hub: false, foliar: false });
      } finally {
        await query("ROLLBACK");
      }
      assert.deepEqual(reviewed((await inspect()).roles), before);
    });
    await t.test("CREATEROLE and membership without ADMIN cannot delegate the worker SET grant", async () => {
      for (const direct of [false, true]) {
        await query("BEGIN");
        try {
          if (direct) await query(membership.replace("ADMIN TRUE", "ADMIN FALSE"));
          await query("SET LOCAL ROLE platform_bootstrap_admin");
          await assert.rejects(query(`GRANT platform_provisioning_worker TO fixture_consumer
            WITH SET TRUE, INHERIT FALSE, ADMIN FALSE`), { code: "42501" });
        } finally {
          await query("ROLLBACK");
        }
      }
      assert.equal((await inspect()).worker.all_edges, "0");
    });
    await t.test("rejects SET, INHERIT or an extra worker member", async () => {
      for (const grant of [
        membership.replace("SET FALSE", "SET TRUE"),
        membership.replace("INHERIT FALSE", "INHERIT TRUE"),
        membership + "; GRANT platform_provisioning_worker TO platform_admin_app",
      ]) {
        await query(grant);
        await blocked(preflight, /CHECK_0003_WORKER_MEMBERSHIP/);
        await query("REVOKE platform_provisioning_worker FROM platform_bootstrap_admin RESTRICT");
        if (grant.includes("platform_admin_app"))
          await query("REVOKE platform_provisioning_worker FROM platform_admin_app RESTRICT");
      }
    });
    await t.test("an individual revoke cannot remove PUBLIC access; rollback preserves baseline", async () => {
      await query("BEGIN");
      await query(membership);
      await query("REVOKE USAGE ON SCHEMA public FROM platform_provisioning_worker");
      const state = await query(`SELECT has_schema_privilege('platform_provisioning_worker','public','USAGE') AS via_public`);
      assert.equal(state.rows[0].via_public, true);
      await query(`CREATE FUNCTION public.fixture_probe() RETURNS int LANGUAGE sql AS 'SELECT 1';
        SET LOCAL search_path = pg_catalog,pg_temp;
        SET LOCAL ROLE platform_provisioning_worker`);
      assert.equal((await query("SELECT public.fixture_probe() AS value")).rows[0].value, 1);
      await query("RESET ROLE");
      await query(narrow);
      await query("ROLLBACK");
      const { worker, acl } = await inspect();
      assert.equal(worker.all_edges, "0");
      assert.equal(acl.public_usage, true);
      assert.equal(acl.explicit_other_grants, "0");
    });
    await t.test("detects a dependent view and keeps an approved consumer working", async () => {
      await query(`CREATE TABLE public.fixture_data(id int);
        CREATE VIEW ionflow_sales_hub.fixture_view AS SELECT id FROM public.fixture_data;
        GRANT SELECT ON public.fixture_data TO fixture_consumer`);
      const { dependencies } = await inspect();
      assert.ok(Number(dependencies.find((r) => r.nspname === "ionflow_sales_hub").catalog_deps) > 0);
      await query(membership);
      await blocked(preflight, /CHECK_WORKER_WEB_AND_PUBLIC_GRANTS/);
      await blocked(migration, /UNSAFE_PROVISIONING_GRANTS/);
      const failed = await inspect();
      assert.equal(failed.worker.new_roles, "0");
      assert.equal(failed.worker.required_edges, "1");
      assert.equal(failed.worker.all_edges, "1");
      assert.equal(failed.acl.public_usage, true);
      await query("BEGIN; REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT; SET LOCAL ROLE fixture_consumer");
      await assert.rejects(query("SELECT id FROM public.fixture_data"), { code: "42501" });
      await query("ROLLBACK");
      await query("BEGIN;" + narrow + "; COMMIT");
      await query("SET ROLE fixture_consumer");
      await query("SELECT id FROM public.fixture_data");
      await query("RESET ROLE");
      await verifyApps();
    });
    await t.test("preflight checks bootstrap authority separately from Worker delegation", async () => {
      for (const [change, restore] of [
        ["GRANT platform_bootstrap_admin TO platform_admin_app WITH SET FALSE, INHERIT FALSE",
          "REVOKE platform_bootstrap_admin FROM platform_admin_app RESTRICT"],
        ["ALTER ROLE platform_bootstrap_admin NOCREATEROLE", "ALTER ROLE platform_bootstrap_admin CREATEROLE"],
        ...["CREATE", "CONNECT"].map((p) => [
          `REVOKE GRANT OPTION FOR ${p} ON DATABASE production FROM platform_bootstrap_admin RESTRICT`,
          `GRANT ${p} ON DATABASE production TO platform_bootstrap_admin WITH GRANT OPTION`,
        ]),
      ]) {
        await query(change);
        try {
          await blocked(preflight, /CHECK_BOOTSTRAP_AUTHORITY/);
        } finally {
          await query(restore);
        }
      }
    });
    await t.test("unchanged migration accepts the exact boundary and logins stay isolated", async () => {
      await query(bootstrap);
      await query(preflight);
      await query(migration);
      await query(reset);
      const { worker, acl, admins, roles } = await inspect();
      const candidate = admins.find((r) => r.principal === "platform_bootstrap_admin");
      assert.equal(candidate.direct_admin, true);
      assert.equal(candidate.effective_admin, true);
      assert.equal(candidate.worker_set, false);
      assert.equal(acl.public_usage, false);
      assert.equal(worker.required_edges, "1");
      assert.equal(worker.all_edges, "2");
      assert.equal(worker.can_set, false);
      assert.equal(worker.inherited, false);
      assert.equal(worker.web_member, false);
      assert.equal(worker.new_roles, "3");
      const result = await query(`SELECT count(*) AS pairs FROM pg_auth_members m
        JOIN pg_roles r ON r.oid=m.roleid JOIN pg_roles l ON l.oid=m.member
        WHERE r.rolname IN ('platform_schema_provisioner','platform_provisioning_worker')
        AND l.rolname=r.rolname||'_login' AND NOT r.rolcanlogin AND l.rolcanlogin
        AND m.set_option AND NOT (m.inherit_option OR m.admin_option)
        AND NOT EXISTS (SELECT FROM pg_namespace n WHERE n.nspname IN
          ('public','foliar_fertilizer','ionflow_sales_hub') AND
          (has_schema_privilege(r.oid,n.oid,'USAGE,CREATE') OR has_schema_privilege(l.oid,n.oid,'USAGE,CREATE')))`);
      assert.equal(result.rows[0].pairs, "2");
      const after = reviewed(roles);
      assert.equal(after.length, 12);
      assert.ok(after.every((r) => r.public_only === "0" && r.effective_public_usage === false));
      await verifyApps();
    });
    await t.test("the login grant depends on the bootstrap ADMIN grant after 0003", async () => {
      await query("BEGIN");
      try {
        await assert.rejects(query(`REVOKE ADMIN OPTION FOR platform_provisioning_worker
          FROM platform_bootstrap_admin RESTRICT`), { code: "2BP01" });
      } finally {
        await query("ROLLBACK");
      }
      assert.equal((await inspect()).worker.all_edges, "2");
    });
    await t.test("checks the committed 0003 boundary in a new session and rejects drift", async () => {
      const fresh = await connect();
      try {
        await fresh.query(bootstrap);
        const result = await fresh.query(postflight);
        assert.equal(result.at(-1).command, "ROLLBACK");
        const edges = result.find((r) => r.command === "SELECT").rows;
        assert.ok(edges.every((r) => r.ro === "on" && r.grantor));
        assert.equal(edges.filter((r) => r.set_option).length, 2);
      } finally {
        await fresh.end();
      }
      await query("GRANT USAGE ON SCHEMA public TO platform_schema_provisioner_login");
      await blocked(postflight, /CHECK_0003_JOB_ACCESS/);
      await query("REVOKE USAGE ON SCHEMA public FROM platform_schema_provisioner_login");
      await query("GRANT platform_provisioning_worker TO platform_admin_app");
      await blocked(postflight, /CHECK_0003_JOB_MEMBERSHIPS/);
    });
  } finally {
    await db.end();
  }
});
