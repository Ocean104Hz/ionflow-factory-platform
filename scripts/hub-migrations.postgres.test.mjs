import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

const release = [
  "20261226170000_platform_factory_events",
  "20261226180000_platform_order_status_events",
  "20261226190000_platform_documents",
];

test("Hub upgrade from the complete preceding Prisma history on disposable PostgreSQL", (t) => rehearse(t, false));
test("Hub upgrade follows the 72 observed migrations in application order", (t) => rehearse(t, true));

// Only migration metadata from the read-only 2026-12-28 check. No live connection.
// These releases preceded files with earlier timestamps. Keep both rehearsal paths.
function applicationOrder(names) {
  const ordered = [...names];
  for (const [early, before] of [
    ["20261102090000_executive_reports", "20261009010000_ifoam_production_completion"],
    ["20261202141000_invoice_sales_pricing", "20261130130000_accounting_role"],
    ["20261202170000_invoice_independent_approvals", "20261202120000_sales_stock_rework_approval"],
  ]) {
    assert.ok(ordered.includes(early) && ordered.includes(before));
    ordered.splice(ordered.indexOf(early), 1);
    ordered.splice(ordered.indexOf(before), 0, early);
  }
  return ordered;
}

async function rehearse(t, observed) {
  const hub = process.env.SALES_HUB_CHECKOUT;
  if (!hub || !process.env.PG18_BIN) return t.skip("Needs PG18_BIN and SALES_HUB_CHECKOUT");
  const migrations = join(hub, "prisma/migrations");
  const names = readdirSync(migrations, { withFileTypes: true })
    .filter((entry) => entry.isDirectory()).map((entry) => entry.name).sort();
  assert.deepEqual(names.slice(-3), release);
  const connect = await scratchDatabase(t);
  const db = await connect();
  const root = mkdtempSync(join(tmpdir(), "hub-upgrade-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 4 }));
  try {
    const password = randomBytes(32).toString("hex");
    await db.query(`CREATE ROLE ionflow_sales_hub_app NOLOGIN;
      CREATE ROLE ionflow_sales_hub_owner LOGIN PASSWORD '${password}';
      CREATE SCHEMA ionflow_sales_hub AUTHORIZATION ionflow_sales_hub_owner;
      CREATE SCHEMA shared;
      GRANT USAGE ON SCHEMA shared TO ionflow_sales_hub_owner;`);
    // Only the isolated fixture may supply a destination. Never load the Hub .env or config.
    assert.equal(db.host, "127.0.0.1");
    const target = `postgresql://ionflow_sales_hub_owner:${password}@127.0.0.1:${db.port}/production?schema=ionflow_sales_hub`;
    const dest = join(root, "migrations");
    mkdirSync(dest);
    copyFileSync(join(hub, "prisma/schema.prisma"), join(root, "schema.prisma"));
    copyFileSync(join(migrations, "migration_lock.toml"), join(dest, "migration_lock.toml"));
    writeFileSync(join(root, "prisma.config.ts"),
      'export default {schema:"schema.prisma", migrations:{path:"migrations"}, datasource:{url:process.env.SCRATCH_ONLY}}');
    const expected = [];
    function stage(name) {
      assert.match(name, /^\d{14}_[a-zA-Z0-9_]+$/);
      const sql = readFileSync(join(migrations, name, "migration.sql"));
      mkdirSync(join(dest, name));
      writeFileSync(join(dest, name, "migration.sql"), sql);
      expected.push({name, checksum: createHash("sha256").update(sql).digest("hex")});
    }
    async function apply() {
      const result = spawnSync(process.execPath, [join(hub, "node_modules/prisma/build/index.js"), "migrate", "deploy"], {
        cwd: root, windowsHide: true, timeout: 90000, encoding: "utf8",
        env: { ...Object.fromEntries(Object.entries(process.env).filter(([key]) =>
          /^(path|systemroot|windir|temp|tmp|home|userprofile|localappdata|appdata|comspec)$/i.test(key))),
          CHECKPOINT_DISABLE: "1", SCRATCH_ONLY: target },
      });
      if (result.status !== 0) {
        const diagnostic = String(result.stderr || result.error || result.stdout)
          .replaceAll(password, "[hidden]").replace(/postgres(?:ql)?:\/\/\S+/gi, "[local]").slice(-1350);
        assert.fail(`Prisma through ${expected.at(-1).name}: ${diagnostic}`);
      }
      const history = await db.query(`SELECT migration_name AS name, checksum,
        finished_at IS NOT NULL AND rolled_back_at IS NULL AS ok, id
        FROM ionflow_sales_hub._prisma_migrations ORDER BY started_at, id`);
      assert.deepEqual(history.rows.map(({name, checksum, ok}) => ({name, checksum, ok})),
        expected.map((item) => ({...item, ok:true})));
      return history.rows.map(({id}) => id);
    }
    const prior = names.slice(0, -3);
    if (observed) {
      const order = applicationOrder(prior);
      const fingerprint = order.map((name) => {
        const sql = readFileSync(join(migrations, name, "migration.sql"), "utf8").replaceAll("\r\n", "\n");
        return [name, createHash("sha256").update(sql).digest("hex")];
      });
      assert.equal(createHash("sha256").update(JSON.stringify(fingerprint)).digest("hex"),
        "1b17025789ecb9f75607b034d1af4fb194dd7b8b09942ab39e5e1013de0c4625");
      for (const [i, name] of order.entries()) {
        if (i && name < order[i - 1]) await apply();
        stage(name);
      }
    } else prior.forEach(stage);
    const baseline = await apply();
    if (observed) {
      // Exercise the proposed 0003 ACL boundary between the real baseline and
      // the three pending Hub migrations. The other path keeps stock PUBLIC.
      await db.query("REVOKE USAGE ON SCHEMA public FROM PUBLIC RESTRICT");
      const pins = {
        delivery_orders_source_identity_check: "71b8d499982d9094d23d5b918cd4bdc2ec5fae2f5e5a5b798a17c2c1a2aaef96",
        factory_business_events_contract_check: "924c019a37b94b41dab2f58b728a21229dfa534f3d17b39a4e8845e40bdc8913",
        factory_event_receipts_factory_check: "8d2e03e9a9b9faded74657145efbe469213e08a91e195951d865f723b0191f3a",
        invoice_projections_source_system_check: "4ed684b88498eecf2479135ff466e034b8f4a409e40c86c6bbef0da60f3fad52",
      };
      await db.query("SET search_path = pg_catalog, pg_temp");
      const result = await db.query(`SELECT conname, pg_get_constraintdef(oid) AS definition
        FROM pg_constraint WHERE connamespace='ionflow_sales_hub'::regnamespace
        AND convalidated AND conname=ANY($1::text[])`, [Object.keys(pins)]);
      assert.equal(result.rowCount, 4);
      for (const { conname, definition } of result.rows)
        assert.equal(createHash("sha256").update(definition).digest("hex"), pins[conname], conname);
    }
    const constraints = async () => (await db.query(`SELECT conname FROM pg_constraint
      WHERE connamespace='ionflow_sales_hub'::regnamespace AND convalidated
      AND conrelid IN ('ionflow_sales_hub.factory_event_receipts'::regclass,
        'ionflow_sales_hub.factory_business_events'::regclass,
        'ionflow_sales_hub.invoice_projections'::regclass, 'ionflow_sales_hub.delivery_orders'::regclass)`))
      .rows.map(({conname}) => conname);
    const before = await constraints();
    for (const name of ["factory_event_receipts_factory_check","factory_business_events_contract_check",
      "invoice_projections_source_system_check","delivery_orders_source_identity_check"]) assert.ok(before.includes(name),name);
    release.forEach(stage);
    const upgraded = await apply();
    assert.deepEqual(upgraded.slice(0, -3), baseline);
    assert.deepEqual(await apply(), upgraded);
    const after = await constraints();
    for (const name of ["platform_receipt_scope","platform_order_event_scope",
      "invoice_projections_source_system_check","delivery_orders_source_identity_check"]) assert.ok(after.includes(name),name);
    const { rows: [state] } = await db.query(`SELECT
      has_table_privilege('ionflow_sales_hub_app','ionflow_sales_hub._prisma_migrations','SELECT,INSERT,UPDATE,DELETE') AS history,
      has_table_privilege('ionflow_sales_hub_app','ionflow_sales_hub.factory_business_events','INSERT') AS write,
      EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
        WHERE t.tgrelid='ionflow_sales_hub.factory_orders'::regclass
        AND p.oid='ionflow_sales_hub.protect_factory_order_immutable_fields()'::regprocedure
        AND t.tgenabled IN ('O','A') AND p.prosrc LIKE '%W1-FF%' AND p.prosrc LIKE '%platform%') AS guard,
      EXISTS (SELECT FROM pg_class WHERE relnamespace='shared'::regnamespace) AS shared_write`);
    assert.deepEqual(state, { history:false, write:true, guard:true, shared_write:false });
    if (observed) {
      for (const role of ["ionflow_sales_hub_owner", "ionflow_sales_hub_app"]) {
        const { rows: [acl] } = await db.query(`SELECT
          has_schema_privilege($1::name,'public','USAGE,CREATE') AS outside,
          has_schema_privilege($1::name,'ionflow_sales_hub','USAGE') AS home,
          has_table_privilege($1::name,'ionflow_sales_hub.factory_orders','SELECT') AS orders`, [role]);
        assert.deepEqual(acl, { outside:false, home:true, orders:true });
      }
    }
    t.diagnostic(`${baseline.length} prior + 3 upgrade, checksums and replay verified`);
  } finally {
    await db.end();
  }
}
