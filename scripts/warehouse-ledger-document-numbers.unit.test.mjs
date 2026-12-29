import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createJiti } from "jiti";
import { documentNumberTypes, isOrganicNumberType } from "../src/lib/document-number/contract.ts";

// The real services run with explicit transaction doubles; no live DB or auth is used.
const root = new URL("..", import.meta.url).pathname.replace(/^\/([A-Z]:)/i, "$1");
const noDatabase = { getFactoryDatabasePool() { throw new Error("Unexpected live database access"); } };
const jiti = createJiti(import.meta.url, {
  alias: { "@": root }, jsx: { runtime: "automatic" }, moduleCache: false, fsCache: false,
  virtualModules: { "server-only": {}, "../auth/access-repository.ts": noDatabase, "./auth/access-repository.ts": noDatabase },
});
const { writeOrganicDocument } = await jiti.import("../src/server/organic-documents.ts");
const { writeQcDocument } = await jiti.import("../src/server/qc-documents.ts");
const { reserveNumber } = await jiti.import("../src/server/document-number/service.ts");
const { blankOrganicExtractionMaterialLedgerSheet } = await jiti.import("../src/features/organic_extraction_material_ledger/organic_extraction_material_ledger_domain.ts");
const { createBlankEffervescentMaterialLedgerSheet } = await jiti.import("../src/features/effervescent_material_ledger/effervescent_material_ledger_domain.ts");
const { blankInspection } = await jiti.import("../src/features/material-receiving-inspection/material-receiving-inspection-domain.ts");

const { blankLabSheet } = await jiti.import("../src/features/lab_sample_receiving/lab_sample_receiving_domain.ts");

const date = "2026-12-28", id = "01234567-89ab-4cde-8fab-0123456789ac", reservationId = "01234567-89ab-4cde-8fab-0123456789ab";
function inspection() {
  const draft = { ...blankInspection(date), document_no: "MRI-2612001", doc_no: "PO-1", quantity: "5", supplier: "s", inspector: "i" };
  draft.groups.carton.spec = "spec";
  draft.groups.carton.rows[0].result = "pass";
  return draft;
}
const cases = [
  { kind: "lab_sample_receiving", prefix: "LAB-", field: "doc_no", table: "qc_documents", dateField: "doc_date", write: writeQcDocument,
    draft: () => { const sheet = blankLabSheet("row"); Object.assign(sheet.rows[0], { sample_name: "s", lot_no: "l" }); return { ...sheet, doc_no: "LAB-2612001", doc_date: date }; } },
  { kind: "material_receiving_inspection", prefix: "MRI-", field: "document_no", table: "qc_documents", dateField: "receive_date", draft: inspection, write: writeQcDocument },
  { kind: "organic_extraction_material_ledger", prefix: "EXM-", field: "doc_no", table: "organic_documents", dateField: "document_date", write: writeOrganicDocument,
    draft: () => ({ ...blankOrganicExtractionMaterialLedgerSheet(), doc_no: "EXM-2612001", document_date: date }) },
  { kind: "effervescent_material_ledger", prefix: "EFM-", field: "doc_no", table: "organic_documents", dateField: "record_date", write: writeOrganicDocument,
    draft: () => ({ ...createBlankEffervescentMaterialLedgerSheet("t"), doc_no: "EFM-2612001", record_date: date }) },
];
function fake(item, { previous, collision = false, expired = false } = {}) {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (/^SELECT payload/.test(sql.trim())) return { rows: previous ? [{ payload: previous, version: 1 }] : [] };
      if (sql.includes("FOR UPDATE")) return { rows: expired || values[0] !== reservationId || values[1] !== item.kind || values[4] !== date ? []
        : [{ id: reservationId, prefix: item.prefix, sequence: 1, year_format: "YY", sequence_digits: 3, warehouse_code: "" }] };
      if (sql.startsWith("SELECT 1 FROM")) {
        assert.ok(sql.includes(`foliar_fertilizer.${item.table} WHERE kind=$1 AND upper(btrim(payload->>'${item.field}'))=$2`));
        return { rows: collision ? [{}] : [] };
      }
      if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return { rows: [{ id: reservationId }] };
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  return { calls, connect: async () => client, has: (text) => calls.some(({ sql }) => sql.includes(text)) };
}
for (const item of cases) {
  const user = { id: "12", roles: [], modules: [item.kind], displayName: "u", email: "u@test" };
  const save = (db, document, number = reservationId) => item.write(user, item.kind,
    { action: "save", document, ...(item.table === "qc_documents" ? { version: document.id ? 1 : null } : {}), ...(number ? { numberReservationId: number } : {}) }, db.connect);
  const stored = (extra = {}) => ({ ...item.draft(), id, created_at: "2026-12-28T00:00:00.000Z", updated_at: "2026-12-28T00:00:00.000Z", ...extra });
  const savedOf = (result) => result.saved ?? result;

  test(`${item.kind}: a new document consumes its reserved number before it is stored`, async () => {
    assert.ok(documentNumberTypes.includes(item.kind));
    assert.equal(isOrganicNumberType(item.kind), item.table === "organic_documents");
    const db = fake(item);
    const saved = savedOf(await save(db, item.draft()));
    assert.equal(saved[item.field], `${item.prefix}2612001`);
    const used = db.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
    const insert = db.calls.findIndex(({ sql }) => sql.includes(`INSERT INTO foliar_fertilizer.${item.table}`));
    assert.ok(used > 0 && insert > used);
    assert.equal(db.calls[used].values[1], saved.id);
    assert.equal(db.calls.at(-1).sql, "COMMIT");
  });
  test(`${item.kind}: missing, expired, other-date or used numbers are rejected without storing`, async () => {
    for (const [options, changes, number] of [[{}, {}, ""], [{ expired: true }, {}], [{}, { [item.dateField]: "2026-12-27" }], [{ collision: true }, {}]]) {
      const db = fake(item, options);
      await assert.rejects(save(db, { ...item.draft(), ...changes }, number), (error) => error.status === 409);
      assert.ok(!db.has(`INSERT INTO foliar_fertilizer.${item.table}`) && db.has("ROLLBACK"));
    }
  });
  test(`${item.kind}: an edit keeps its number, cannot change it, and documents without one stay editable`, async () => {
    const db = fake(item, { previous: stored() });
    assert.equal(savedOf(await save(db, stored(), ""))[item.field], `${item.prefix}2612001`);
    assert.ok(!db.has("document_number_reservations"));
    await assert.rejects(save(fake(item, { previous: stored() }), stored({ [item.field]: `${item.prefix}2612009` }), ""), (error) => error.status === 409);
    const old = stored(); delete old[item.field];
    assert.equal(savedOf(await save(fake(item, { previous: old }), old, ""))[item.field], "");
  });
  test(`${item.kind}: allocation takes the document-save lock and continues after stored numbers`, async () => {
    const calls = [];
    const client = { release() {}, async query(sql, values = []) {
      calls.push(sql);
      if (sql.includes("document_number_settings")) return { rows: [{ prefix: item.prefix, year_format: "YY", sequence_digits: 3, use_warehouse_code: false }] };
      if (sql.includes("AS number")) { assert.ok(sql.includes(item.table) && sql.includes(`'${item.field}'`)); return { rows: [{ number: `${item.prefix}2612004` }] }; }
      if (sql.includes("INSERT INTO foliar_fertilizer.document_number_reservations")) return { rows: [{ id: reservationId, document_no: values[4], document_date: date, expires_at: new Date(), warehouse_code: "" }] };
      return { rows: [] };
    } };
    const reserved = await reserveNumber(user, item.kind, { date, prefix: item.prefix, expected: `${item.prefix}2612005` }, async () => client);
    assert.equal(reserved.documentNo, `${item.prefix}2612005`);
    assert.ok(calls.some((sql) => sql.includes(item.table === "organic_documents" ? "(20261126, hashtext" : "(20261125, pg_catalog.hashtext")));
  });
}
test("unnumbered organic documents are still saved without a reservation", () => {
  assert.ok(!documentNumberTypes.includes("organic_raw_material_receiving"));
});
test("forms, histories and papers show the number", () => {
  const read = (path) => readFileSync(new URL(`../src/features/${path}`, import.meta.url), "utf8");
  for (const [folder, name] of [["organic_extraction_material_ledger", "organic_extraction_material_ledger_"], ["effervescent_material_ledger", "effervescent_material_ledger_"]]) {
    assert.match(read(`${folder}/${name}form.tsx`), /<DocumentNumberField/);
    assert.match(read(`${folder}/${name}history.tsx`), /columns=\{\[\s*\{\s*key: "doc_no",\s*label: "เลขที่เอกสาร"/);
    assert.match(read(`${folder}/${name}paper.tsx`), /เลขที่เอกสาร \$\{sheet\.doc_no\}/);
  }
  assert.match(read("lab_sample_receiving/lab_sample_receiving_form.tsx"), /<DocumentNumberField/);
  assert.match(read("lab_sample_receiving/lab_sample_receiving_history.tsx"), /columns=\{\[\s*\{ key: "doc_no", label: "เลขที่เอกสาร"/);
  assert.match(read("lab_sample_receiving/lab_sample_receiving_paper.tsx"), /เลขที่เอกสาร \{sheet\.doc_no\}/);
  assert.match(read("material-receiving-inspection/material-receiving-inspection-workspace.tsx"), /columns=\{\[\s*\{ key: "document_no", label: "เลขที่เอกสาร"/);
  assert.match(read("material-receiving-inspection/material-receiving-inspection-form.tsx"), /<DocumentNumberField/);
});

test("material_receiving_inspection: the unit is saved, old documents save without one, and an old page cannot erase it", async () => {
  const item = cases.find(({ kind }) => kind === "material_receiving_inspection");
  const user = { id: "12", roles: [], modules: [item.kind], displayName: "u", email: "u@test" };
  const stored = { ...inspection(), id, created_at: "2026-12-28T00:00:00.000Z", updated_at: "2026-12-28T00:00:00.000Z" };
  const without = { ...stored };
  delete without.quantity_unit;
  const save = async (previous, document) => (await writeQcDocument(user, item.kind, { action: "save", document, version: 1 }, fake(item, { previous }).connect)).saved.quantity_unit;
  assert.equal(await save(without, { ...stored, quantity_unit: "ขวด" }), "ขวด");
  assert.equal(await save(without, without), "");
  assert.equal(await save({ ...stored, quantity_unit: "ขวด" }, without), "ขวด");
  assert.equal(await save({ ...stored, quantity_unit: "ขวด" }, { ...stored, quantity_unit: "" }), "");
});
