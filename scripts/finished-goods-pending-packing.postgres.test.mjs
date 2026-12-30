import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { createJiti } from "jiti";
import { scratchDatabase } from "./fixtures/factory-postgres.mjs";

// The real order and pending-packing services on a private PostgreSQL fixture. Sign-in and number reservation are doubles.
const root = fileURLToPath(new URL("..", import.meta.url));
const jiti = createJiti(import.meta.url, { alias: { "@": root }, moduleCache: false, fsCache: false, virtualModules: {
  "server-only": {},
  "./auth/access-repository.ts": { getFactoryDatabasePool() { throw new Error("Unexpected live database access"); } },
  "./auth/auth-service.ts": { requireFactoryModule(user, key) { if (!user.modules.includes(key)) throw new Error("ACCESS_DENIED"); } },
  "./document-number/service.ts": { consumeNumber: async () => {} },
} });
const orders = await jiti.import("../src/server/finished-goods-orders.ts");
const { readPendingPackingMaterials } = await jiti.import("../src/server/finished-goods-orders-pending-packing.ts");
const { finishedGoodsStockWarnings } = await jiti.import("../src/features/finished-goods-orders/finished-goods-order-domain.ts");
const { newDraftRow, validDraftRow } = await jiti.import("../src/features/stock_products_bio/stock_products_bio_draft.ts");
const { STOCK_SHEET } = await jiti.import("../src/features/stock_products_bio/stock_products_bio_domain.ts");
const sql = (name) => readFileSync(new URL(`../migrations/${name}.up.sql`, import.meta.url), "utf8");
const items = "foliar_fertilizer.production_pending_packing_items", moves = "foliar_fertilizer.production_pending_packing_movements";

test("a finished goods order moves pending packing and product stock on a private PostgreSQL fixture only", async (t) => {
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
      ('kg','units','{"active":true,"name":"กก","aliases":["กิโลกรัม"]}'),('l','units','{"active":true,"name":"ลิตร"}');
    CREATE TABLE foliar_fertilizer.finished_goods_orders(id uuid PRIMARY KEY,document_no text,document_date date,payload jsonb,actor_id bigint);
    CREATE TABLE foliar_fertilizer.production_order_doc_no_reservations(id uuid PRIMARY KEY,doc_no text,seq int,yy text,mm text,
      reserved_by bigint,status text,expires_at timestamptz,used_at timestamptz,updated_at timestamptz,production_order_id uuid);
    CREATE TABLE foliar_fertilizer.document_number_reservations(document_type text,document_no text,period_key text,sequence int)`);
  await owner(sql("0003_factory_production_v1"));
  await owner(sql("0041_production_pending_packing"));
  const stockSql = sql("0002_foliar_fertilizer_stock");
  for (const name of ["m_stock_customers", "m_stock_items", "m_stock_locations", "m_stock_documents", "r_stock_document_lines"])
    await owner(stockSql.match(new RegExp(`CREATE TABLE foliar_fertilizer\\.${name} \\([\\s\\S]*?\\n\\);`))[0]);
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

  const oneLine = async (type, values) => {
    const { rows: [doc] } = await owner("INSERT INTO foliar_fertilizer.m_stock_documents(document_type,document_date,status,source_group_code) VALUES ('SNAPSHOT',$1,'CONFIRMED',$2) RETURNING id::text AS id", [values.date, values.group ?? null]);
    const { rows: [line] } = await owner(`INSERT INTO foliar_fertilizer.r_stock_document_lines(document_id,line_no,item_id,owner_kind,source_sheet_name,source_data) VALUES ($1,1,$2,'${type}',$3,$4) RETURNING id::text AS id`, [doc.id, values.item ?? null, values.sheet ?? null, JSON.stringify(values.data)]);
    return { doc: doc.id, line: line.id };
  };
  const summaryKeys = ["balance_quantity", "received_in", "received_return", "issued_customer", "issued_promotion", "issued_office_sample", "issued_other", "damaged", "remaining_quantity", "physical_count", "count_difference"];
  const product = async (code, name, unit, date, cells) => {
    const { rows: [item] } = await owner("INSERT INTO foliar_fertilizer.m_stock_items(item_code,name,stock_unit,item_type) VALUES ($1,$2,$3,'FG') RETURNING id", [code, name, unit]);
    return oneLine("COMPANY", { date, item: item.id, data: { ...Object.fromEntries(summaryKeys.map((key) => [key, ""])), daily: [], unit_ref: { kept: true }, ...cells } });
  };
  const bioRows = {};
  const bio = async (code, name, unit, period, cells) => {
    const row = newDraftRow(STOCK_SHEET, bioRows[period] ??= []);
    Object.assign(row.item, { code: { text: code }, name: { text: name }, unit: { text: unit } });
    for (const [key, text] of Object.entries(cells)) row.summary[key] = { text };
    bioRows[period].push(row);
    return oneLine("UNKNOWN", { date: `${period}-01`, group: `stock_products_bio:stock:${period}`, sheet: STOCK_SHEET, data: row });
  };
  const data = async ({ line }) => (await owner("SELECT source_data FROM foliar_fertilizer.r_stock_document_lines WHERE id=$1", [line])).rows[0].source_data;
  // [received, issued, remaining] of a line on either page.
  const amounts = async (entry) => { const value = await data(entry); const summary = value.summary ?? value; return ["received_in", "issued_customer", "remaining_quantity"].map((key) => summary[key]?.text ?? summary[key]); };
  const byRemark = async (code, kind) => (await owner(`SELECT l.id::text AS line, l.source_data FROM foliar_fertilizer.r_stock_document_lines l LEFT JOIN foliar_fertilizer.m_stock_items i ON i.id=l.item_id
    WHERE l.owner_kind=$2 AND COALESCE(i.item_code,l.source_data->'item'->'code'->>'text')=$1`, [code, kind])).rows;

  // A is on both pages with an older copy that must not move; OLD is listed under its old code in the order's own month.
  const olderA = await product("A", "a", "กก.", "2026-09-01", { remaining_quantity: "1" });
  const productA = await product(" a ", "a", "กิโลกรัม", "2026-10-01", { balance_quantity: "1,000", received_in: "5", remaining_quantity: "1,000.5" });
  const productOld = await product("OLD", "b", "ลิตร", "2026-12-01", { balance_quantity: "10", issued_customer: "4" });
  const bioA = await bio("A", "a", "กก", "2026-10", { balance_quantity: "20", remaining_quantity: "20" });
  const bioOld = await bio("OLD", "b", "ลิตร", "2026-12", { balance_quantity: "9", remaining_quantity: "9" });

  const user = { id: "1", modules: ["finished_goods_orders"], roles: [] };
  const connect = () => apps.connect();
  const balances = async () => Object.fromEntries((await readPendingPackingMaterials({ query: async (text, values) => (await apps.query(text, values)).rows }, "2026-12-29")).map((row) => [row.code, row.remaining]));
  const row = (id, code, quantity, unit, pendingItemId) => ({ id, code, name: { A: "a", OLD: "b" }[code] ?? code, quantity, unit, note: "", ...(pendingItemId ? { pendingItemId } : {}) });
  const STOCK = { stock: true, order: false }, ORDER = {}, OTHER = { stock: false, order: false, other: true, otherReason: "x" };
  const draft = (rows, patch = {}) => ({ location: "site", date: "2026-12-29", documentNumber: "FG-2612001", stock: false, order: true, other: false, otherReason: "",
    items: rows, responsible: { name: "", date: "" }, approver: { name: "", date: "" }, ...patch });
  const create = (rows, patch) => orders.createFinishedGoodsOrder(user, { action: "save", document: draft(rows, patch) }, connect);
  const update = (id, rows, patch) => orders.updateFinishedGoodsOrder(user, { id, document: draft(rows, patch) }, connect);
  const remove = ({ id }) => orders.deleteFinishedGoodsOrder(user, { id }, connect);
  const everything = async () => (await owner(`SELECT (SELECT json_agg(x ORDER BY x.id) FROM (SELECT id,source_data::jsonb-'daily' AS data FROM foliar_fertilizer.r_stock_document_lines) x) AS lines,
    (SELECT count(*) FROM foliar_fertilizer.finished_goods_orders) AS orders, (SELECT count(*) FROM ${moves}) AS moves, (SELECT count(*) FROM foliar_fertilizer.production_pending_packing_history) AS history`)).rows[0];

  await t.test("เพื่อสต็อก receives each row only on the page of its source: pending packing on /stock_products, BIO on BIO", async () => {
    const saved = await create([row(1, "A", "3.5", "kg", a.id), row(2, "OLD", "2", "l", b.id), row(3, "A", "1.5", "kg"), row(4, "OLD", "3", "l")], STOCK);
    assert.deepEqual(await balances(), { A: "14", OLD: "6" });
    assert.deepEqual([await amounts(productA), await amounts(productOld)], [["8.5", "", "1004"], ["2", "4", "8"]]);
    assert.deepEqual([await amounts(bioA), await amounts(bioOld)], [["1.5", "", "21.5"], ["3", "", "12"]]);
    // A daily cell is written only when the sheet is for the order's month.
    assert.deepEqual([(await data(productA)).daily, (await data(productOld)).daily.map((day) => [day.date, day.values.received_in]), (await data(productA)).unit_ref], [[], [["2026-12-29", "2"]], { kept: true }]);
    assert.deepEqual([(await data(bioA)).daily.some((day) => day.values.received_in.text), (await data(bioOld)).daily[28].values.received_in.text], [false, "3"]);
    assert.equal((await amounts(olderA))[2], "1");
    assert.deepEqual(finishedGoodsStockWarnings(saved), []);
    await remove(saved);
    assert.deepEqual([await balances(), await amounts(productA), (await amounts(productOld)).slice(1), await amounts(bioA)], [{ A: "10.5", OLD: "4" }, ["5", "", "1000.5"], ["4", "6"], ["0", "", "20"]]);
    assert.deepEqual((await data(productOld)).daily, []);
  });
  await t.test("มีออเดอร์ issues to the customer; an unchanged edit moves nothing and a changed one moves the difference", async () => {
    const saved = await create([row(1, "A", "4", "kg", a.id), row(2, "OLD", "4", "l", b.id), row(3, "A", "6", "kg")]);
    assert.deepEqual([await amounts(productA), await amounts(bioA), await balances()], [["5", "4", "996.5"], ["0", "6", "14"], { A: "6.5", OLD: "0" }]);
    const { rows } = await owner(`SELECT DISTINCT movement_type,source_type,source_document_id FROM ${moves} WHERE source_type<>'TEST' AND status='CONFIRMED'`);
    assert.deepEqual(rows, [{ movement_type: "USED_FOR_PACKAGING", source_type: "FINISHED_GOODS_ORDER", source_document_id: saved.id }]);
    const before = await everything();
    await update(saved.id, saved.items.map((item) => ({ ...item, note: "n" })));
    assert.deepEqual(await everything(), before);
    await update(saved.id, [row(1, "A", "10.5", "kg", a.id), row(3, "A", "20", "kg")]);
    assert.deepEqual([await amounts(productA), await amounts(bioA), await amounts(productOld), await amounts(bioOld), await balances()],
      [["5", "10.5", "990"], ["0", "20", "0"], ["0", "4", "6"], ["0", "", "9"], { A: "0", OLD: "4" }]);
    // Changing the reason turns the issue into a receipt; อื่น ๆ leaves the page as before and still cuts pending packing.
    await update(saved.id, [row(1, "A", "1", "kg", a.id)], STOCK);
    assert.deepEqual([await amounts(productA), await amounts(bioA)], [["6", "0", "1001.5"], ["0", "0", "20"]]);
    assert.equal((await balances()).A, "11.5");
    await update(saved.id, [row(1, "A", "1", "kg", a.id)], OTHER);
    assert.deepEqual([await amounts(productA), await amounts(bioA), (await balances()).A], [["5", "0", "1000.5"], ["0", "0", "20"], "9.5"]);
    await remove(saved);
    const left = (await owner(`SELECT DISTINCT status FROM ${moves} WHERE source_type='FINISHED_GOODS_ORDER'`)).rows;
    assert.deepEqual(left, [{ status: "CANCELLED" }]);
  });
  await t.test("shortage, wrong unit, repeated or unknown codes save nothing on any page", async () => {
    await product("TWICE", "x", "กก", "2026-10-01", {}); await product("TWICE", "y", "กก", "2026-10-01", {}); await product("BOTTLE", "BOTTLE", "ขวด", "2026-10-01", { balance_quantity: "9" });
    const { rows: [twice, bottle] } = await owner(`INSERT INTO ${items}(code_new,name,unit) VALUES ('TWICE','TWICE','กก.'),('BOTTLE','BOTTLE','ลิตร') RETURNING id`);
    await receive(twice.id, 5, "2026-02-01"); await receive(bottle.id, 5, "2026-02-01");
    const before = await everything();
    for (const [bad, message] of [[row(3, "A", "21", "kg"), /BIO รหัส A คงเหลือไม่พอ/], [row(3, "A", "1", "l"), /หน่วย/], [row(3, "A", "1", "l", a.id), /หน่วย/],
      [row(3, "TWICE", "1", "kg", twice.id), /หลายรายการ/], [row(3, "BOTTLE", "1", "l", bottle.id), /ขวด/], [row(3, "A", "1", "kg", randomUUID()), /ไม่พบรหัส/]])
      for (const patch of message.source.includes("คงเหลือไม่พอ") ? [ORDER] : [ORDER, STOCK])
        await assert.rejects(create([row(1, "OLD", "1", "l", b.id), bad], patch), (error) => error.status === 409 && message.test(error.message), String(message));
    await assert.rejects(create([row(1, "A", "11", "kg", a.id)]), (error) => error.status === 409 && /ติดลบ/.test(error.message));
    await assert.rejects(create([row(1, "A", "1", "kg", "nope")]), { status: 400 });
    assert.deepEqual(await everything(), before);
  });
  await t.test("a pending product missing from /stock_products is added there, may go negative, and is reported", async () => {
    const { rows: [fresh] } = await owner(`INSERT INTO ${items}(code_new,name,unit) VALUES ('NEW','NEW','กก.') RETURNING id`);
    await receive(fresh.id, 20, "2026-02-01");
    const saved = await create([row(1, "NEW", "5", "kg", fresh.id), row(2, "NEW", "1", "kg", fresh.id), row(3, "A", "1", "kg")]);
    const added = await byRemark("NEW", "COMPANY");
    assert.deepEqual([added.length, (await byRemark("NEW", "UNKNOWN")).length, (await amounts(added[0]))[2], (await balances()).NEW], [1, 0, "-6", "14"]);
    assert.deepEqual(finishedGoodsStockWarnings(saved), ["สต็อกสินค้า: NEW ไม่มีในหน้านี้ ระบบเพิ่มให้แล้ว (คงเหลือ -6)"]);
    // The next order may still go further below zero while no balance was entered, and says so.
    const second = await create([row(1, "NEW", "1", "kg", fresh.id)]);
    assert.deepEqual(finishedGoodsStockWarnings(second), ["สต็อกสินค้า: NEW ยอดติดลบ (คงเหลือ -7)"]);
    await remove(second); await remove(saved);
    assert.deepEqual([(await amounts(added[0]))[2], (await balances()).NEW], ["0", "20"]);
    // A BIO row whose code has since left the BIO page is added back there in the shape that page can edit.
    await create([row(1, "GONE", "2", "kg")], STOCK);
    const [gone] = await byRemark("GONE", "UNKNOWN");
    assert.ok(validDraftRow(gone.source_data));
    assert.deepEqual([(await amounts(gone))[2], (await byRemark("GONE", "COMPANY")).length], ["2", 0]);
  });
  await t.test("receipts already issued cannot be taken back; a replaced sheet blocks edits but not deletion", async () => {
    const order = await create([row(1, "A", "2", "kg", a.id)], STOCK);
    await owner("UPDATE foliar_fertilizer.r_stock_document_lines SET source_data=(source_data::jsonb || '{\"remaining_quantity\":\"1\"}')::json WHERE id=$1", [productA.line]);
    await assert.rejects(remove(order), { status: 409 });
    await update(order.id, [row(1, "A", "3", "kg", a.id)], STOCK);
    assert.equal((await amounts(productA))[2], "2");
    await owner("UPDATE foliar_fertilizer.m_stock_documents SET status='CANCELLED' WHERE id=$1", [productA.doc]);
    await assert.rejects(update(order.id, [row(1, "A", "4", "kg", a.id)], STOCK), { status: 409 });
    await remove(order);
    assert.deepEqual([(await balances()).A, (await amounts(bioA))[2], (await amounts(olderA))[2]], ["10.5", "20", "1"]);
  });
  await t.test("a pending receipt that was partly used can be raised or lowered to what was used, but not below, nor deleted", async () => {
    const { rows: [part] } = await owner(`INSERT INTO ${items}(code_new,name,unit) VALUES ('PART','PART','กก.') RETURNING id`);
    const receipt = await create([row(1, "PART", "5", "kg", part.id)], STOCK);
    assert.deepEqual((await owner(`SELECT movement_type FROM ${moves} WHERE item_id=$1`, [part.id])).rows, [{ movement_type: "RECEIVED" }]);
    await create([row(1, "PART", "4", "kg", part.id)], OTHER);
    await update(receipt.id, [row(1, "PART", "6", "kg", part.id)], STOCK);
    assert.equal((await balances()).PART, "2");
    await update(receipt.id, [row(1, "PART", "4", "kg", part.id)], STOCK);
    assert.equal((await balances()).PART, "0");
    await assert.rejects(update(receipt.id, [row(1, "PART", "3", "kg", part.id)], STOCK), { status: 409 });
    await assert.rejects(remove(receipt), { status: 409 });
    assert.deepEqual([(await balances()).PART, (await amounts((await byRemark("PART", "COMPANY"))[0]))[2]], ["0", "4"]);
  });
  await t.test("two orders saved together cannot both take the last stock", async () => {
    const results = await Promise.allSettled([1, 2].map(() => create([row(1, "OLD", "4", "l", b.id)])));
    assert.deepEqual(results.map(({ status }) => status).sort(), ["fulfilled", "rejected"]);
    assert.deepEqual([(await balances()).OLD, (await amounts(productOld))[2], (await amounts(bioOld))[2]], ["0", "2", "9"]);
  });
  await t.test("without the pending-packing tables, BIO orders save, edit and delete; pending rows are still refused whole", async () => {
    const tables = ["items", "movements", "history"].map((name) => `production_pending_packing_${name}`);
    const only = await bio("ONLY", "ONLY", "กก", "2026-11", { balance_quantity: "20", remaining_quantity: "20" });
    for (const name of tables) await owner(`ALTER TABLE foliar_fertilizer.${name} RENAME TO ${name}_away`);
    try {
      assert.deepEqual(await balances(), {});
      const saved = await create([row(1, "ONLY", "2", "kg")]);
      assert.deepEqual(await amounts(only), ["", "2", "18"]);
      await update(saved.id, [row(1, "ONLY", "3", "kg")]);
      assert.deepEqual(await amounts(only), ["", "3", "17"]);
      await remove(saved);
      assert.equal((await amounts(only))[2], "20");
      const count = async () => (await owner("SELECT count(*) FROM foliar_fertilizer.finished_goods_orders")).rows[0].count;
      const before = await count();
      await assert.rejects(create([row(1, "A", "1", "kg", a.id)]));
      assert.equal(await count(), before);
    } finally {
      for (const name of tables) await owner(`ALTER TABLE foliar_fertilizer.${name}_away RENAME TO ${name}`);
    }
  });
});
