import { test } from "node:test";
import assert from "node:assert/strict";
import pg from "pg";
import { readFile } from "node:fs/promises";
import { manage } from "../src/server/factories/management.ts";
import { loadPreview } from "../src/server/factories/preview.ts";
import { requireFactoryActivation } from "../src/server/factories/activation.ts";
export async function setup(db) {
  const pass = crypto.randomUUID();
  const {
    rows: [login],
  } = await db.query(
    "SELECT format('CREATE ROLE preview_manager LOGIN PASSWORD %L',$1::text) ddl",
    [pass],
  );
  await db.query(login.ddl);
  await db.query(
    await readFile(
      new URL("fixtures/factory-management.sql", import.meta.url),
      "utf8",
    ),
  );
  process.env.FACTORY_MANAGEMENT_PREVIEW = "enabled";
  process.env.FACTORY_MANAGEMENT_PASSWORD = pass;
}
export function cases(owner) {
  const session = async () => "alice";
  const call = (method, path, body) =>
    manage(session, method, path.split("/"), body);
  const get = (path) => call("GET", path),
    post = (p, b) => call("POST", p, b),
    patch = (p, b) => call("PATCH", p, b);
  const edit = (p, r, status) =>
    patch(p, { version: r.version, name: r.name, status });
  let c, f, fp, cp, user, roles;
  test("platform guard rejects anonymous, global admin, scoped admin, inactive admin and non-route assignments", async () => {
    for (const uid of [null, "eve", "bob", "reader"])
      await assert.rejects(
        manage(async () => uid, "GET", ["companies"]),
        { status: uid ? 403 : 401 },
      );
    await assert.rejects(post("platform_admins", { userId: "1" }), {
      status: 404,
    });
    assert.throws(() => requireFactoryActivation(), { status: 403 });
  });
  test("production and wrong cluster fail closed", async () => {
    const cluster = process.env.FACTORY_PREVIEW_CLUSTER;
    try {
      process.env.NODE_ENV = "production";
      await assert.rejects(manage(assert.fail, "GET", ["companies"]), {
        status: 404,
      });
      process.env.NODE_ENV = "test";
      process.env.FACTORY_PREVIEW_CLUSTER = "preview-" + "0".repeat(32);
      await assert.rejects(post("companies", { code: "NO", name: "Wrong" }), {
        status: 403,
      });
    } finally {
      process.env.NODE_ENV = "test";
      process.env.FACTORY_PREVIEW_CLUSTER = cluster;
    }
  });
  test("company and factory defaults, normalization, uniqueness and absent company", async () => {
    c = await post("companies", { name: "Registry", code: " reg " });
    cp = "companies/" + c.id;
    assert.equal(c.status, "INACTIVE");
    assert.equal(c.code, "REG");
    await assert.rejects(post("companies", { name: "Dup", code: "REG" }), {
      status: 409,
    });
    const data = { name: "Test site", code: "new", companyId: c.id };
    f = await post("factories", data);
    fp = "factories/" + f.id;
    assert.equal(f.status, "DRAFT");
    assert.equal(f.code, "NEW");
    await assert.rejects(post("factories", data), { status: 409 });
    await assert.rejects(
      post("factories", { ...data, companyId: crypto.randomUUID() }),
      { status: 404 },
    );
  });
  test("immutable fields, no delete and invalid lifecycle", async () => {
    for (const k of ["code", "companyId", "id", "userId", "isAdmin"])
      await assert.rejects(
        patch(fp, { version: f.version, status: "DRAFT", name: "x", [k]: "x" }),
        { status: 400 },
      );
    await assert.rejects(call("DELETE", cp), { status: 400 });
    await assert.rejects(edit(fp, f, "ACTIVE"), { status: 400 });
    await assert.rejects(edit(fp, f, "INACTIVE"), { status: 400 });
    await assert.rejects(edit(cp, c, "OTHER"), { status: 400 });
  });
  test("concurrent updates cannot both succeed; stale timestamps rejected", async () => {
    const writes = await Promise.allSettled([
      edit(cp, c, "ACTIVE"),
      edit(cp, c, "ACTIVE"),
    ]);
    assert.equal(writes.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(
      writes.find((x) => x.status === "rejected").reason.status,
      409,
    );
    await assert.rejects(edit(cp, c, "ACTIVE"), { status: 409 });
    c = await get(cp);
  });
  test("settings isolated and validated, rejects stale creation and invalid color/timezone", async () => {
    const data = { version: null, color: "#176c65", timezone: "Asia/Bangkok" };
    for (const invalid of [{ color: "red" }, { timezone: "Invalid/Zone" }])
      await assert.rejects(patch(fp + "/settings", { ...data, ...invalid }), {
        status: 400,
      });
    await patch(fp + "/settings", data);
    await assert.rejects(patch(fp + "/settings", data), { status: 409 });
    assert.equal((await get(fp + "/settings")).color, data.color);
    const other = (await get("factories")).find((r) => r.id !== f.id);
    assert.equal(await get("factories/" + other.id + "/settings"), null);
  });
  test("draft member, role replacement, no platform or global grant, disable and reactivate", async () => {
    const db = owner();
    const { users, roles: list } = await get(fp + "/members");
    user = users.find((r) => r.name === "bob").id;
    roles = list.map((r) => r.id);
    const globals = async () =>
      (
        await db.query("SELECT role_id FROM app_user_roles WHERE user_id=$1", [
          user,
        ])
      ).rows;
    const saved = await globals();
    const inactive = (
      await db.query("SELECT id FROM app_roles WHERE NOT is_active")
    ).rows[0].id;
    for (const role of [inactive, "9999", "9223372036854775808"])
      await assert.rejects(
        post(fp + "/members", { userId: user, roles: [role] }),
        { status: 400 },
      );
    let m = await post(fp + "/members", { userId: user, roles });
    assert.equal(m.active, false);
    const url = fp + "/members/" + user;
    const change = (active) =>
      patch(url, { active, roles: [roles[1]], version: m.version });
    m = await change(true);
    const view = () => loadPreview(async () => "bob", f.id);
    assert.equal((await view()).state, "denied");
    f = await edit(fp, f, "ACTIVE");
    const preview = await view();
    assert.deepEqual(preview.data.factories.find((r) => r.id === f.id).roles, [
      "factory_user",
    ]);
    assert.ok(
      preview.data.factories
        .find((r) => r.code === "B")
        .roles.includes("factory_admin"),
    );
    await assert.rejects(
      manage(async () => "bob", "GET", ["companies"]),
      { status: 403 },
    );
    c = await edit(cp, c, "INACTIVE");
    assert.equal((await view()).state, "denied");
    c = await edit(cp, c, "ACTIVE");
    f = await edit(fp, f, "INACTIVE");
    assert.equal((await view()).state, "denied");
    f = await edit(fp, f, "ACTIVE");
    assert.equal((await view()).state, "ready");
    m = await change(false);
    assert.equal((await view()).state, "denied");
    assert.deepEqual(await globals(), saved);
  });
  test("verified actor, audit target and failed insert rollback", async () => {
    const db = owner();
    const history = await get(fp + "/audit");
    const actor = (
      await db.query("SELECT id FROM app_users WHERE firebase_uid='alice'")
    ).rows[0].id;
    assert.ok(history.length >= 6 && history.every((r) => r.actor === actor));
    assert.ok(
      history.some(
        (r) =>
          r.target === user && r.type === "member" && r.after.active === false,
      ),
    );
    await db.query(
      "REVOKE INSERT(actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data) ON factory_management_audit_logs FROM preview_manager",
    );
    try {
      await assert.rejects(edit(fp, f, "INACTIVE"), { status: 503 });
      assert.equal((await get(fp)).version, f.version);
    } finally {
      await db.query(
        "GRANT INSERT(actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data) ON factory_management_audit_logs TO preview_manager",
      );
    }
  });
  test("restricted writer cannot administer, delete, alter audit or change global definitions", async () => {
    const db = new pg.Client({
      host: "127.0.0.1",
      port: 59637,
      database: "factory_preview",
      user: "preview_manager",
      password: process.env.FACTORY_MANAGEMENT_PASSWORD,
      ssl: false,
    });
    await db.connect();
    try {
      await db.query("SET search_path=foliar_fertilizer,pg_catalog");
      for (const sql of [
        "UPDATE platform_admins SET is_active=true",
        "INSERT INTO platform_admins(user_id) VALUES(1)",
        "UPDATE app_roles SET is_active=false",
        "UPDATE app_user_roles SET role_id=1",
        "DELETE FROM factories",
        "DELETE FROM user_factory_roles",
        "UPDATE factory_management_audit_logs SET action='create'",
        "DELETE FROM factory_management_audit_logs",
        "TRUNCATE factory_management_audit_logs",
        "CREATE TABLE forbidden(id int)",
      ])
        await assert.rejects(db.query(sql), { code: "42501" });
    } finally {
      await db.end();
    }
  });
}
