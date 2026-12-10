import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { blankWipSheet, calculateWipClosingBalance, filterWipSheets, WIP_FORM_CODE } from "../src/features/wip_receiving_issuing/wip_receiving_issuing_domain.ts";
import { canApplyNumberDate, documentNumberTypes } from "../src/lib/document-number/contract.ts";

// The real services run with explicit transaction doubles; no live DB or auth is used.
const access = new URL("../src/server/auth/access-repository.ts", import.meta.url).href;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === "server-only") return { url: "data:text/javascript,export%20{}", shortCircuit: true };
    if (context.parentURL?.startsWith("file:") && specifier.startsWith(".") && new URL(specifier, context.parentURL).href === access)
      return { url: "data:text/javascript,export%20function%20getFactoryDatabasePool()%7Bthrow%20new%20Error('Unexpected%20live%20database%20access')%7D", shortCircuit: true };
    return nextResolve(specifier, context);
  },
});
const { writeOrganicDocument } = await import("../src/server/organic-documents.ts");
const { readNumberState, reserveNumber, parseNumberType } = await import("../src/server/document-number/service.ts");
hooks.deregister();
const kind = "wip_receiving_issuing";
const date = "2026-12-04";
const user = { id: "12", roles: [], modules: [kind] };
const docNo = "WIP-202612001";
const reservationId = "01234567-89ab-4cde-8fab-0123456789ab";
const oldId = "01234567-89ab-4cde-8fab-0123456789ac";
const lock = "SELECT pg_catalog.pg_advisory_xact_lock(20261126, hashtext($1))";
function draft() {
  const sheet = { ...blankWipSheet(), doc_no: docNo, document_date: date };
  Object.assign(sheet.rows[0], { opening_balance: "8.5", received: "3", issued_for_production: "2" });
  return sheet;
}
function fake({ previous, sameDay, collision = false, expired = false, insertError = false, owner = user.id, reservationDate = date, reservationNumber = docNo } = {}) {
  const calls = [];
  let persisted;
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (["BEGIN", "COMMIT", "ROLLBACK", lock].includes(sql)) return { rows: [] };
      if (sql.includes("SELECT payload FROM foliar_fertilizer.organic_documents")) return { rows: [previous, sameDay].filter(Boolean).map(payload => ({ payload })) };
      if (sql.includes("FOR UPDATE")) {
        assert.match(sql, /expires_at>clock_timestamp\(\)/);
        return { rows: !expired && values[0] === reservationId && values[1] === kind && values[2] === owner && values[3] === reservationNumber && values[4] === reservationDate ? [{ id: reservationId, prefix: "WIP-", sequence: 1, year_format: "YYYY", sequence_digits: 3, warehouse_code: "" }] : [] };
      }
      if (sql.includes("SELECT 1 FROM foliar_fertilizer.organic_documents")) {
        assert.deepEqual(values, [kind, docNo]);
        assert.doesNotMatch(sql, /deleted_at/);
        return { rows: collision ? [{ exists: 1 }] : [] };
      }
      if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return { rows: [{ id: reservationId }] };
      if (sql.includes("INSERT INTO foliar_fertilizer.organic_documents")) {
        if (insertError) throw new Error("write failed");
        persisted = JSON.parse(values[3]); return { rows: [] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    },
    release() {},
  };
  return { calls, connect: async () => client, persisted: () => persisted };
}
const save = (db, document = draft(), reservation = reservationId, actor = user) => writeOrganicDocument(actor, kind, { action: "save", document, numberReservationId: reservation }, db.connect);

test("WIP uses the shared contract; ISO, eleven rows and closing balance remain unchanged", () => {
  assert.ok(documentNumberTypes.includes(kind));
  assert.equal(parseNumberType(kind), kind);
  assert.equal(WIP_FORM_CODE, "FR-P2-14/Rev.00");
  assert.equal(blankWipSheet().doc_no, "");
  assert.equal(draft().rows.length, 11);
  assert.equal(calculateWipClosingBalance(draft().rows[0]), "9.5");
  assert.equal(canApplyNumberDate("", date), true);
  assert.equal(canApplyNumberDate("2026-12-05", date), false);
  const legacy = draft(); delete legacy.doc_no;
  assert.deepEqual(filterWipSheets([legacy, draft()], { search: docNo, from: "", to: "" }), [draft()]);
});
test("new WIP consumes the correct reservation in the same locked transaction before insert", async () => {
  const db = fake(); const saved = await save(db);
  assert.deepEqual(db.calls[1], { sql: lock, values: [kind] });
  assert.deepEqual(db.calls.find(call => call.sql.includes("FOR UPDATE")).values, [reservationId, kind, user.id, docNo, date]);
  assert.equal(saved.doc_no, docNo); assert.deepEqual(db.persisted(), saved);
  const update = db.calls.findIndex(call => call.sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
  const insert = db.calls.findIndex(call => call.sql.includes("INSERT INTO foliar_fertilizer.organic_documents"));
  assert.ok(update > 0 && insert > update);
  assert.equal(db.calls[insert + 1].sql, "COMMIT");
  assert.deepEqual(db.calls[update].values, [reservationId, saved.id]);
});
test("unreserved, expired, wrong owner, date or number and archived collisions cannot save", async () => {
  for (const [db, reservation] of [[fake(), null], [fake({ expired: true }), reservationId], [fake({ owner: "99" }), reservationId], [fake({ reservationDate: "2026-12-05" }), reservationId], [fake({ reservationNumber: "WIP-202612002" }), reservationId], [fake({ collision: true }), reservationId]]) {
    await assert.rejects(save(db, draft(), reservation), { status: 409 });
    assert.equal(db.persisted(), undefined); assert.equal(db.calls.at(-1).sql, "ROLLBACK");
    assert.ok(!db.calls.some(call => call.sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")));
  }
});
test("one WIP per day is preserved and write failures roll back the consumed reservation", async () => {
  const db = fake({ sameDay: { ...draft(), id: oldId, created_at: new Date().toISOString(), updated_at: new Date().toISOString() } });
  await assert.rejects(save(db), { status: 409 });
  assert.ok(!db.calls.some(call => call.sql.includes("FOR UPDATE")));
  const failed = fake({ insertError: true });
  await assert.rejects(save(failed), /write failed/);
  assert.ok(failed.calls.some(call => call.sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")));
  assert.equal(failed.calls.at(-1).sql, "ROLLBACK");
});
test("legacy documents remain editable without a number; saved numbers cannot change", async () => {
  const legacy = { ...draft(), id: oldId, created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-02T00:00:00Z" };
  delete legacy.doc_no;
  const db = fake({ previous: legacy });
  const saved = await save(db, { ...legacy, prepared_by: "legacy edit" }, null);
  assert.equal(saved.id, oldId); assert.equal(saved.doc_no, "");
  assert.equal(saved.created_at, legacy.created_at);
  assert.ok(!db.calls.some(call => call.sql.includes("FOR UPDATE")));
  await assert.rejects(save(fake({ previous: legacy }), { ...legacy, doc_no: docNo }), { status: 409 });
  const numbered = { ...legacy, doc_no: docNo };
  await assert.rejects(save(fake({ previous: numbered }), { ...numbered, doc_no: "WIP-202612002" }), { status: 409 });
  const edited = await save(fake({ previous: numbered }), { ...numbered, checked_by: "checked" }, null);
  assert.equal(edited.doc_no, docNo);
});
test("module authorization runs before DB connection", async () => {
  await assert.rejects(save(fake(), draft(), reservationId, { ...user, modules: [] }), { status: 403 });
});
test("preview and reserve use WIP counter, organic documents including archived rows and shared lock", async () => {
  const calls = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (["BEGIN", "COMMIT", lock].includes(sql)) return { rows: [] };
      if (sql.includes("SELECT prefix,year_format")) return { rows: [{ prefix: "WIP-", year_format: "YYYY", sequence_digits: 3, use_warehouse_code: false }] };
      if (sql.includes("settings_masters")) return { rows: [] };
      if (sql.includes("SELECT last_seq")) { assert.deepEqual(values, [kind, "202612"]); return { rows: [{ last_seq: 1 }] }; }
      if (sql.includes("FROM foliar_fertilizer.organic_documents")) {
        assert.deepEqual(values, [kind, "WIP-202612"]); assert.doesNotMatch(sql, /deleted_at/);
        return { rows: [{ number: "WIP-202612005" }] };
      }
      if (sql.includes("FROM foliar_fertilizer.document_number_reservations")) return { rows: [] };
      if (sql.includes("INSERT INTO foliar_fertilizer.document_number_counters")) { assert.deepEqual(values, [kind, "202612", 6]); return { rows: [] }; }
      if (sql.includes("INSERT INTO foliar_fertilizer.document_number_reservations")) {
        assert.equal(values[1], kind); assert.equal(values[4], "WIP-202612006");
        return { rows: [{ id: reservationId, document_no: values[4], document_date: values[5], expires_at: new Date("2026-12-04T01:00:00Z"), warehouse_code: "" }] };
      }
      throw new Error(`Unexpected SQL: ${sql}`);
    }, release() {},
  };
  const state = await readNumberState(user, kind, date, undefined, client);
  assert.equal(state.preview.documentNo, "WIP-202612006");
  const reserved = await reserveNumber(user, kind, { date, prefix: "WIP-", expected: state.preview.documentNo }, async () => client);
  assert.equal(reserved.documentNo, state.preview.documentNo);
  assert.ok(calls.some(call => call.sql === lock));
});
test("form wiring preserves all original quantity and signer fields and keeps the ISO in print", () => {
  const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
  const base = "src/features/wip_receiving_issuing/wip_receiving_issuing_";
  const form = read(`${base}form.tsx`), workspace = read(`${base}workspace.tsx`), paper = read(`${base}paper.tsx`);
  assert.match(form, /<DocumentNumberGenerator type="wip_receiving_issuing"/);
  assert.match(form, /readOnly value=\{sheet\.doc_no \?\? ""\}/);
  assert.doesNotMatch(form, /WIP_FORM_CODE/);
  for (const field of ["opening_balance", "received", "issued_for_production", "issued_as_product", "transferred_out", "remark", "prepared_by", "checked_by", "calculateWipClosingBalance", "document_date"]) assert.ok(form.includes(field), field);
  assert.match(workspace, /documents\.save\(draft, draft\.id \? undefined : numberReservation\?\.id\)/);
  assert.match(workspace, /setDraft\(\{ \.\.\.nextSheet, doc_no: "" \}\)/);
  assert.match(paper, /\{WIP_FORM_CODE\}/);
  assert.match(paper, /sheet\.doc_no/);
});
