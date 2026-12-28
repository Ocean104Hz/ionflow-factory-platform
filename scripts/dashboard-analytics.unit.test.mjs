import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const compile = (path) => ts.transpileModule(read(path), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
}).outputText.replace(/import\s+["']server-only["'];?/, "");

const domainUrl = dataUrl(compile("src/features/dashboard/dashboard-domain.ts"));
const { ageQueue, awaitingReceipt, buildTrend, periodRange, toNumber, topSales, validRange } = await import(domainUrl);
const packingUrl = dataUrl(compile("src/features/packing-summary/packing-summary-domain.ts"));
const stockUrl = dataUrl(compile("src/features/dashboard/dashboard-stock.ts").replaceAll('"./dashboard-domain.ts"', JSON.stringify(domainUrl)));
const { newestPerItem, packagingRefill, previousRange, productSize, rawRefill, salesOrders, stockPosition } = await import(stockUrl);
const stockReadUrl = dataUrl(compile("src/server/dashboard-stock.ts")
  .replaceAll('"../features/stock_products/stock_products_domain.ts"', JSON.stringify(dataUrl(compile("src/features/stock_products/stock_products_domain.ts")))));
const { readDashboard } = await import(dataUrl(compile("src/server/dashboard.ts")
  .replaceAll('"../lib/date/thai-date.ts"', JSON.stringify(dataUrl(compile("src/lib/date/thai-date.ts"))))
  .replaceAll('"../features/dashboard/dashboard-domain.ts"', JSON.stringify(domainUrl))
  .replaceAll('"../features/dashboard/dashboard-stock.ts"', JSON.stringify(stockUrl))
  .replaceAll('"../features/packing-summary/packing-summary-domain.ts"', JSON.stringify(packingUrl))
  .replaceAll('"./dashboard-stock.ts"', JSON.stringify(stockReadUrl))
  .replaceAll('"./auth/access-repository.ts"', JSON.stringify(dataUrl("export function getFactoryDatabasePool(){ throw new Error('unexpected database pool'); }")))
  .replaceAll('"./auth/auth-service.ts"', JSON.stringify(dataUrl(compile("src/server/auth/auth-service.ts"))))));

const anchor = "2026-10-14";
const now = new Date("2026-10-14T05:00:00Z");
const week = periodRange("week", anchor);
const user = (...modules) => ({ id: "1", modules: ["dashboard", ...modules], roles: [] });
/** Answers each query from the first rule whose text it contains, and records what was asked. */
const database = (rules) => {
  const queries = [];
  return {
    queries,
    schema: "factory_test",
    transactional: false,
    get client() { return this; },
    async query(sql, values) {
      queries.push({ sql, values });
      const rule = rules.find(([token]) => sql.includes(token));
      if (rule?.[1] instanceof Error) throw rule[1];
      return { rows: rule?.[1] ?? [] };
    },
  };
};

test("periods and ranges use exact calendar bounds", () => {
  assert.deepEqual(periodRange("today", anchor), { from: anchor, to: anchor });
  assert.deepEqual(week, { from: "2026-10-08", to: anchor });
  assert.deepEqual(periodRange("month", "2024-02-14"), { from: "2024-02-01", to: "2024-02-29" });
  assert.equal(validRange(periodRange("year", "2024-02-14")), true);
  for (const range of [
    { from: "2026-02-30", to: anchor }, { from: anchor, to: "2026-01-01" },
    { from: "", to: anchor }, { from: "2025-01-01", to: "2026-01-02" },
  ]) assert.equal(validRange(range), false);
});

test("trend zero-fills days, groups long ranges by month and ignores dates outside", () => {
  const days = buildTrend(week, [
    { date: anchor, key: "orders", value: 1 }, { date: anchor, key: "producedLitres", value: 0.1 },
    { date: anchor, key: "producedLitres", value: 0.2 }, { date: "2026-10-07", key: "orders", value: 9 },
  ]);
  assert.equal(days.length, 7);
  assert.deepEqual(days[6], { date: anchor, sales: 0, orders: 1, producedLitres: 0.3, rawUsedKg: 0, salesOrders: 0 });
  assert.ok(days.slice(0, 6).every((row) => row.orders === 0));
  const months = buildTrend(periodRange("year", anchor), [{ date: "2026-10-31", key: "producedLitres", value: 2 }]);
  assert.equal(months.length, 12);
  assert.equal(months[9].producedLitres, 2);
  const partial = buildTrend({ from: "2026-08-15", to: "2026-10-16" }, [
    { date: "2026-08-14", key: "orders", value: 1 }, { date: "2026-08-15", key: "orders", value: 1 },
  ]);
  assert.deepEqual(partial.map((row) => [row.date, row.orders]), [["2026-08", 1], ["2026-09", 0], ["2026-10", 0]]);
});

test("best sellers rank by amount and keep different units apart", () => {
  const line = (sku, quantity, unit, amount) => ({ sku, name: sku, quantity, unit, amount });
  const rows = topSales([line("A", 1, "ตัน", 50), line("B", 5, "ถุง", 40), line("B", 5, "ถุง", 40), line("A", 2, "ถุง", 10), line("C", 1, "ถุง", 0)]);
  assert.deepEqual(rows.map((row) => [row.sku, row.unit, row.quantity, row.amount]), [["B", "ถุง", 10, 80], ["A", "ตัน", 1, 50], ["A", "ถุง", 2, 10]]);
  assert.equal(topSales(Array.from({ length: 8 }, (_, index) => line(`P${index}`, 1, "ถุง", index + 1))).length, 5);
});

test("queues age by day and receipts close a PO only in the same unit", () => {
  assert.deepEqual(ageQueue("qc-raw", [anchor, "2026-10-13", "2026-10-12", "2026-10-11"], anchor),
    { key: "qc-raw", total: 4, warning: 2, overdue: 1 });
  const line = { code: "RM-1", name: "x", unit: "ตัน", ordered: "1,000", received: "0" };
  const receipt = (quantity, unit = "ตัน") => ({ code: "rm-1", name: "", unit, quantity });
  assert.equal(awaitingReceipt([line], []), true);
  assert.equal(awaitingReceipt([line], [receipt("400"), receipt("599")]), true);
  assert.equal(awaitingReceipt([line], [receipt("400"), receipt("600")]), false);
  assert.equal(awaitingReceipt([line], [receipt("1000", "กระสอบ")]), true);
  assert.equal(toNumber("bad"), 0);
});

test("a user sees only sections from their own modules", async () => {
  const db = database([]);
  const none = await readDashboard(user(), week, db, now);
  assert.equal(db.queries.length, 0);
  assert.deepEqual(none.totals, {
    sales: null, invoices: null, orders: null, salesOrders: null, undatedSalesOrders: null, salesCustomers: null,
    producedLitres: null, producedKg: null, producedUnknown: null, rawUsedKg: null, packedLitres: null, packedKg: null,
  });
  assert.deepEqual([none.topSales, none.orderedProducts, none.stock, none.refill, none.queues], [null, null, [], { raw: null, packaging: null }, []]);
  await readDashboard(user("pr"), week, db, now);
  assert.ok(db.queries.every(({ sql }) => sql.includes("kind='pr'")));
  await assert.rejects(readDashboard({ ...user("pr"), modules: ["pr"] }, week, db, now), { status: 403 });
  await assert.rejects(readDashboard(user(), { from: anchor, to: "2026-01-01" }, db, now), { status: 400 });
});

test("sales, orders, tonnage and queues come from the stored documents", async () => {
  const db = database([
    ["finished_goods_orders", [{ date: anchor }]],
    ["hub_orders", [
      { date: anchor, received: "2026-10-10T00:00:00Z", updated: "2026-10-14T00:00:00Z", material: "รอตรวจสอบวัตถุดิบ", approval: "รอการอนุมัติจากโรงงาน" },
      { date: "2026-09-01", received: "2026-09-01T00:00:00Z", updated: "2026-10-13T18:00:00Z", material: "วัตถุดิบพร้อม", approval: "รอการอนุมัติจากโรงงาน" },
      { date: "2026-09-01", received: "2026-09-01T00:00:00Z", updated: "2026-09-02T00:00:00Z", material: "วัตถุดิบพร้อม", approval: "โรงงานอนุมัติ" }]],
    ["kind='INVOICE'", [{ date: anchor, total: "1500.5000", items: [{ productCodeSnapshot: "P1", productNameSnapshot: "ปุ๋ย", quantity: "10.0000", quantityUom: "ถุง", netAmount: "1500.5000" }] }]],
    ["kind='order'", [{ date: "2026-10-10", amount: "75", produced: "75" }, { date: "2026-09-01", amount: "10", produced: "4" }]],
    ["packing_summaries", [{ items: [{ sizeKg: "25", quantity: "1,000" }, { sizeKg: "", quantity: "5", productName: "ปุ๋ย ขนาด 500 ซีซี", unit: "ขวด" }, { sizeKg: "20", sizeUnit: "ลิตร", quantity: "9", productName: "ปุ๋ย ขนาด 1 ลิตร", unit: "ถัง" }] }]],
    ["packaging_reports", [{ since: "2026-10-10" }]],
  ]);
  const data = await readDashboard(user("invoices", "production_orders", "finished_goods_orders", "product_production_orders_v1", "packing_summary"), week, db, now);
  const { sales, invoices, orders, producedLitres, packedLitres, packedKg } = data.totals;
  assert.deepEqual({ sales, invoices, orders, producedLitres, packedLitres, packedKg },
    { sales: 1500.5, invoices: 1, orders: 3, producedLitres: null, packedLitres: 182.5, packedKg: 25000 });
  assert.deepEqual(data.rows.at(-1), { date: anchor, sales: 1500.5, orders: 2, producedLitres: 0, rawUsedKg: 0, salesOrders: 0 });
  assert.deepEqual(data.topSales, [{ sku: "P1", name: "ปุ๋ย", unit: "ถุง", quantity: 10, amount: 1500.5 }]);
  assert.deepEqual(data.queues.map((row) => [row.key, row.total, row.overdue]), [["hub-order", 2, 1], ["production", 1, 1], ["packing", 1, 1]]);
  assert.ok(db.queries.every(({ sql }) => /^\s*SELECT/.test(sql)), "dashboard must stay read-only");
});

test("one failed section is reported without hiding the others or showing a partial order total", async (t) => {
  t.mock.method(console, "error", () => {});
  const db = database([
    ["finished_goods_orders", new Error("down")],
    ["packing_summaries", [{ items: [{ sizeKg: "50", sizeUnit: "กก.", quantity: "20" }] }]],
  ]);
  const data = await readDashboard(user("finished_goods_orders", "product_production_orders_v1", "packing_summary"), week, db, now);
  assert.deepEqual(data.failed, ["orders"]);
  assert.equal(data.totals.orders, null);
  assert.equal(data.totals.packedKg, 1000);
});

test("product names give the size, and unit names that hold several pieces multiply it", () => {
  assert.deepEqual(productSize("ปุ๋ย ขนาด 250 ซีซี"), { measure: "litre", amount: 0.25 });
  assert.deepEqual(productSize("ผง ขนาด 1 กิโลกรัม(แบบเม็ด)"), { measure: "kg", amount: 1 });
  assert.equal(productSize("สูตร 9 ขนาด 1 ลิตร * 2 ขวด", "ชุด").amount, 2);
  assert.equal(productSize("ขนาด 1 ลิตร * 2 ขวด", "ขวด").amount, 1);
  assert.equal(productSize("ขนาด 5 กรัม ( 6 เม็ด/กล่อง)", "กล่อง").amount, 0.03);
  assert.equal(productSize("ขนาด 500 กรัม (9ขวด/ลัง)", "กระปุก").amount, 0.5);
  assert.equal(productSize("ทดสอบระบบ"), null);
});

test("stock keeps units apart, values raw materials from weight and takes each BIO product's newest month", () => {
  const line = (code, quantity, extra = {}) => ({ code, name: code, unit: "ขวด", period: "2026-10-01", quantity, ...extra });
  const raw = stockPosition("raw", [line("1001", "505", { price: "2" }), line("1002", "0", { price: "9" }), line("1003", "-1", { price: "0" })]);
  assert.deepEqual([raw.value, raw.items, raw.inStock, raw.negative], [1010, 3, 1, 1]);
  const goods = stockPosition("products", [line("ก ขนาด 1 ลิตร", "10"), line("ข ขนาด 100 กรัม", "20", { unit: "ซอง" })]);
  assert.deepEqual([goods.litres, goods.kg, goods.quantities], [10, 2, [{ unit: "ซอง", quantity: 20 }, { unit: "ขวด", quantity: 10 }]]);
  const bio = newestPerItem([line("A", "5"), line("A", "3", { period: "2026-11-01" }), line("B", "7")]);
  assert.deepEqual(bio.map((row) => [row.code, row.quantity]), [["A", "3"], ["B", "7"]]);
  assert.equal(stockPosition("wip", []).asOf, null);
});

test("refill lists use finished months with use, and packaging only with a safety stock", () => {
  const stock = (code, quantity, safety) => ({ code, name: code, unit: "กก.", period: "2026-10-01", quantity, safety });
  const usage = (code, period, used) => ({ code, period, used });
  const list = rawRefill([stock("A", "100"), stock("B", "10"), stock("C", "0"), stock("D", "0")], [
    usage("A", "2026-09-01", "30"), usage("B", "2026-09-01", "30"), usage("B", "2026-08-01", "0"),
    usage("B", "2026-10-01", "9999"), usage("C", "2026-08-01", "31"),
  ], anchor);
  // A lasts 100 days; D was never used; the running month (October) is not a full month yet.
  assert.deepEqual(list.items.map((row) => [row.code, row.daysLeft, row.dailyUse]), [["C", 0, 1], ["B", 10, 1]]);
  const packaging = packagingRefill([stock("X", "5", "10"), stock("Y", "10", "10"), stock("Z", "0", ""), stock("W", "0", "5")]);
  assert.deepEqual(packaging.items.map((row) => row.code), ["W", "X"]);
});

test("sales orders count by number, rank inside one unit, and comparisons cover equal elapsed days", () => {
  const line = (document, product, quantity, unit = "ขวด", customer = "ก") => ({ document, date: anchor, customer, product, unit, quantity });
  const result = salesOrders([line(" SO-1", "A", "5"), line("SO-1", "B", "9"), line("SO-2", " A", "6"), line("SO-3", "S", "100", "ซอง", "ข")]);
  assert.equal(result.dates.length, 3);
  assert.deepEqual(result.products.map((row) => [row.name, row.quantity, row.orders]), [["S", 100, 1], ["A", 11, 2], ["B", 9, 1]]);
  assert.equal(result.customerCount, 2);
  assert.deepEqual(previousRange({ from: "2026-10-01", to: "2026-10-31" }, anchor), { from: "2026-09-17", to: "2026-09-30" });
  assert.equal(previousRange({ from: "2026-11-01", to: "2026-11-30" }, anchor), null);
});

test("stock movements feed the trend, comparison and newest day; a failed read hides only its figure", async (t) => {
  t.mock.method(console, "error", () => {});
  const db = database([
    ["AS latest", [{ latest: "2026-10-12", undated: 2 }]],
    ["issued_for_production}') AS quantity", [{ date: "2026-10-12", quantity: "8" }, { date: "2026-10-02", quantity: "4" }]],
    ["{values,received_in,text}", new Error("down")],
    ["received_in}') AS quantity", [{ date: anchor, name: "ขนาด 1 ลิตร", unit: "ขวด", quantity: "3" }]],
  ]);
  const data = await readDashboard(user("stock_rm_ff", "stock_products", "stock_products_bio"), week, db, now);
  assert.deepEqual([data.totals.rawUsedKg, data.previous.rawUsedKg, data.latest.rawUsedKg], [8, 4, "2026-10-12"]);
  assert.deepEqual([data.totals.producedLitres, data.failed], [null, ["production"]]);
  assert.equal(data.totals.undatedSalesOrders, 2);
  for (const { sql } of db.queries) {
    assert.match(sql, /"factory_test"\.m_stock_documents/);
    assert.doesNotMatch(sql, /foliar_fertilizer/);
  }
  assert.ok(db.queries.every(({ sql }) => /^\s*SELECT/.test(sql)));
});

test("dashboard UI keeps the shared primitives, accessible values and no mock data", () => {
  const files = ["dashboard", "factory-daily-overview-chart", "period-filter", "section-cards", "top-selling-products", "work-queue-cards"];
  const source = Object.fromEntries(files.map((name) => [name, read(`src/features/dashboard/${name}.tsx`)]));
  for (const [name, text] of Object.entries(source)) {
    assert.doesNotMatch(text, /mock-data|useDemo|demoDate|สาธิต|demo|:\s*any\b/, name);
    assert.doesNotMatch(text, /<(button|input|table|details)[\s>]/, name);
  }
  assert.equal(existsSync(new URL("src/lib/mock-data/dashboard.ts", root)), false);
  for (const option of ["วันนี้", "7 วัน", "เดือนนี้", "ปีนี้", "กำหนดเอง"]) assert.ok(source["period-filter"].includes(option));
  for (const token of ["accessibilityLayer", "ChartTooltipContent", "aria-pressed", "<Table", "<Collapsible"])
    assert.ok(source["factory-daily-overview-chart"].includes(token), token);
  assert.ok(source["factory-daily-overview-chart"].includes('producedLitres: "ลิตร"'));
  assert.ok(source.dashboard.includes("number(totals.producedLitres)} ลิตร"));
  // Sales, orders and best sellers are closed on purpose; production always shows its real figure.
  assert.equal(source.dashboard.match(/value: "Coming soon"/g).length, 2);
  assert.ok(source.dashboard.includes("SALES_COMING_SOON") && source.dashboard.includes("<TopSellingComingSoon"));
  assert.ok(source.dashboard.includes('periodRange("week", today)'));
  for (const token of ["/api/dashboard", "ลองใหม่", "<SectionCards", "<FactoryDailyOverviewChart", "<TopSellingProducts", "<WorkQueueCards", "<PeriodFilter", "<TopOrderedProducts"])
    assert.ok(source.dashboard.includes(token), token);
});

test("tenant SQL stays qualified and a failed transaction does not fall back to a pool", async () => {
  const db = database([["purchasing_documents", new Error("down")]]);
  db.transactional = true;
  await assert.rejects(readDashboard(user("pr", "invoices"), week, db, now), /down/);
  assert.equal(db.queries.length, 1);
  assert.match(db.queries[0].sql, /FROM "factory_test"\.purchasing_documents/);
  db.schema = 'wrong".app_users --';
  await assert.rejects(readDashboard(user("pr"), week, db, now), /INVALID_DASHBOARD_SCHEMA/);
  assert.equal(db.queries.length, 1);
});
