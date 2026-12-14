import assert from "node:assert/strict";
import { test } from "node:test";
import { manage } from "../src/server/factories/management.ts";
import { loadPreview } from "../src/server/factories/preview.ts";
import { requireModuleOperation } from "../src/server/factories/modules.ts";

export function moduleCases(owner) {
  const alice = async () => "alice";
  const path = (id) => ["factories", id, "modules"];
  const get = (id) => manage(alice, "GET", path(id));
  const patch = (id, version, enabled, extra = {}) =>
    manage(alice, "PATCH", path(id), { version, enabled, ...extra });
  const set = async (id, keys) => patch(id, (await get(id)).version, keys);
  const keys = async (id) =>
    (await loadPreview(alice, id)).data.modules.map((m) => m.key);
  const audit = async (id) =>
    (
      await owner().query(
        `SELECT before_data,after_data,firebase_uid FROM factory_management_audit_logs JOIN app_users ON actor_user_id=app_users.id WHERE factory_id=$1 AND after_data ? 'modules' ORDER BY factory_management_audit_logs.created_at`,
        [id],
      )
    ).rows;
  let a, b, hidden;
  test("new factories start disabled, PK, FK, default and restricted grants", async () => {
    [a, b, hidden] = (
      await owner().query(
        "SELECT id FROM factories WHERE code IN ('A','B','C') ORDER BY code",
      )
    ).rows.map((r) => r.id);
    assert.equal((await get(a)).modules.filter((m) => m.enabled).length, 0);
    const insert = (id, k) =>
      owner().query(
        "INSERT INTO factory_modules(factory_id,module_key) VALUES($1,$2) RETURNING is_enabled",
        [id, k],
      );
    assert.equal((await insert(a, "pr")).rows[0].is_enabled, false);
    await assert.rejects(insert(a, "pr"), { code: "23505" });
    await assert.rejects(insert(crypto.randomUUID(), "pr"), { code: "23503" });
    await assert.rejects(insert(b, "unknown"), { code: "23503" });
    assert.deepEqual(
      (
        await owner().query(
          `SELECT has_any_column_privilege('foliar_fertilizer_app','factory_modules','INSERT,UPDATE') w,has_table_privilege('preview_manager','factory_modules','DELETE,TRUNCATE') d,has_any_column_privilege('preview_manager','app_modules','UPDATE') g`,
        )
      ).rows,
      [{ w: false, d: false, g: false }],
    );
  });
  test("management requires active platform assignment and exact factory selector", async () => {
    for (const who of [null, "bob", "eve", "reader"])
      await assert.rejects(
        manage(async () => who, "PATCH", path(a), {}),
        { status: who ? 403 : 401 },
      );
    await assert.rejects(get("bad"), { status: 400 });
    await assert.rejects(get(crypto.randomUUID()), { status: 404 });
    await assert.rejects(manage(alice, "POST", path(a), {}), { status: 400 });
    assert.deepEqual(await loadPreview(alice, hidden), { state: "denied" });
  });
  test("reject unknown, duplicate, admin, global status, readiness and missing dependencies", async () => {
    const { version } = await get(a);
    for (const k of [
      ["unknown"],
      ["pr", "pr"],
      ["platform_admin"],
      ["settings"],
      ["audit_log"],
      ["product_production_orders_v1"],
      ["invoices"],
      ["organic_extraction_material_ledger", "stock_rm_ff"],
      ["stock_products_bio"],
    ])
      await assert.rejects(patch(a, version, k), { status: 400 });
    for (const extra of [
      { readiness: "READY" },
      { is_active: true },
      { role: "factory_admin" },
    ])
      await assert.rejects(patch(a, version, ["pr"], extra), { status: 400 });
    await set(a, [
      "organic_extraction_material_ledger",
      "stock_rm_ff",
      "stock_raw_material_codes",
    ]);
    await set(a, ["bom", "product_production_orders_v1"]);
    await assert.rejects(set(a, ["product_production_orders_v1"]), {
      status: 400,
    });
    await set(a, []);
  });
  test("concurrent admin requests and replays commit exactly one change and actor", async () => {
    const { version } = await get(a);
    const count = (await audit(a)).length;
    const result = await Promise.allSettled([
      patch(a, version, ["pr"]),
      patch(a, version, ["bom"]),
    ]);
    assert.equal(result.filter((x) => x.status === "fulfilled").length, 1);
    assert.equal(
      result.find((x) => x.status === "rejected").reason.status,
      409,
    );
    const saved = await get(a);
    const enabled = saved.modules.filter((m) => m.enabled).map((m) => m.key);
    await assert.rejects(patch(a, version, enabled), { status: 409 });
    await patch(a, saved.version, enabled);
    const rows = await audit(a);
    assert.equal(rows.length, count + 1);
    assert.deepEqual(rows.at(-1), {
      firebase_uid: "alice",
      before_data: { modules: [] },
      after_data: { modules: enabled },
    });
  });
  test("failed audit rolls back all module writes", async () => {
    const old = await get(a);
    const priv =
      "INSERT(actor_user_id,action,target_type,target_id,company_id,factory_id,before_data,after_data) ON factory_management_audit_logs";
    await owner().query("REVOKE " + priv + " FROM preview_manager");
    try {
      await assert.rejects(set(a, ["pr", "bom"]), { status: 503 });
      assert.deepEqual(await get(a), old);
    } finally {
      await owner().query("GRANT " + priv + " TO preview_manager");
    }
  });
  test("workspace intersects active grants with desired config; operations remain denied and documents survive", async () => {
    const db = owner();
    const session = async () =>
      (
        await db.query(
          `SELECT id::text,firebase_uid AS "firebaseUid" FROM app_users WHERE firebase_uid='alice'`,
        )
      ).rows[0];
    await db.query(
      "INSERT INTO isolation_header(factory_id,document_no) VALUES($1,'KEEP')",
      [a],
    );
    await set(a, ["pr", "bom"]);
    await set(b, ["bom"]);
    assert.deepEqual(await keys(a), ["pr"]);
    assert.deepEqual(await keys(b), []);
    assert.deepEqual(
      (await loadPreview(async () => "bob", b)).data.modules.map((m) => m.key),
      ["bom"],
    );
    for (const [id, k] of [
      [a, "pr"],
      [a, "bom"],
      [b, "pr"],
      [hidden, "pr"],
    ])
      await assert.rejects(requireModuleOperation(db, session, id, k, "read"), {
        status: 403,
      });
    await db.query(
      "UPDATE app_modules SET is_active=false WHERE module_key='pr'",
    );
    try {
      assert.deepEqual(await keys(a), []);
      await assert.rejects(set(b, ["pr"]), { status: 400 });
    } finally {
      await db.query(
        "UPDATE app_modules SET is_active=true WHERE module_key='pr'",
      );
    }
    await set(a, []);
    await set(b, []);
    assert.deepEqual(await keys(a), []);
    assert.equal(
      (
        await db.query(
          "SELECT FROM isolation_header WHERE factory_id=$1 AND document_no='KEEP'",
          [a],
        )
      ).rowCount,
      1,
    );
  });
}
