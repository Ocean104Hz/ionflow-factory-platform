import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createJiti } from "jiti";

// The real route runs with doubles for sign-in and the database; no live DB or auth is used.
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1");
class FactoryAuthError extends Error { constructor(code, status) { super(code); this.status = status; } }
let user, calls, missing = false;
const pending = [{ id: "p1", code: "FG-1", name: "สินค้ารอบรรจุ 1", unit: "ลิตร", remaining: "12.5" }];
const cell = (text) => ({ text });
const bioRow = { kind: "stock", origin: "import", item: { code: cell("B-1"), name: cell("Bio 1"), unit: cell("ซอง") }, summary: { remaining_quantity: cell("7") } };
const db = { async query(sql, values = []) {
  calls.push({ sql, values });
  if (sql.includes("to_regclass")) return [{ missing }];
  if (sql.includes("production_pending_packing_items")) return pending;
  if (sql.includes("stock_products_bio")) return [{ id: "9", period: "2026-11", source_data: bioRow }];
  return [];
} };
const jiti = createJiti(import.meta.url, {
  alias: { "@": root }, moduleCache: false, fsCache: false,
  virtualModules: {
    "server-only": {},
    "@/src/server/auth/auth-http.ts": { authErrorResponse: (error) => Response.json({ ok: false }, { status: error.status }) },
    "@/src/server/auth/auth-service.ts": { FactoryAuthError, requireFactoryModule(who, key) { if (!who.modules.includes(key)) throw new FactoryAuthError("ACCESS_DENIED", 403); } },
    "@/src/server/auth/server-auth.ts": { readCurrentFactoryUser: async () => user },
    "@/src/features/stock_products_bio/stock_products_bio_client.ts": { isBioRow: () => true },
    "@/src/features/stock_products_bio/stock_products_bio_totals.ts": { recalcStockRow: (row) => row },
    "../../stock/_lib/stock-write-database.ts": { withStockWriteTransaction: (work) => work(db) },
  },
});
const { GET } = await jiti.import("../app/api/finished-goods-orders/materials/route.ts");
const get = () => { calls = []; return GET({ nextUrl: new URL("http://localhost/api/finished-goods-orders/materials") }); };

test("materials list pending-packing products together with the existing stock, read-only", async () => {
  user = { modules: ["finished_goods_orders"] };
  const response = await get();
  assert.equal(response.status, 200);
  assert.deepEqual((await response.json()).data, [
    { id: "pending-p1", pendingItemId: "p1", source: "pending", period: "", code: "FG-1", name: "สินค้ารอบรรจุ 1", unit: "ลิตร", remaining: "12.5" },
    { id: "bio-9", source: "bio", period: "2026-11", code: "B-1", name: "Bio 1", unit: "ซอง", remaining: "7" },
  ]);
  assert.match(calls[0].sql, /READ ONLY/);
  const query = calls.find(({ sql }) => sql.includes("FROM foliar_fertilizer.production_pending_packing_items"));
  assert.match(query.sql, /status = 'CONFIRMED'/);
  assert.match(query.sql, /WHERE i\.is_active/);
  assert.match(query.values[0], /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(calls.every(({ sql }) => !/\b(INSERT|UPDATE|DELETE)\b/.test(sql)));
});
test("BIO products are still listed where the pending-packing table does not exist", async () => {
  user = { modules: ["finished_goods_orders"] };
  missing = true;
  const response = await get();
  missing = false;
  assert.deepEqual((await response.json()).data.map(({ id }) => id), ["bio-9"]);
  assert.ok(calls.every(({ sql }) => !sql.includes("FROM foliar_fertilizer.production_pending_packing")));
});
test("materials are refused without the finished goods module, before any database read", async () => {
  user = { modules: ["production_pending_packing"] };
  assert.equal((await get()).status, 403);
  user = null;
  assert.equal((await get()).status, 401);
  assert.equal(calls.length, 0);
});
test("the picker names both sources and no longer says BIO", () => {
  const modal = readFileSync(new URL("../src/features/finished-goods-orders/finished-goods-material-picker-modal.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(modal, /สินค้า BIO/);
  assert.match(modal, /pending: "สินค้ารอบรรจุ", bio: "สต็อกสินค้า"/);
});
