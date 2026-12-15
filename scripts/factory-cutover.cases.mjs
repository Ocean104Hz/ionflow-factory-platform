import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setTimeout as pause } from "node:timers/promises";
import pg from "pg";
import {
  fixtures,
  snapshotIdentity,
} from "./fixtures/master-reconciliation.mjs";
import { source, inspect, rehearse } from "./fixtures/master-cutover.mjs";
import {
  legacyRead,
  administrationImpact,
} from "../src/server/factories/legacy-boundary.ts";
import { masterAction } from "../src/server/factories/master-actions.ts";
import {
  historicalWarehouse,
  validateCopy,
} from "../src/server/factories/master-reference.ts";
import { loadPreview } from "../src/server/factories/preview.ts";
import { requireFactoryActivation } from "../src/server/factories/activation.ts";
import {
  masterKinds,
  blankMaster,
} from "../src/features/master-data/master-domain.ts";

const approvals = [];
const call = (uid, ...args) => masterAction(async () => uid, ...args);
const legacy = (uid, write = false) =>
  legacyRead(async () => uid, "masters", write);
const status = async (db) =>
  (await db.query("SELECT phase FROM rehearsal_state")).rows[0].phase;
const put = (db, r) =>
  db.query(
    "INSERT INTO settings_masters(id,kind,code,payload,version,updated_at) VALUES($1,$2,$3,$4,$5,$6)",
    [r.id, r.kind, r.code, r.payload, r.version, r.updated_at],
  );
const decision = (r, factory, company) => ({
  ref: r.ref,
  ...snapshotIdentity(r),
  factory,
  company,
  approved: true,
  proof: "fixture:" + r.ref,
  reviewer: "fixture-owner",
  reviewedAt: "2026-01-01T00:00:00Z",
});
export async function setup(db, a, b) {
  const pass = crypto.randomUUID();
  await db.query(
    (
      await db.query(
        "SELECT format('CREATE ROLE preview_legacy LOGIN PASSWORD %L',$1::text) ddl",
        [pass],
      )
    ).rows[0].ddl,
  );
  process.env.LEGACY_REHEARSAL_PASSWORD = pass;
  await db.query(
    await readFile(
      new URL("./fixtures/master-cutover.sql", import.meta.url),
      "utf8",
    ),
  );
  const { source: seed, mapping } = fixtures(a, b);
  const owners = new Map();
  for (const r of seed.slice(0, 8)) {
    // The real legacy UNIQUE(kind,code) cannot hold the same code twice.
    const factory = mapping.get(r.ref).factory;
    if (factory === b) r.code = r.payload.code = "B_" + r.code;
    if (r.id === "w4") r.payload.active = true;
    await put(db, r);
    owners.set(r.id, factory);
  }
  for (const kind of Object.keys(masterKinds).filter(
    (k) => !["sites", "warehouses"].includes(k),
  )) {
    const row = {
      ...blankMaster(kind, "legacy_" + kind),
      name: kind,
      code: kind.toUpperCase(),
    };
    await db.query(
      "INSERT INTO settings_masters(id,kind,code,payload) VALUES($1,$2,$3,$4)",
      [row.id, kind, row.code, row],
    );
  }
  const registry = new Map(
    (await db.query("SELECT id,company_id FROM factories")).rows.map((r) => [
      r.id,
      r.company_id,
    ]),
  );
  for (const r of await source(db))
    approvals.push(
      decision(r, owners.get(r.id), registry.get(owners.get(r.id))),
    );
}

export function cases(state) {
  test("approved legacy read is independent from scoped membership, global roles and production", async () => {
    const { a, b } = state();
    assert.equal((await legacy("bob")).length, 21);
    assert.equal((await loadPreview(async () => "bob", b)).state, "ready");
    assert.equal((await loadPreview(async () => "bob", a)).state, "denied");
    for (const uid of ["eve", "alice", "reader"])
      for (const write of [true, false])
        await assert.rejects(legacy(uid, write), { status: 403 });
    await assert.rejects(legacy(null), { status: 401 });
    assert.throws(() => requireFactoryActivation(), { status: 403 });
    process.env.NODE_ENV = "production";
    try {
      await assert.rejects(legacyRead(assert.fail, "masters", false), {
        status: 403,
      });
    } finally {
      process.env.NODE_ENV = "test";
    }
  });
  test("identity links, reset, status, shared grants and module edits are blocked before side effects", async () => {
    const { owner } = state();
    const user = (
      await owner.query("SELECT id FROM app_users WHERE firebase_uid='alice'")
    ).rows[0].id;
    const role = (
      await owner.query("SELECT id FROM app_roles WHERE code='fixture_reader'")
    ).rows[0].id;
    for (const [body, impact] of [
      [{ action: "sendPasswordSetup", id: user }, "protected-user"],
      [
        {
          action: "saveUser",
          firebaseUid: "alice",
          email: "other@example.test",
          active: false,
          roleIds: [],
        },
        "protected-user",
      ],
      [
        { action: "saveUser", email: "ALICE@example.test", roleIds: [role] },
        "protected-user",
      ],
      [
        {
          action: "saveRole",
          id: role,
          code: "renamed",
          moduleKeys: ["settings"],
        },
        "protected-role",
      ],
      [
        { action: "saveRole", code: "fixture_reader", moduleKeys: [] },
        "protected-role",
      ],
      [
        { action: "saveUser", email: "new@example.test", roleIds: [role] },
        "unreviewed",
      ],
    ]) {
      assert.equal(await administrationImpact(owner, body), impact);
      await assert.rejects(
        legacyRead(async () => "eve", "access", true, body),
        { status: 403 },
      );
    }
  });
  test("unmapped, owner mismatch, deleted source, duplicate, parent, changed payload and version", async () => {
    const { owner, a, b } = state();
    const check = async (list, key) =>
      assert.ok((await inspect(owner, list)).report[key].length, key);
    await check(approvals.slice(1), "unmapped");
    await check(
      approvals.map((x, i) => (i ? x : { ...x, factory: b })),
      "invalidOwner",
    );
    await owner.query("BEGIN");
    try {
      await owner.query("DELETE FROM settings_masters WHERE id='w3'");
      await check(approvals, "missingSource");
      await owner.query(
        "UPDATE settings_masters SET version=version+1 WHERE id='w1'",
      );
      await owner.query(
        "UPDATE settings_masters SET payload=jsonb_set(payload,'{name}',to_jsonb('delta'::text)) WHERE id='s1'",
      );
      assert.deepEqual(
        (await inspect(owner, approvals)).report.changed.sort(),
        ["s1", "w1"],
      );
      for (const r of fixtures(a, b).source.slice(9, 14)) await put(owner, r);
      const extra = (await source(owner))
        .filter((r) => !approvals.some((x) => x.ref === r.ref))
        .map((r) =>
          decision(r, a, approvals.find((x) => x.factory === a).company),
        );
      const { report } = await inspect(owner, [...approvals, ...extra]);
      assert.equal(report.duplicates.length, 2);
      assert.equal(report.invalidReferences.length, 3);
    } finally {
      await owner.query("ROLLBACK");
    }
    await assert.rejects(
      rehearse(owner, approvals.slice(1), "backfill"),
      /conflict/,
    );
    assert.equal((await inspect(owner, approvals)).missing.length, 8);
  });
  test("interrupted importer rolls back sites on disconnect; restart imports eight once", async () => {
    const { owner, config } = state();
    const db = new pg.Client(config);
    await db.connect();
    try {
      await assert.rejects(
        rehearse(db, approvals, "backfill", {
          afterSite: async () => {
            assert.equal(
              (await db.query("SELECT FROM factory_scoped_masters")).rowCount,
              3,
            );
            await db.end();
            throw Error("disconnect");
          },
        }),
        /disconnect/,
      );
    } finally {
      await db.end();
    }
    assert.equal((await inspect(owner, approvals)).total, 0);
    await assert.rejects(
      rehearse(owner, approvals, "cutover"),
      /Missing target/,
    );
    assert.deepEqual(await rehearse(owner, approvals, "backfill"), {
      inserted: 8,
      total: 8,
    });
    assert.deepEqual(await rehearse(owner, approvals, "backfill"), {
      inserted: 0,
      total: 8,
    });
    const r = await inspect(owner, approvals);
    assert.deepEqual([r.missing, r.unexpected, r.conflicts], [[], [], []]);
    assert.equal(await status(owner), "legacy");
  });
  test("source drift, pre-cutover scoped writes and failed switch never change the writer", async () => {
    const { owner, a } = state();
    assert.equal(
      (await loadPreview(async () => "alice", a, "site_warehouse_master.read"))
        .state,
      "denied",
    );
    await assert.rejects(call("alice", a, "pr.options", { search: "" }), {
      status: 503,
    });
    await assert.rejects(
      owner.query(
        "INSERT INTO factory_scoped_masters(factory_id,id,kind,code,payload,source_ref,version,updated_at) SELECT factory_id,id,kind,code,payload,source_ref,version,updated_at FROM factory_scoped_masters LIMIT 1",
      ),
      { code: "42501" },
    );
    await assert.rejects(
      call(
        "alice",
        a,
        "edit",
        { name: "Not yet", active: true, revision: "1", parentId: "s1" },
        "w1",
      ),
      { status: 503 },
    );
    await owner.query(
      "UPDATE settings_masters SET version=version+1 WHERE id='w1'",
    );
    await assert.rejects(rehearse(owner, approvals, "cutover"), /conflict/);
    const r = await inspect(owner, approvals);
    assert.deepEqual(r.report.changed, ["w1"]);
    assert.deepEqual(r.unexpected, ["w1"]);
    await owner.query(
      "UPDATE settings_masters SET version=version-1 WHERE id='w1'",
    );
    await assert.rejects(
      rehearse(owner, approvals, "cutover", {
        beforeCommit: () => {
          throw Error("switch failure");
        },
      }),
      /switch failure/,
    );
    assert.equal(await status(owner), "legacy");
    await rehearse(owner, approvals, "cutover");
    await rehearse(owner, approvals, "recover");
    assert.equal((await legacy("bob")).length, 21);
  });
  test("old writer queues at final lock, then trigger fences writes after commit, other 13 kinds survive", async () => {
    const { owner, config } = state();
    const old = new pg.Client({
      ...config,
      user: "foliar_fertilizer_app",
      password: process.env.FACTORY_PREVIEW_PASSWORD,
    });
    await old.connect();
    let pending;
    try {
      const sql =
        "UPDATE foliar_fertilizer.settings_masters SET version=version+1 WHERE id='s1'";
      await rehearse(owner, approvals, "cutover", {
        beforeCommit: async () => {
          pending = old.query(sql).then(
            () => null,
            (e) => e.code,
          );
          for (let i = 0; i < 50; i++) {
            if (
              (
                await owner.query(
                  "SELECT FROM pg_locks WHERE pid=$1 AND NOT granted AND relation='settings_masters'::regclass",
                  [old.processID],
                )
              ).rowCount
            )
              return;
            await pause(10);
          }
          assert.fail("writer did not queue");
        },
      });
      assert.equal(await pending, "42501");
      for (const statement of [
        sql,
        "UPDATE foliar_fertilizer.settings_masters SET kind='units' WHERE id='w1'",
        "INSERT INTO foliar_fertilizer.settings_masters VALUES('later','sites','NEW','{}')",
        "UPDATE foliar_fertilizer.settings_masters SET kind='sites' WHERE id='legacy_units'",
        "TRUNCATE foliar_fertilizer.settings_masters",
      ])
        await assert.rejects(old.query(statement), { code: "42501" });
      assert.equal(
        (
          await old.query(
            "UPDATE foliar_fertilizer.settings_masters SET version=version+1 WHERE kind NOT IN ('sites','warehouses')",
          )
        ).rowCount,
        13,
      );
      assert.equal((await legacy("bob")).length, 13);
      assert.equal((await inspect(owner, approvals)).conflicts.length, 0);
      assert.equal(await status(owner), "scoped");
    } finally {
      await old.end();
    }
  });
  test("PR/PO sandbox rules differ from selection; unresolved history never falls back to code", async () => {
    const { a, b, owner } = state();
    for (const action of ["sandbox-pr", "sandbox-po"]) {
      const ref = (id) => call("alice", a, action, { factoryId: a, id });
      assert.equal((await ref("w1")).site.id, "s1");
      for (const id of ["w3", "w4"])
        await assert.rejects(ref(id), { status: 409 });
      for (const id of ["forged", "w2"])
        await assert.rejects(ref(id), { status: 404 });
    }
    await assert.rejects(
      call("reader", a, "sandbox-po", { factoryId: a, id: "w1" }),
      { status: 403 },
    );
    assert.equal(
      (await call("reader", a, "pr.snapshot", { factoryId: a, id: "w3" })).site,
      null,
    );
    const clone = await call("bob", b, "create", {
      kind: "warehouses",
      code: "MAIN",
      name: "South grain",
      active: true,
      parentId: "s2",
    });
    const other = await call("bob", b, "pr.snapshot", {
      factoryId: b,
      id: clone.id,
    });
    assert.equal(other.code, "MAIN");
    assert.equal(other.name, "South grain");
    assert.equal(historicalWarehouse(a, other).state, "unresolved");
    assert.equal(historicalWarehouse(a, { code: "MAIN" }).state, "unresolved");
    assert.equal(
      (await owner.query("SELECT FROM purchasing_documents")).rowCount,
      0,
    );
  });
  test("rename and deactivate preserve history; no reverse switch or overwrite after mutation", async () => {
    const { a, owner } = state();
    const current = () =>
      call("alice", a, "sandbox-pr", { factoryId: a, id: "w1" });
    const original = await current();
    const row = {
      parentId: "s1",
      name: "Fresh rice",
      active: true,
      revision: "1",
    };
    await call("alice", a, "edit", row, "w1");
    const next = await current();
    assert.equal(next.name, "Fresh rice");
    assert.throws(() => validateCopy(next, original), { status: 409 });
    await call(
      "alice",
      a,
      "edit",
      { ...row, active: false, revision: "2" },
      "w1",
    );
    await assert.rejects(current(), { status: 404 });
    await assert.rejects(
      call("alice", a, "sandbox-po", { factoryId: a, id: "w1" }),
      { status: 404 },
    );
    assert.equal(historicalWarehouse(a, original).snapshot.name, "Rice");
    const result = await inspect(owner, approvals);
    assert.deepEqual(result.conflicts, ["w1"]);
    assert.equal(result.unexpected.length, 1);
    await assert.rejects(rehearse(owner, approvals, "recover"), /conflict/);
    await assert.rejects(
      rehearse(owner, approvals, "backfill"),
      /Wrong writer/,
    );
    assert.equal(await status(owner), "scoped");
    assert.equal(
      (await source(owner)).find((r) => r.id === "w1").payload.name,
      "Rice",
    );
    assert.equal((await call("alice", a, "history")).length, 2);
    assert.equal(
      (
        await loadPreview(
          async () => "alice",
          a,
          "site_warehouse_master.read",
          { kind: "warehouses", id: "w1" },
        )
      ).data.masters[0].revision,
      "3",
    );
    assert.equal(
      (await owner.query("SELECT FROM purchasing_documents")).rowCount,
      0,
    );
  });
}
