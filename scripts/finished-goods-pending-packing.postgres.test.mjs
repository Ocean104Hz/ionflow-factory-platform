import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { createJiti } from "jiti";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

// The real order and pending-packing services on a private PostgreSQL fixture. Sign-in and number reservation are doubles.
// The BIO stock tables do not exist here, so any attempt to post a pending-packing row to BIO stock fails the test.
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1");
const jiti = createJiti(import.meta.url, { alias: { "@": root }, moduleCache: false, fsCache: false, virtualModules: {
  "server-only": {},
  "./auth/access-repository.ts": { getFactoryDatabasePool() { throw new Error("Unexpected live database access"); } },
  "./auth/auth-service.ts": { requireFactoryModule(user, key) { if (!user.modules.includes(key)) throw new Error("ACCESS_DENIED"); } },
  "./document-number/service.ts": { consumeNumber: async () => {} },
} });
const orders = await jiti.import("../src/server/finished-goods-orders.ts");
const { readPendingPackingMaterials } = await jiti.import("../src/server/finished-goods-orders-pending-packing.ts");
const sql = (name) => readFileSync(new URL(`../migrations/${name}.up.sql`, import.meta.url), "utf8");
const items = "foliar_fertilizer.production_pending_packing_items", moves = "foliar_fertilizer.production_pending_packing_movements";

test("a finished goods order cuts, adjusts and returns pending packing on a private PostgreSQL fixture only", async (t) => {
  const scratch = await scratchDatabase(t);
  const root = await scratch();
  const ownerPass = randomUUID(), appPass = randomUUID();
  const owners = scratch.pool("foliar_fertilizer_owner", ownerPass), apps = scratch.pool("foliar_fertilizer_app", appPass);
  t.after(async () => { await Promise.all([root.end(), owners.end(), apps.end()]); });
  await root.query(`CREATE ROLE foliar_fertilizer_owner LOGIN PASSWORD '${ownerPass}'; CREATE ROLE foliar_fertilizer_app LOGIN PASSWORD '${appPass}';
    CREATE SCHEMA foliar_fertilizer AUTHORIZATION foliar_fertilizer_owner`);
  for (const pool of [owners, apps]) pool.on("connect", (client) => { void client.query("SET default_transaction_read_only=off"); });
  const owner = (text, values) => owners.query(text, values);
  await owner(`GRANT USAGE ON SCHEMA foliar_fertilizer TO foliar_fertilizer_app;
    ALTER DEFAULT PRIVILEGES IN SCHEMA foliar_fertilizer GRANT SELECT,INSERT,UPDATE,DELETE ON TABLES TO foliar_fertilizer_app;
    CREATE TABLE foliar_fertilizer.app_users(id bigint PRIMARY KEY); INSERT INTO foliar_fertilizer.app_users VALUES (1);
    CREATE TABLE foliar_fertilizer.app_modules(module_key text,is_active boolean);
    CREATE TABLE foliar_fertilizer.settings_masters(id text,kind text,code text,payload jsonb,version int);
    INSERT INTO foliar_fertilizer.settings_masters(id,kind,payload) VALUES ('site','sites','{"active":true,"name":"Plant"}'),
      ('kg','units','{"active":true,"name":"กก"}'),('l','units','{"active":true,"name":"ลิตร"}');
    CREATE TABLE foliar_fertilizer.finished_goods_orders(id uuid PRIMARY KEY,document_no text,document_date date,payload jsonb,actor_id bigint);
    CREATE TABLE foliar_fertilizer.production_order_doc_no_reservations(id uuid PRIMARY KEY,doc_no text,seq int,yy text,mm text,
      reserved_by bigint,status text,expires_at timestamptz,used_at timestamptz,updated_at timestamptz,production_order_id uuid);
    CREATE TABLE foliar_fertilizer.document_number_reservations(document_type text,document_no text,period_key text,sequence int)`);
  await owner(sql("0003_factory_production_v1"));
  await owner(sql("0041_production_pending_packing"));
  // The narrower column grants of 0042.
  await owner(`REVOKE UPDATE,DELETE ON ${items},${moves},foliar_fertilizer.production_pending_packing_history FROM foliar_fertilizer_app;
    GRANT UPDATE(updated_at) ON ${items} TO foliar_fertilizer_app;
    GRANT UPDATE(item_id,movement_date,quantity,source_document_no,status,remark,updated_at) ON ${moves} TO foliar_fertilizer_app`);
  const { rows: [a, b] } = await owner(`INSERT INTO ${items}(code_new,code_old,name,unit,is_active) VALUES
    ('A',NULL,'a','กก.',true),(NULL,'OLD','b','ลิตร',true),('OFF',NULL,'c','กก.',false) RETURNING id`);
  const receive = (id, quantity, date, status = "CONFIRMED") => owner(`INSERT INTO ${moves}(item_id,movement_date,movement_type,quantity,source_type,source_document_id,source_line_id,status)
    VALUES ($1,$3,'RECEIVED',$2,'TEST',$4,'1',$5)`, [id, quantity, date, randomUUID(), status]);
  await receive(a.id, "10.500", "2026-02-01"); await receive(b.id, 4, "2026-02-01");
  await receive(a.id, 100, "2026-02-02", "CANCELLED"); await receive(a.id, 100, "2027-01-01");

  const user = { id: "1", modules: ["finished_goods_orders"], roles: [] };
  const connect = () => apps.connect();
  const balances = async () => Object.fromEntries((await readPendingPackingMaterials({ query: async (text, values) => (await apps.query(text, values)).rows }, "2026-12-29")).map((row) => [row.code, row.remaining]));
  const row = (id, code, quantity, unit, pendingItemId) => ({ id, code, name: code, quantity, unit, note: "", ...(pendingItemId ? { pendingItemId } : {}) });
  const draft = (rows, patch = {}) => ({ location: "site", date: "2026-12-29", documentNumber: "FG-2612001", stock: false, order: true, other: false, otherReason: "",
    items: rows, responsible: { name: "", date: "" }, approver: { name: "", date: "" }, ...patch });
  const create = (rows, patch) => orders.createFinishedGoodsOrder(user, { action: "save", document: draft(rows, patch) }, connect);
  const update = (id, rows) => orders.updateFinishedGoodsOrder(user, { id, document: draft(rows) }, connect);
  const count = async (table) => Number((await owner(`SELECT count(*) FROM foliar_fertilizer.${table}`)).rows[0].count);
  assert.deepEqual(await balances(), { A: "10.5", OLD: "4" });

  let saved;
  await t.test("saving cuts each pending row once as USED_FOR_PACKAGING and leaves BIO stock alone", async () => {
    saved = await create([row(1, "A", "3.5", "kg", a.id), row(2, "OLD", "4", "l", b.id)]);
    assert.deepEqual(await balances(), { A: "7", OLD: "0" });
    assert.deepEqual(saved.stockPostings, []);
    assert.equal(saved.items[0].pendingItemId, a.id);
    const { rows } = await owner(`SELECT DISTINCT movement_type,source_type,source_document_id,source_document_no FROM ${moves} WHERE source_type<>'TEST'`);
    assert.deepEqual(rows, [{ movement_type: "USED_FOR_PACKAGING", source_type: "FINISHED_GOODS_ORDER", source_document_id: saved.id, source_document_no: "FG-2612001" }]);
  });
  await t.test("shortage, wrong unit, wrong code and unknown item save nothing", async () => {
    const before = [await count("finished_goods_orders"), await count("production_pending_packing_movements"), await count("production_pending_packing_history")];
    for (const [bad, message] of [[row(1, "A", "7.001", "kg", a.id), /ติดลบ/], [row(1, "A", "1", "l", a.id), /หน่วย/],
      [row(1, "X", "1", "kg", a.id), /ไม่พบรหัส/], [row(1, "A", "1", "kg", randomUUID()), /ไม่พบรหัส/]])
      await assert.rejects(create([bad]), (error) => error.status === 409 && message.test(error.message));
    await assert.rejects(create([row(1, "A", "1", "kg", "nope")]), { status: 400 });
    assert.deepEqual([await count("finished_goods_orders"), await count("production_pending_packing_movements"), await count("production_pending_packing_history")], before);
    assert.deepEqual(await balances(), { A: "7", OLD: "0" });
  });
  await t.test("an unchanged edit writes no movement; a changed edit gives back and cuts again, even for a removed row put back", async () => {
    const before = await count("production_pending_packing_history");
    await update(saved.id, saved.items);
    assert.equal(await count("production_pending_packing_history"), before);
    await update(saved.id, [row(1, "A", "10.5", "kg", a.id)]);
    assert.deepEqual(await balances(), { A: "0", OLD: "4" });
    await update(saved.id, [row(1, "A", "1", "kg", a.id), row(2, "OLD", "1", "l", b.id)]);
    assert.deepEqual(await balances(), { A: "9.5", OLD: "3" });
    await assert.rejects(update(saved.id, [row(1, "A", "11", "kg", a.id)]), { status: 409 });
    assert.deepEqual(await balances(), { A: "9.5", OLD: "3" });
  });
  await t.test("deleting gives everything back and keeps the cancelled movements", async () => {
    await orders.deleteFinishedGoodsOrder(user, { id: saved.id }, connect);
    assert.deepEqual(await balances(), { A: "10.5", OLD: "4" });
    assert.equal(await count("finished_goods_orders"), 0);
    const { rows } = await owner(`SELECT DISTINCT status FROM ${moves} WHERE source_type='FINISHED_GOODS_ORDER'`);
    assert.deepEqual(rows, [{ status: "CANCELLED" }]);
  });
  await t.test("two orders saved together cannot both take the last stock", async () => {
    const results = await Promise.allSettled([1, 2].map(() => create([row(1, "OLD", "4", "l", b.id)])));
    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    assert.equal((await balances()).OLD, "0");
  });
});
