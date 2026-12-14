import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import pg from "pg";
import { findFactoryUserByUid } from "../src/server/auth/access-repository.ts";
import { createFactoryTransactions } from "../src/server/database/factory-transaction.ts";

const dir = process.env.REGISTRY_TEST_PGDATA;
const password = process.env.REGISTRY_TEST_PASSWORD;
const appPassword = crypto.randomUUID();
const config = {
  host: "127.0.0.1",
  port: 59637,
  database: "production",
  ssl: false,
  connectionTimeoutMillis: 3000,
};

import { masterPilot } from "../src/server/factories/master-pilot.ts";
import { configuration } from "../src/server/factories/modules.ts";
import { requireFactoryActivation } from "../src/server/factories/activation.ts";
import { fixtures, reconcile } from "./fixtures/master-reconciliation.mjs";
import { readFactoryMasters } from "../src/server/factory-masters.ts";
import { masterError } from "../src/features/master-data/master-domain.ts";
const cluster = process.env.FACTORY_PREVIEW_CLUSTER;
const denied = { status: 403 };
let owner, pool, a, b, c, input, converted, alice, bob, ctx;
const moduleKey = "fixture_master_read";
function boundary(uid) {
  return createFactoryTransactions(
    async () => (uid ? findFactoryUserByUid(uid) : null),
    async (context, mode) => {
      if (
        mode !== "read" ||
        process.env.NODE_ENV !== "test" ||
        !context.roles.includes("fixture_reader") ||
        !context.modules.includes(moduleKey)
      )
        return null;
      const identity = await pool.query(
        "SELECT current_setting('cluster_name')=$1 AND inet_server_port()=59637 AND inet_server_addr()='127.0.0.1'::inet AND current_user='foliar_fertilizer_app' ok",
        [cluster],
      );
      if (!identity.rows[0].ok) return null;
      const fixture = (
        await configuration(pool, context.factoryId)
      ).modules.find((m) => m.key === moduleKey);
      if (!fixture?.enabled || !fixture.active || fixture.eligible) return null;
      // Evidence applies only to this isolated fixture with no reachable routes.
      return {
        operation: {
          module: moduleKey,
          action: "fixture.master.list",
          role: "fixture_reader",
          mode,
        },
        readiness: {
          companyVerified: true,
          factoryVerified: true,
          membershipApproved: true,
          authorizationReady: true,
          scopedDatabaseReady: true,
          businessModuleReady: true,
          factoryModuleEnabled: true,
          legacyRoutesProtected: true,
          isolationVerified: true,
        },
      };
    },
  );
}
const insert = (r) =>
  owner.query(
    `INSERT INTO foliar_fertilizer.factory_scoped_masters
(factory_id,id,kind,code,payload,source_ref,version,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
    [
      r.factory,
      r.id,
      r.kind,
      r.code,
      r.payload,
      r.ref,
      r.version,
      r.updated_at,
    ],
  );
before(async () => {
  assert.equal(process.env.NODE_ENV, "test");
  assert.match(cluster, /^preview-[a-f0-9]{32}$/);
  assert.ok(dir && password && path.dirname(dir) === path.resolve(tmpdir()));
  assert.match(path.basename(dir), /^registry-test-[0-9a-f-]{36}$/);
  assert.equal(globalThis.foliarAccessPool, undefined);
  owner = new pg.Client({
    ...config,
    user: "foliar_fertilizer_owner",
    password,
  });
  await owner.connect();
  const {
    rows: [identity],
  } = await owner.query(
    "SELECT current_setting('data_directory') AS dir,to_regnamespace('foliar_fertilizer') AS existing",
  );
  assert.equal(path.resolve(identity.dir), dir);
  assert.equal(identity.existing, null);
  const proof = await owner.query(
    "SELECT current_database()='production' AND current_setting('cluster_name')=$1 AND inet_server_addr()='127.0.0.1'::inet AND inet_server_port()=59637 AND current_user='foliar_fertilizer_owner' AS ok",
    [cluster],
  );
  assert.equal(proof.rows[0].ok, true);
  // A new local login, with a random fixture-only password. No SET ROLE or owner pool.
  const {
    rows: [login],
  } = await owner.query(
    "SELECT format('CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD %L',$1::text) AS ddl",
    [appPassword],
  );
  await owner.query(login.ddl);
  await owner.query("CREATE SCHEMA foliar_fertilizer");
  for (const file of [
    "0001_foliar_fertilizer_access",
    "0002_factory_settings",
    "0030_company_factory_foundation",
    "0031_factory_membership",
    "0032_factory_management",
    "0033_factory_module_configuration",
  ]) {
    await owner.query(
      await readFile(
        new URL("../migrations/" + file + ".up.sql", import.meta.url),
        "utf8",
      ),
    );
  }
  await owner.query(
    await readFile(
      new URL("./fixtures/factory-isolation.sql", import.meta.url),
      "utf8",
    ),
  );

  await owner.query(
    await readFile(
      new URL("./fixtures/factory-master-pilot.sql", import.meta.url),
      "utf8",
    ),
  );
  await owner.query("SET search_path=foliar_fertilizer,pg_catalog");
  [a, b, c] = (
    await owner.query("SELECT id FROM factories ORDER BY code")
  ).rows.map((x) => x.id);
  input = fixtures(a, b);
  converted = reconcile(input, new Set([a, b, c]));
  for (const row of converted.valid) await insert(row);
  pool = new pg.Pool({
    ...config,
    user: "foliar_fertilizer_app",
    password: appPassword,
    max: 1,
    options: "-c search_path=pg_catalog -c statement_timeout=5000",
  });
  globalThis.foliarAccessPool = pool;
  alice = masterPilot(boundary("alice"), cluster);
  bob = masterPilot(boundary("bob"), cluster);
  ctx = await boundary("alice").resolveFactoryContext(a);
});
after(async () => {
  if (globalThis.foliarAccessPool === pool) delete globalThis.foliarAccessPool;
  await pool?.end();
  await owner?.end();
});
test("reconciliation is deterministic, quarantines both colliding codes and never defaults ownership", async (t) => {
  assert.deepEqual(converted.report, {
    source: 15,
    validMappings: 8,
    unmapped: ["09"],
    duplicates: ["13", "14"],
    invalidReferences: ["10", "11", "12"],
    payloadErrors: ["15"],
    expectedTarget: 8,
  });
  assert.deepEqual(reconcile(input, new Set([a, b, c])), converted);
  assert.equal(
    (await owner.query("SELECT FROM factory_scoped_masters")).rowCount,
    8,
  );
  assert.deepEqual(
    (
      await owner.query(
        "SELECT payload FROM factory_scoped_masters ORDER BY source_ref",
      )
    ).rows.map((r) => r.payload),
    converted.valid.map((r) => r.payload),
  );
  t.diagnostic(JSON.stringify(converted.report));
});
const row = (parentId, code = "NEW", factory = a) => ({
  factory,
  id: "new",
  ref: "test",
  kind: "warehouses",
  code,
  payload: {
    ...input.source[3].payload,
    id: "new",
    name: "New",
    code,
    parentId,
  },
  version: "1",
  updated_at: "2026-01-01",
});
test("typed composite FK rejects other factory, missing and warehouse parents", async () => {
  for (const p of ["s2", "absent", "w1"])
    await assert.rejects(insert(row(p)), { code: "23503" });
});
test("case insensitive uniqueness and unknown factory", async () => {
  await assert.rejects(insert(row("", "main")), { code: "23505" });
  await assert.rejects(insert(row("", "NEW", crypto.randomUUID())), {
    code: "23503",
  });
});
test("optional parent, unchanged inactive parent and new inactive reference", async () => {
  assert.equal((await alice.warehouseById(a, "w3")).site, null);
  const old = await alice.listWarehouses(a, { active: false });
  assert.equal(old.length, 1);
  assert.equal(old[0].site.active, false);
  const state = {
    rows: converted.valid.filter((r) => r.factory === a).map((r) => r.payload),
    personnel: [],
    used: [],
  };
  assert.equal(masterError(state, input.source[6].payload), "");
  assert.match(masterError(state, row("s3").payload), /เปิดใช้งาน/);
});
test("same code across scopes and authorized parent with exact bigint version", async () => {
  const first = await alice.warehouseByCode(a, " main ");
  assert.deepEqual(first, {
    id: "w1",
    kind: "warehouses",
    code: "MAIN",
    name: "Rice",
    active: true,
    version: "9007199254740993",
    site: { id: "s1", code: "SITE", name: "North", active: true },
  });
  assert.equal((await bob.warehouseByCode(b, "MAIN")).name, "Barley");
  assert.deepEqual(
    (await alice.listSites(a)).map((s) => s.id),
    ["s3", "s1"],
  );
  assert.equal((await alice.listSites(a, { active: true })).length, 1);
  assert.deepEqual(await alice.listWarehouses(c), []);
});
test("search, filters and ID cannot reach B", async () => {
  assert.deepEqual(await alice.listWarehouses(a, { search: "barley" }), []);
  assert.deepEqual(await alice.listWarehouses(a, { search: "%" }), []);
  assert.equal(
    (await alice.listWarehouses(a, { search: "riCe", active: true })).length,
    1,
  );
  assert.equal(await alice.warehouseById(a, "w2"), null);
  assert.equal(await alice.warehouseByCode(a, "B2"), null);
});
test("unauthenticated, forged and unauthorized selectors denied", async () => {
  await assert.rejects(masterPilot(boundary(null), cluster).listSites(a), {
    status: 401,
  });
  for (const id of ["bad", b, crypto.randomUUID(), ctx])
    await assert.rejects(alice.listSites(id), denied);
});
test("revoked membership, disabled configuration or missing grant deny next request", async () => {
  for (const [table, field, predicate] of [
    ["user_factory_access", "is_active", "factory_id=$1"],
    ["factory_modules", "is_enabled", "factory_id=$1"],
    ["app_modules", "is_active", "module_key=$1"],
  ]) {
    const set = (v) =>
      owner.query(
        "UPDATE " + table + " SET " + field + "=$2 WHERE " + predicate,
        [table === "app_modules" ? moduleKey : a, v],
      );
    await set(false);
    try {
      await assert.rejects(alice.listSites(a), denied);
    } finally {
      await set(true);
    }
  }
  const sql =
    "SELECT role_id,module_key FROM app_role_modules WHERE module_key=$1";
  const grant = (await owner.query(sql, [moduleKey])).rows[0];
  await owner.query("DELETE FROM app_role_modules WHERE module_key=$1", [
    moduleKey,
  ]);
  try {
    await assert.rejects(alice.listSites(a), denied);
  } finally {
    await owner.query("INSERT INTO app_role_modules VALUES ($1,$2)", [
      grant.role_id,
      moduleKey,
    ]);
  }
});

const sql = "SELECT factory_id FROM foliar_fertilizer.factory_scoped_masters";
test("restricted non-owner role, RLS flags, no context and no write grants", async () => {
  const { rows } =
    await pool.query(`SELECT current_user=session_user AND NOT r.rolsuper AND NOT r.rolbypassrls
 AND c.relowner<>r.oid AND c.relrowsecurity AND c.relforcerowsecurity AND NOT has_any_column_privilege(c.oid,'INSERT,UPDATE')
 AND NOT has_table_privilege(c.oid,'DELETE,TRUNCATE') ok FROM pg_class c JOIN pg_roles r ON r.rolname=current_user
 WHERE c.oid='foliar_fertilizer.factory_scoped_masters'::regclass`);
  assert.deepEqual(rows, [{ ok: true }]);
  assert.equal((await pool.query(sql)).rowCount, 0);
  await assert.rejects(
    pool.query("UPDATE foliar_fertilizer.factory_scoped_masters SET code='X'"),
    { code: "42501" },
  );
});
test("empty, malformed, mismatched company and invalid user RLS context return no rows", async () => {
  const db = await pool.connect();
  try {
    for (const args of [
      ["", ctx.companyId, ctx.userId],
      ["bad", ctx.companyId, ctx.userId],
      [a, "bad", ctx.userId],
      [a, ctx.companyId, "bad"],
      [b, ctx.companyId, ctx.userId],
    ]) {
      await db.query("BEGIN READ ONLY");
      try {
        await db.query(
          "SELECT set_config('ionflow.factory_id',$1,true),set_config('ionflow.company_id',$2,true),set_config('ionflow.user_id',$3,true)",
          args,
        );
        assert.equal((await db.query(sql)).rowCount, 0);
      } finally {
        await db.query("ROLLBACK");
      }
    }
  } finally {
    db.release();
  }
});
test("unscoped SELECT still isolates on same backend across commit and rollback", async (t) => {
  const guard = boundary("alice");
  const issued = await guard.resolveFactoryContext(a);
  const clean = async () => {
    const {
      rows: [r],
    } =
      await pool.query(`SELECT pg_backend_pid() pid,nullif(current_setting('ionflow.factory_id',true),'') f,
 nullif(current_setting('ionflow.user_id',true),'') u,nullif(current_setting('ionflow.company_id',true),'') c`);
    assert.deepEqual([r.f, r.u, r.c], [null, null, null]);
    return r.pid;
  };
  const pid = await clean();
  const rows = await guard.withFactoryRead(
    issued,
    (db) =>
      db.query`SELECT factory_id,pg_backend_pid() pid FROM foliar_fertilizer.factory_scoped_masters`,
  );
  assert.equal(rows.length, 5);
  assert.ok(rows.every((r) => r.factory_id === a && r.pid === pid));
  assert.equal(await clean(), pid);
  await assert.rejects(
    guard.withFactoryRead(
      issued,
      (db) =>
        db.query`UPDATE foliar_fertilizer.factory_scoped_masters SET code='X'`,
    ),
    (e) => ["42501", "25006"].includes(e.code),
  );
  assert.equal(await clean(), pid);
  assert.equal((await bob.listWarehouses(b)).length, 2);
  assert.equal(await clean(), pid);
  assert.equal((await pool.query(sql)).rowCount, 0);
  t.diagnostic("max=1 backend " + pid + " A=5 B warehouses=2 outside=0");
});
test("read transaction forbids writes even to a writable fixture and policy rejects write mode", async () => {
  const guard = boundary("alice");
  const issued = await guard.resolveFactoryContext(a);
  await assert.rejects(
    guard.withFactoryRead(
      issued,
      (db) =>
        db.query`UPDATE foliar_fertilizer.isolation_header SET document_no='X'`,
    ),
    { code: "25006" },
  );
  await assert.rejects(guard.withFactoryWrite(issued, assert.fail), denied);
  await assert.rejects(
    guard.withFactoryRead({ ...issued }, assert.fail),
    denied,
  );
});
test("production and wrong cluster rejected, default activation remains closed", async () => {
  assert.throws(() => requireFactoryActivation(), denied);
  let calls = 0;
  const observed = masterPilot(
    createFactoryTransactions(async () => {
      calls++;
      return findFactoryUserByUid("alice");
    }),
    cluster,
  );
  try {
    process.env.NODE_ENV = "production";
    await assert.rejects(observed.listSites(a), denied);
  } finally {
    process.env.NODE_ENV = "test";
  }
  assert.equal(calls, 0);
  const other = "preview-" + "0".repeat(32);
  try {
    process.env.FACTORY_PREVIEW_CLUSTER = other;
    await assert.rejects(
      masterPilot(boundary("alice"), other).listSites(a),
      denied,
    );
  } finally {
    process.env.FACTORY_PREVIEW_CLUSTER = cluster;
  }
});
test("legacy settings data and scoped lists remain separate", async () => {
  const legacy = {
    ...input.source[3].payload,
    id: "legacy",
    code: "LEGACY",
    parentId: "",
  };
  await owner.query(
    "INSERT INTO settings_masters(id,kind,code,payload) VALUES ($1,$2,$3,$4)",
    [legacy.id, legacy.kind, legacy.code, legacy],
  );
  const snapshot = await readFactoryMasters();
  assert.deepEqual(snapshot, { rows: [legacy], versions: { legacy: "1" } });
  assert.equal(await alice.warehouseByCode(a, "LEGACY"), null);
  assert.deepEqual(await readFactoryMasters(), snapshot);
});
test("database errors propagate with no legacy fallback", async () => {
  await owner.query(
    "ALTER TABLE factory_scoped_masters RENAME TO pilot_offline",
  );
  try {
    await assert.rejects(alice.listWarehouses(a), { code: "42P01" });
  } finally {
    await owner.query(
      "ALTER TABLE pilot_offline RENAME TO factory_scoped_masters",
    );
  }
  assert.equal((await alice.listWarehouses(a)).length, 3);
});
