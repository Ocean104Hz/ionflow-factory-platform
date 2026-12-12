import assert from "node:assert/strict";
import { test } from "node:test";
import { readOrganicDocuments, writeOrganicDocument } from "../src/server/organic-documents.ts";
import { blankStockRmSummary, blankStockRmMovement } from "../src/features/stock_rm_ff/stock_rm_ff_domain.ts";
import { createBlankEffervescentMaterialLedgerSheet } from "../src/features/effervescent_material_ledger/effervescent_material_ledger_domain.ts";
import { blankOrganicExtractionMaterialLedgerSheet, extractionRow, ORGANIC_EXTRACTION_MATERIAL_CODES } from "../src/features/organic_extraction_material_ledger/organic_extraction_material_ledger_domain.ts";

const extraction = "organic_extraction_material_ledger";
const fizz = "effervescent_material_ledger";
const date = "2026-12-10";
const materials = [...ORGANIC_EXTRACTION_MATERIAL_CODES, "RM-1501", "RM-4003"]
  .map(code => ({ code, name: "ชื่อ " + code }));
function fixture(kind) {
  const user = { id: "1", modules: [kind], roles: [] };
  let state = { docs: {}, lines: [] };
  let before;
  const locks = [];
  const connect = async () => ({
    release() {},
    async query(sql, args) {
      if (sql === "BEGIN") before = structuredClone(state);
      else if (sql === "ROLLBACK") state = before;
      else if (sql === "COMMIT") before = undefined;
      else if (sql.includes("pg_advisory_xact_lock")) {
        if (args.length === 2) locks.push(args[1]);
      } else if (sql.includes("m_stock_raw_material_codes")) {
        return { rows: materials };
      } else if (sql.includes("SELECT payload")) {
        return { rows: Object.values(state.docs).filter(Boolean).map(payload => ({ payload })) };
      } else if (sql.includes("INSERT INTO foliar_fertilizer.organic_documents")) {
        if (!args[6] && args[0] in state.docs) return { rowCount: 0 };
        state.docs[args[0]] = JSON.parse(args[3]);
      } else if (sql.includes("SET deleted_at")) state.docs[args[0]] = null;
      else if (sql.includes("FOR UPDATE OF d,l,i")) {
        return { rows: structuredClone(state.lines.filter(line => line.month === args[0] && args[1].includes(line.code))) };
      } else if (sql.includes("SET source_data")) state.lines[args[0]].source_data = JSON.parse(args[1]);
      else assert.fail(sql);
      return { rowCount: 1 };
    },
  });
  const write = command => writeOrganicDocument(user, kind, command, connect);
  return {
    locks,
    add(code, month = "2026-12-01") {
      const id = state.lines.length;
      state.lines.push({ id, month, code, source_data: {
        summary: { ...blankStockRmSummary(), opening_weight: "100", issued_value: "29" },
        daily: [{ date: month.slice(0, 8) + "10", values: { ...blankStockRmMovement(), received_weight: "0.1", received_value: "7" } }],
      } });
      return () => state.lines[id].source_data;
    },
    save: (document, requestId) => write({ action: "save", document, requestId }),
    remove: ({ id, updated_at }) => write({ action: "delete", id, updated_at }),
    documents: () => Object.values(state.docs).filter(Boolean),
    read: async () => readOrganicDocuments(user, kind, await connect()),
  };
}

test("effervescent RM has 13 rows, deducts adjustment and reverses only its own quantities", async () => {
  const db = fixture(fizz);
  const stock = db.add("1501");
  const draft = createBlankEffervescentMaterialLedgerSheet("test");
  draft.record_date = date;
  assert.deepEqual(draft.rows.map(row => row.no), Array.from({ length: 13 }, (_, i) => i + 1));
  assert.ok(draft.rows.every(row => row.code.startsWith("RM-")));
  assert.equal(draft.rows[0].code, "RM-1501");
  assert.equal(draft.rows.at(-1).code, "RM-4107");
  Object.assign(draft.rows[0], { opening_balance: "800", closing_balance: "2", received: "0.2",
    production_use: "1", adjustment: "-2", discarded: "0.05" });
  const key = crypto.randomUUID();
  const saved = await db.save(draft, key);
  assert.equal(stock().organic_postings[saved.id].row, 1);
  assert.deepEqual(stock().daily[0].values, { received_weight: "0.3", received_value: "7",
    issued_for_production: "1", issued_adjustment: "2", issued_discarded: "0.05" });
  assert.equal(stock().summary.closing_weight, "97.25");
  assert.equal(stock().summary.issued_value, "29");
  await assert.rejects(db.save(draft, key), { status: 409 });
  const second = await db.save(draft, crypto.randomUUID());
  assert.equal(stock().summary.closing_weight, "94.4");
  saved.rows[0].received = "4";
  const updated = await db.save(saved);
  assert.equal(stock().summary.received_weight, "4.3");
  await assert.rejects(db.save(saved), { status: 409 });
  await db.remove(updated);
  assert.equal(stock().summary.closing_weight, "97.25");
  await db.remove(second);
  assert.equal(stock().summary.closing_weight, "100.1");
  assert.deepEqual(stock().organic_postings, {});
});

test("historical WIP is archived on edit without changing RM amounts", async () => {
  const db = fixture(fizz);
  const stock = db.add("1501");
  const draft = createBlankEffervescentMaterialLedgerSheet("old");
  draft.record_date = date;
  draft.rows[0].received = "3";
  await db.save(draft);
  const stored = db.documents()[0];
  stored.rows.unshift({ ...stored.rows[0], id: "wip", code: "WIP-PDAM-01", received: "42" });
  stored.rows.forEach((row, index) => { row.no = index + 1; });
  const [editable] = await db.read();
  assert.equal(editable.rows.length, 13);
  assert.equal(editable.rows[0].no, 1);
  assert.equal(editable.rows[0].code, "RM-1501");
  const saved = await db.save(editable);
  assert.equal(saved.archivedWipRow.received, "42");
  assert.equal(stock().summary.closing_weight, "103.1");
});

test("extra extraction rows use authoritative names, reject duplicates and reverse stock on removal", async () => {
  const db = fixture(extraction);
  const stock = db.add("1501");
  const draft = blankOrganicExtractionMaterialLedgerSheet(materials);
  assert.equal(draft.rows[0].material_name, "ชื่อ RM-1001");
  draft.document_date = date;
  const extra = extractionRow(materials.at(-2), 24);
  draft.rows.push(extra);
  extra.material_name = "wrong name";
  extra.received = "5";
  const saved = await db.save(draft);
  assert.equal(saved.rows[23].material_name, "ชื่อ RM-1501");
  assert.equal(stock().summary.closing_weight, "105.1");
  saved.rows[23].received = "7";
  const updated = await db.save(saved);
  assert.equal(stock().summary.closing_weight, "107.1");
  updated.rows[23].material_code = "RM-1001";
  await assert.rejects(db.save(updated), /ซ้ำ/);
  updated.rows[23].material_code = "RM-9999";
  await assert.rejects(db.save(updated), /ทะเบียน/);
  updated.rows.pop();
  await db.save(updated);
  assert.equal(stock().summary.closing_weight, "100.1");
});

test("extraction moves across periods atomically with ordered locks and exact quantities", async () => {
  const db = fixture(extraction);
  const stock = db.add("RM-1001");
  const draft = blankOrganicExtractionMaterialLedgerSheet();
  draft.document_date = date;
  Object.assign(draft.rows[0], { received: "1,000.25", issued_for_production: "3", issued_adjustment: "2", issued_waste: "1" });
  const saved = await db.save(draft);
  assert.equal(stock().summary.closing_weight, "1094.35");
  assert.equal(stock().summary.total_issued_weight, "6");
  assert.equal(stock().summary.total_issued_discarded, "1");
  saved.document_date = "2027-01-08";
  await assert.rejects(db.save(saved), /RM-1001.*2027-01/);
  assert.equal(stock().summary.closing_weight, "1094.35");
  assert.equal(db.documents()[0].document_date, date);
  const jan = db.add("1001", "2027-01-01");
  const moved = await db.save(saved);
  assert.deepEqual(db.locks.slice(-2), [256912, 257001]);
  assert.equal(stock().summary.closing_weight, "100.1");
  assert.equal(jan().daily[0].date, moved.document_date);
  assert.equal(jan().summary.closing_weight, "1094.35");
  await db.remove(moved);
  assert.equal(jan().summary.closing_weight, "100.1");
});

test("no movements need no snapshot, missing or ambiguous RM and wrong units roll back", async () => {
  const db = fixture(extraction);
  const draft = blankOrganicExtractionMaterialLedgerSheet();
  draft.document_date = date;
  draft.rows[0].opening_balance = "22";
  const saved = await db.save(draft);
  assert.deepEqual(db.locks, []);
  saved.rows[0].received = "1";
  await assert.rejects(db.save(saved), /ไม่พบรหัส/);
  db.add("1001");
  db.add("RM-1001");
  await assert.rejects(db.save(saved), /พบรหัสซ้ำ/);
  saved.rows[0].unit = "g";
  await assert.rejects(db.save(saved), /กิโลกรัม/);
  assert.equal(db.documents()[0].rows[0].received, "");
});
