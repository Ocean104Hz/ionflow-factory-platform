import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile } from "node:fs/promises";
import pg from "pg";
import { masterAction } from "../src/server/factories/master-actions.ts";
import { loadPreview } from "../src/server/factories/preview.ts";
import { requireFactoryActivation } from "../src/server/factories/activation.ts";
export async function setup(db) {
  for (const [role, key] of [
    ["preview_master", "MASTER_WRITER_PASSWORD"],
    ["preview_reference", "MASTER_REFERENCE_PASSWORD"],
  ]) {
    const pass = crypto.randomUUID();
    const login = await db.query(
      "SELECT format('CREATE ROLE %I LOGIN PASSWORD %L',$1::text,$2::text) ddl",
      [role, pass],
    );
    await db.query(login.rows[0].ddl);
    process.env[key] = pass;
  }
  await db.query(
    await readFile(
      new URL("./fixtures/master-write.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.query(
    "INSERT INTO factory_modules(factory_id,module_key,is_enabled) SELECT id,'pr',true FROM factories WHERE code IN ('A','B')",
  );
  process.env.MASTER_ACTIONS_PREVIEW = "enabled";
}
const call = (uid, ...args) => masterAction(async () => uid, ...args);
const site = {
  kind: "sites",
  name: "New site",
  code: "new",
  parentId: "",
  active: true,
};
const warehouse = {
  kind: "warehouses",
  name: "New warehouse",
  code: "new",
  parentId: "",
  active: true,
};
const edit = { name: "Edited", revision: "1", parentId: "", active: true };
export function cases(state) {
  test("master writes require disposable target, session and scoped admin, never platform/global", async () => {
    const { a, b, hidden } = state();
    assert.throws(() => requireFactoryActivation(), { status: 403 });
    for (const [u, f] of [
      ["eve", a],
      ["reader", a],
      ["alice", b],
      ["alice", hidden],
      [null, a],
    ])
      await assert.rejects(call(u, f, "create", site), {
        status: u ? 403 : 401,
      });
    await assert.rejects(
      call("alice", a, "create", { ...site, factory_id: b }),
      { status: 400 },
    );
    await assert.rejects(call("alice", a, "edit", edit, "w2"), { status: 404 });
    await assert.rejects(
      call("alice", a, "edit", { ...edit, code: "other" }, "w1"),
      { status: 400 },
    );
    const before = process.env.NODE_ENV;
    process.env.NODE_ENV = "production";
    try {
      await assert.rejects(masterAction(assert.fail, a, "create", site), {
        status: 404,
      });
    } finally {
      process.env.NODE_ENV = before;
    }
  });
  test("same codes across factories, scoped active parent, historical inactive parent and audit", async () => {
    const { a, b, owner } = state();
    const first = await call("alice", a, "create", site);
    const second = await call("bob", b, "create", site);
    assert.equal(first.revision, "1");
    await assert.rejects(call("alice", a, "create", { ...site, code: "NEW" }), {
      status: 409,
    });
    const w = await call("alice", a, "create", {
      ...warehouse,
      parentId: first.id,
    });
    for (const parentId of [second.id, w.id])
      await assert.rejects(
        call("alice", a, "create", { ...warehouse, code: "bad", parentId }),
        { status: 400 },
      );
    await call("alice", a, "edit", { ...edit, active: false }, first.id);
    await assert.rejects(
      call("alice", a, "create", {
        ...warehouse,
        code: "bad",
        parentId: first.id,
      }),
      { status: 400 },
    );
    await call(
      "alice",
      a,
      "edit",
      { ...edit, name: "Renamed", parentId: first.id },
      w.id,
    );
    const r = (
      await owner.query(
        "SELECT * FROM factory_scoped_masters WHERE factory_id=$1 AND id=$2",
        [a, w.id],
      )
    ).rows[0];
    assert.equal(r.name, "Renamed");
    assert.equal(r.payload.name, r.name);
    assert.equal(r.version, "1");
    assert.equal(r.revision, "2");
    assert.equal(r.parent_id, first.id);
    assert.match(r.source_ref, /^preview:/);
    const events = await call("alice", a, "history");
    assert.equal(events[0].before.name, warehouse.name);
    assert.equal(events[0].after.revision, "2");
    assert.ok(!events.some((e) => e.id === second.id));
    const selected = await call("reader", a, "pr.validate", {
      factoryId: a,
      id: w.id,
    });
    assert.equal(selected.name, "Renamed");
    await call(
      "alice",
      a,
      "edit",
      { ...edit, name: "Reopened", active: true, revision: "2" },
      first.id,
    );
    await call(
      "alice",
      a,
      "edit",
      { ...edit, revision: "2", active: false },
      w.id,
    );
    await assert.rejects(
      call("reader", a, "pr.validate", { factoryId: a, id: w.id }),
      { status: 404 },
    );
  });
  test("concurrent edits give one 409, parent race serializes", async () => {
    const { a } = state();
    const s = await call("alice", a, "create", {
      ...site,
      name: "Race",
      code: "race",
    });
    const race = await Promise.allSettled(
      ["First", "Second"].map((name) =>
        call("alice", a, "edit", { ...edit, name }, s.id),
      ),
    );
    assert.equal(race.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(race.find((r) => r.status === "rejected").reason.status, 409);
    const [close, add] = await Promise.allSettled([
      call(
        "alice",
        a,
        "edit",
        { ...edit, revision: "2", name: "Race closed", active: false },
        s.id,
      ),
      call("alice", a, "create", {
        ...warehouse,
        code: "race",
        name: "Racing",
        parentId: s.id,
      }),
    ]);
    assert.equal(close.status, "fulfilled");
    if (add.status === "rejected") assert.equal(add.reason.status, 400);
    else {
      const events = await call("alice", a, "history");
      assert.equal(events[0].id, s.id);
      assert.equal(events[1].id, add.value.id);
    }
  });
  test("imported source metadata stays stable on reparent, stale edit is rejected", async () => {
    const { a, owner } = state();
    const snapshot = async () =>
      (
        await owner.query(
          "SELECT version,source_ref,updated_at,code,id FROM factory_scoped_masters WHERE factory_id=$1 AND id='w4'",
          [a],
        )
      ).rows[0];
    const before = await snapshot();
    const move = { ...edit, name: "Moved", parentId: "s1" };
    await call("alice", a, "edit", move, "w4");
    assert.deepEqual(await snapshot(), before);
    assert.equal(
      (
        await loadPreview(
          async () => "alice",
          a,
          "site_warehouse_master.read",
          { kind: "warehouses", id: "w4" },
        )
      ).data.masters[0].site.id,
      "s1",
    );
    await assert.rejects(call("alice", a, "edit", move, "w4"), { status: 409 });
  });
  test("failed audit rolls back mutation", async () => {
    const { owner, a } = state();
    const grant =
      " INSERT(actor_user_id,factory_id,master_id,kind,action,before_data,after_data) ON factory_master_audit ";
    await owner.query("REVOKE" + grant + "FROM preview_master");
    try {
      await assert.rejects(
        call("alice", a, "create", { ...site, code: "ROLL", name: "Rollback" }),
        { status: 503 },
      );
      assert.equal(
        (
          await owner.query(
            "SELECT FROM factory_scoped_masters WHERE code='ROLL'",
          )
        ).rowCount,
        0,
      );
    } finally {
      await owner.query("GRANT" + grant + "TO preview_master");
    }
  });
  test("PR use only, minimal snapshot, disabled config, missing grant, revoked membership", async () => {
    const { owner, a, b } = state();
    const options = () => call("reader", a, "pr.options", { search: "main" });
    assert.deepEqual(await options(), [
      { id: "w1", code: "MAIN", name: "Rice" },
    ]);
    assert.equal(
      (await loadPreview(async () => "reader", a, "site_warehouse_master.read"))
        .state,
      "denied",
    );
    await assert.rejects(call("reader", a, "history"), { status: 403 });
    assert.deepEqual(
      await call("reader", a, "pr.validate", { factoryId: a, id: "w1" }),
      {
        factoryId: a,
        id: "w1",
        kind: "warehouses",
        code: "MAIN",
        name: "Rice",
        value: "MAIN",
      },
    );
    await assert.rejects(
      call("reader", a, "pr.validate", { factoryId: b, id: "w2" }),
      { status: 400 },
    );
    await assert.rejects(
      call("reader", a, "pr.validate", { factoryId: a, id: "w2" }),
      { status: 404 },
    );
    await assert.rejects(
      call("reader", a, "pr.validate", {
        factoryId: a,
        id: "w1",
        name: "fake",
      }),
      { status: 400 },
    );
    const config =
      "UPDATE factory_modules SET is_enabled=$1 WHERE factory_id=$2 AND module_key='pr'";
    await owner.query(config, [false, a]);
    try {
      await assert.rejects(options(), { status: 403 });
    } finally {
      await owner.query(config, [true, a]);
    }
    const access =
      "UPDATE user_factory_access SET is_active=$1 WHERE factory_id=$2";
    await owner.query(access, [false, a]);
    try {
      await assert.rejects(options(), { status: 403 });
      await assert.rejects(call("alice", a, "create", site), { status: 403 });
    } finally {
      await owner.query(access, [true, a]);
    }
    const removed = await owner.query(
      "DELETE FROM user_factory_roles WHERE factory_id=$1 AND user_id=(SELECT id FROM app_users WHERE firebase_uid='reader') AND role_id=(SELECT id FROM app_roles WHERE code='fixture_reader') RETURNING user_id,role_id",
      [a],
    );
    try {
      await assert.rejects(options(), { status: 403 });
    } finally {
      for (const r of removed.rows)
        await owner.query(
          "INSERT INTO user_factory_roles(user_id,factory_id,role_id) VALUES($1,$2,$3)",
          [r.user_id, a, r.role_id],
        );
    }
  });
  test("restricted writer RLS and local context reset, no delete/ownership/audit edits", async () => {
    const { a, b, owner } = state();
    const db = new pg.Client({
      host: "127.0.0.1",
      port: 59637,
      database: "factory_preview",
      user: "preview_master",
      password: process.env.MASTER_WRITER_PASSWORD,
    });
    await db.connect();
    try {
      await db.query("SET search_path=foliar_fertilizer,pg_catalog");
      const empty = async () =>
        assert.equal(
          (await db.query("SELECT * FROM factory_scoped_masters")).rowCount,
          0,
        );
      await empty();
      await db.query("BEGIN");
      const {
        rows: [row],
      } = await owner.query(
        "SELECT company_id,u.id FROM factories CROSS JOIN app_users u WHERE factories.id=$1 AND firebase_uid='alice'",
        [a],
      );
      await db.query(
        "SELECT set_config('ionflow.factory_id',$1,true),set_config('ionflow.company_id',$2,true),set_config('ionflow.user_id',$3,true),set_config('ionflow.operation','site_warehouse_master.manage',true)",
        [a, row.company_id, row.id],
      );
      assert.ok(
        (await db.query("SELECT * FROM factory_scoped_masters")).rowCount > 0,
      );
      assert.equal(
        (
          await db.query(
            "UPDATE factory_scoped_masters SET revision=revision+1 WHERE factory_id=$1",
            [b],
          )
        ).rowCount,
        0,
      );
      await assert.rejects(
        db.query(
          "INSERT INTO factory_scoped_masters(factory_id,id,kind,code,payload,source_ref,version,updated_at) SELECT $1::text::uuid,id,kind,code,payload,'preview:'||$1::text||':'||id,1,now() FROM factory_scoped_masters WHERE id='w1'",
          [b],
        ),
        { code: "42501" },
      );
      await db.query("ROLLBACK");
      await empty();
      for (const sql of [
        "DELETE FROM factory_scoped_masters",
        "TRUNCATE factory_scoped_masters",
        "UPDATE factory_scoped_masters SET factory_id=factory_id",
        "UPDATE factory_master_audit SET action='update'",
        "DELETE FROM factory_master_audit",
        "TRUNCATE factory_master_audit",
      ])
        await assert.rejects(db.query(sql), { code: "42501" });
    } finally {
      await db.end();
    }
  });
}
export async function verifySaved(owner, a) {
  const {
    rows: [r],
  } = await owner.query(
    "SELECT m.name,m.active,m.revision,s.code FROM factory_scoped_masters m JOIN factory_scoped_masters s ON (s.factory_id,s.id)=(m.factory_id,m.parent_id) WHERE m.factory_id=$1 AND m.code='WEBWH'",
    [a],
  );
  assert.deepEqual(r, {
    name: "Web edited",
    active: false,
    revision: "3",
    code: "WEBST",
  });
  const log = await owner.query(
    "SELECT action FROM factory_master_audit l JOIN app_users u ON l.actor_user_id=u.id WHERE u.firebase_uid='alice' AND l.factory_id=$1 AND after_data->>'code'='WEBWH' ORDER BY l.created_at",
    [a],
  );
  assert.deepEqual(
    log.rows.map((r) => r.action),
    ["create", "update", "deactivate"],
  );
}
