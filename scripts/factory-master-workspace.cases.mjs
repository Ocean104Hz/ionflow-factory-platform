import assert from "node:assert/strict";
import { test } from "node:test";
import {
  fixtures,
  reconcileApproved,
  snapshotIdentity,
} from "./fixtures/master-reconciliation.mjs";
import { setup as managementFixtures } from "./factory-management.cases.mjs";
import { loadPreview } from "../src/server/factories/preview.ts";
import pg from "pg";

let source, approvals;
const view = (uid, id, op = "site_warehouse_master.read") =>
  loadPreview(async () => uid, id, op);
const insert = (db, r) =>
  db.query(
    `INSERT INTO factory_scoped_masters(factory_id,id,kind,code,payload,source_ref,version,updated_at)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8)`,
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
const admin = (owner, code) =>
  owner.query(
    `INSERT INTO user_factory_roles(user_id,factory_id,role_id)
 SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r
 WHERE u.firebase_uid='alice' AND f.code=$1 AND r.code='factory_admin'`,
    [code],
  );
export async function setup(owner, a, b) {
  // Existing fixture provides the negative global and platform admin identities.
  await managementFixtures(owner);
  await owner.query(`INSERT INTO user_factory_roles(user_id,factory_id,role_id)
 SELECT u.id,f.id,r.id FROM app_users u CROSS JOIN factories f CROSS JOIN app_roles r
 WHERE u.firebase_uid='reader' AND f.code='A' AND r.code='factory_user'`);
  const fixture = fixtures(a, b);
  source = fixture.source;
  const companies = new Map(
    (await owner.query("SELECT id,company_id FROM factories")).rows.map((r) => [
      r.id,
      r.company_id,
    ]),
  );
  approvals = source
    .filter((r) => fixture.mapping.has(r.ref))
    .map((r) => {
      const decision = fixture.mapping.get(r.ref);
      return {
        ...decision,
        ref: r.ref,
        ...snapshotIdentity(r),
        company: companies.get(decision.factory),
        reviewer: "fixture",
        reviewedAt: "2026-01-02T00:00:00Z",
        approved: true,
      };
    });
  const result = await reconcileApproved(owner, source, approvals);
  for (const r of result.valid) await insert(owner, r);
}
export async function browserSetup(owner) {
  await owner.query(`INSERT INTO factories(code,name,status,company_id) SELECT 'D','โรงงานทดลองว่าง','ACTIVE',id FROM companies WHERE code='A';
 INSERT INTO user_factory_access(user_id,factory_id,is_active) SELECT u.id,f.id,true FROM app_users u CROSS JOIN factories f WHERE u.firebase_uid='alice' AND f.code='D';
 UPDATE user_factory_access SET is_active=true WHERE user_id=(SELECT id FROM app_users WHERE firebase_uid='alice')`);
  await admin(owner, "B");
  await admin(owner, "D");
}
export function cases(state) {
  test("0034 snapshot approval, owner evidence, changed and missing source, repeat reconciliation", async (t) => {
    const { owner } = state();
    const first = await reconcileApproved(owner, source, approvals);
    assert.deepEqual(first.report, {
      source: 15,
      validMappings: 8,
      unmapped: ["09"],
      duplicates: ["13", "14"],
      invalidReferences: ["10", "11", "12"],
      payloadErrors: ["15"],
      expectedTarget: 8,
      changed: [],
      invalidOwner: [],
      missingSource: [],
    });
    assert.deepEqual(await reconcileApproved(owner, source, approvals), first);
    const changed = structuredClone(source);
    changed[0].version = "9007199254740994";
    changed[1].payload.name = "Revised";
    changed.pop();
    const result = await reconcileApproved(owner, changed, approvals);
    assert.deepEqual(result.report.changed, ["01", "02"]);
    assert.deepEqual(result.report.missingSource, ["15"]);
    assert.ok(result.report.invalidReferences.includes("04"));
    for (const edit of [
      { proof: "" },
      { factory: crypto.randomUUID() },
      { company: approvals[1].company },
      { approved: false },
    ]) {
      const copy = structuredClone(approvals);
      Object.assign(copy[0], edit);
      assert.deepEqual(
        (await reconcileApproved(owner, source, copy)).report.invalidOwner,
        ["01"],
      );
    }
    assert.equal(
      (await owner.query("SELECT FROM factory_scoped_masters")).rowCount,
      8,
    );
    t.diagnostic(JSON.stringify(first.report));
  });
  test("scope, JSON identity, immutable owner, type and case-insensitive constraints", async () => {
    const { owner, a, b } = state();
    const record = {
      ...source[3],
      factory: a,
      id: "test",
      ref: "new",
      code: "TEST",
    };
    const create = (parentId, code = "TEST", patch = {}) =>
      insert(owner, {
        ...record,
        code,
        payload: { ...record.payload, id: "test", code, parentId, ...patch },
      });
    await assert.rejects(create("s1", "main"), { code: "23505" });
    for (const p of ["s2", "w1", "absent"])
      await assert.rejects(create(p), { code: "23503" });
    for (const patch of [
      { id: "wrong" },
      { kind: "sites" },
      { code: "wrong" },
      { active: "true" },
      { parentId: null },
    ])
      await assert.rejects(create("s1", "TEST", patch), { code: "23514" });
    await assert.rejects(
      owner.query(
        "UPDATE factory_scoped_masters SET factory_id=$1 WHERE id='w3'",
        [b],
      ),
      { code: "23514" },
    );
  });
  test("platform admin, global admin, ordinary member, unknown operations and production denied", async () => {
    const { a, b, hidden, owner } = state();
    for (const [user, id] of [
      ["alice", a],
      ["eve", a],
      ["reader", a],
      ["bob", a],
      ["bob", hidden],
    ])
      assert.equal((await view(user, id)).state, "denied");
    assert.equal((await view(null, b)).state, "signedOut");
    assert.equal((await view("bob", b)).state, "ready");
    for (const op of ["use", "manage", "create", "update", "delete", "export"])
      assert.equal(
        (await view("bob", b, "site_warehouse_master." + op)).state,
        "denied",
      );
    try {
      process.env.NODE_ENV = "production";
      assert.deepEqual(
        await loadPreview(assert.fail, b, "site_warehouse_master.read"),
        { state: "disabled" },
      );
    } finally {
      process.env.NODE_ENV = "test";
    }
    await admin(owner, "A");
  });
  test("scoped system admin reads only A with parent, B same code different name; revocation enforced", async () => {
    const { owner, a, b } = state();
    const rows = (await view("alice", a)).data.masters;
    assert.equal(rows.length, 5);
    assert.equal(rows.find((r) => r.code === "MAIN").site.name, "North");
    assert.equal(rows.find((r) => r.id === "w3").site, null);
    assert.equal(rows.find((r) => r.id === "w4").site.active, false);
    assert.equal(rows[0].version, "9007199254740993");
    assert.equal(
      (await view("bob", b)).data.masters.find((r) => r.code === "MAIN").name,
      "Barley",
    );
    assert.equal((await view("alice", b)).state, "denied");
    assert.equal(
      (await loadPreview(async () => "alice", b)).data.canReadMasters,
      undefined,
    );
    for (const [table, field, predicate, off, on] of [
      ["companies", "status", "code='A'", "INACTIVE", "ACTIVE"],
      ["factories", "status", "code='A'", "DRAFT", "ACTIVE"],
      [
        "user_factory_access",
        "is_active",
        "factory_id=(SELECT id FROM factories WHERE code='A')",
        false,
        true,
      ],
    ]) {
      const set = (value) =>
        owner.query(
          "UPDATE " + table + " SET " + field + "=$1 WHERE " + predicate,
          [value],
        );
      await set(off);
      try {
        assert.equal((await view("alice", a)).state, "denied");
      } finally {
        await set(on);
      }
    }
  });
  test("admin lookup by ID, code, status and search stays inside one factory", async () => {
    const { a } = state();
    const list = async (lookup) =>
      (
        await loadPreview(
          async () => "alice",
          a,
          "site_warehouse_master.read",
          lookup,
        )
      ).data.masters;
    assert.deepEqual(await list({ kind: "warehouses", id: "w2" }), []);
    assert.deepEqual(await list({ kind: "warehouses", search: "Barley" }), []);
    assert.equal(
      (await list({ kind: "warehouses", code: "main" }))[0].name,
      "Rice",
    );
    assert.equal((await list({ kind: "sites", active: false }))[0].id, "s3");
    assert.equal((await list({ kind: "sites", id: "s1" }))[0].name, "North");
  });
  test("forced RLS, same connection, missing and invalid context, role isolation and SELECT only", async (t) => {
    const { owner, a, b } = state();
    const {
      rows: [ids],
    } = await owner.query(
      "SELECT (SELECT id FROM app_users WHERE firebase_uid='alice') u,(SELECT id FROM companies WHERE code='A') ca,(SELECT id FROM companies WHERE code='B') cb",
    );
    const pool = new pg.Pool({
      host: "127.0.0.1",
      port: 59637,
      user: "foliar_fertilizer_app",
      database: "factory_preview",
      password: process.env.FACTORY_PREVIEW_PASSWORD,
      max: 1,
      ssl: false,
    });
    const sql =
      "SELECT factory_id FROM foliar_fertilizer.factory_scoped_masters";
    try {
      const {
        rows: [r],
      } = await pool.query(
        `SELECT pg_backend_pid() pid,relrowsecurity AND relforcerowsecurity AND relowner<>r.oid AND NOT rolsuper AND NOT rolbypassrls ok FROM pg_class JOIN pg_roles r ON rolname=current_user WHERE pg_class.oid='foliar_fertilizer.factory_scoped_masters'::regclass`,
      );
      assert.equal(r.ok, true);
      for (const [id, co, u, n] of [
        [a, ids.ca, ids.u, 5],
        [b, ids.cb, ids.u, 0],
        ["bad", ids.ca, ids.u, 0],
        [a, ids.cb, ids.u, 0],
        [a, ids.ca, "bad", 0],
      ]) {
        const db = await pool.connect();
        try {
          assert.equal((await db.query(sql)).rowCount, 0);
          await db.query("BEGIN READ ONLY");
          assert.equal(
            (
              await db.query(
                "SELECT pg_backend_pid() pid,set_config('ionflow.factory_id',$1,true),set_config('ionflow.company_id',$2,true),set_config('ionflow.user_id',$3,true)",
                [id, co, u],
              )
            ).rows[0].pid,
            r.pid,
          );
          const rows = (await db.query(sql)).rows;
          assert.equal(rows.length, n);
          assert.ok(rows.every((x) => x.factory_id === a));
          await db.query(n ? "COMMIT" : "ROLLBACK");
          assert.equal((await db.query(sql)).rowCount, 0);
        } finally {
          db.release();
        }
      }
      t.diagnostic("max=1 backend " + r.pid);
      for (const stmt of ["DELETE FROM", "UPDATE", "INSERT INTO", "TRUNCATE"])
        await assert.rejects(
          pool.query(
            stmt +
              " foliar_fertilizer.factory_scoped_masters" +
              (stmt === "UPDATE"
                ? " SET code='X'"
                : stmt === "INSERT INTO"
                  ? " DEFAULT VALUES"
                  : ""),
          ),
          { code: "42501" },
        );
    } finally {
      await pool.end();
    }
  });
}
