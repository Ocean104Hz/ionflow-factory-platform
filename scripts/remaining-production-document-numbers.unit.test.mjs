import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const read = (path) => readFileSync(new URL(path, root), "utf8");
const dataUrl = (source) => `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
const compile = (path) => {
  const result = ts.transpileModule(read(path), {
    fileName: path,
    reportDiagnostics: true,
    compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2020 },
  });
  assert.equal((result.diagnostics ?? []).filter((d) => d.category === ts.DiagnosticCategory.Error).length, 0, path);
  return result.outputText.replace(/import\s+["']server-only["'];?/, "");
};
const contractUrl = dataUrl(compile("src/lib/document-number/contract.ts"));
const authUrl = dataUrl(compile("src/server/auth/auth-service.ts"));
const accessUrl = dataUrl("export function getFactoryDatabasePool(){ throw new Error('unexpected database pool'); }");
const serviceSource = compile("src/server/document-number/service.ts")
  .replaceAll('"../auth/access-repository.ts"', JSON.stringify(accessUrl))
  .replaceAll('"../auth/auth-service.ts"', JSON.stringify(authUrl))
  .replaceAll('"../../lib/document-number/contract.ts"', JSON.stringify(contractUrl));
const { consumeWriteNumber, DocumentNumberError } = await import(dataUrl(serviceSource));
const { formatDocumentNumber } = await import(contractUrl);
const profileUrl = dataUrl(compile("src/features/packaging-reports/packaging-profiles.ts"));
const { packagingProfiles } = await import(profileUrl);
const packagingDomainUrl = dataUrl(compile("src/features/packaging-reports/packaging-domain.ts")
  .replaceAll('"./packaging-profiles.ts"', JSON.stringify(profileUrl)));
const { newReport: newReportForPackaging } = await import(packagingDomainUrl);
const summaryDomainUrl = dataUrl(compile("src/features/packing-summary/packing-summary-domain.ts")
  .replaceAll('"../packaging-reports/packaging-domain.ts"', JSON.stringify(packagingDomainUrl)));
const packagingSource = compile("src/server/packaging-documents.ts")
  .replaceAll('"./auth/access-repository.ts"', JSON.stringify(accessUrl))
  .replaceAll('"./auth/auth-service.ts"', JSON.stringify(authUrl))
  .replaceAll('"./document-number/service.ts"', JSON.stringify(dataUrl(serviceSource)))
  .replaceAll('"../features/packaging-reports/packaging-domain.ts"', JSON.stringify(packagingDomainUrl))
  .replaceAll('"../features/packing-summary/packing-summary-domain.ts"', JSON.stringify(summaryDomainUrl))
  .replaceAll('"../features/stock_products/stock_products_domain.ts"', JSON.stringify(dataUrl(compile("src/features/stock_products/stock_products_domain.ts"))));
const { writePackaging } = await import(dataUrl(packagingSource));

const user = (module = "fertilizer_powder_mixing") => ({
  id: "owner-1", firebaseUid: "test-session", email: "test@example.invalid",
  roles: ["factory_admin"], modules: [module],
});
const reservationId = "2c11aa33-34f2-4c68-94a7-c7ab5831c7dd";
const date = "2026-11-25";
const type = "fertilizer_powder_mixing";
const number = formatDocumentNumber("MIX-", date, 1, { yearFormat: "YY", sequenceDigits: 3 });
const reservation = {
  id: reservationId, document_no: number, document_date: date, expires_at: new Date(Date.now() + 60_000),
  sequence: 1, prefix: "MIX-", period_key: "2611", scope_key: "", warehouse_code: "", active: true,
  year_format: "YY", sequence_digits: 3, status: "reserved", document_type: type, reserved_by: "owner-1",
};
function database({ reservationRow, duplicate = false, failInsert = false, type: documentType = type } = {}) {
  const effectiveReservation = reservationRow === undefined ? { ...reservation, document_type: documentType } : reservationRow;
  const calls = [];
  const events = [];
  const tx = { async query(sql, values = []) {
    calls.push({ sql, values });
    if (sql.includes("FROM foliar_fertilizer.document_number_reservations")) {
      const matched = effectiveReservation && effectiveReservation.id === values[0] &&
        effectiveReservation.document_type === values[1] && effectiveReservation.reserved_by === values[2] &&
        effectiveReservation.document_no === values[3] && effectiveReservation.document_date === values[4] &&
        effectiveReservation.status === "reserved" && new Date(effectiveReservation.expires_at) > new Date();
      return matched ? [effectiveReservation] : [];
    }
    if (sql.startsWith("SELECT 1 FROM")) return duplicate ? [{ exists: 1 }] : [];
    if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return [{ id: reservationId }];
    if (sql.startsWith("INSERT INTO")) {
      events.push("document-insert");
      if (failInsert) throw new Error("document insert failed");
    }
    return [];
  } };
  return {
    calls, events, tx,
    async write(work) {
      events.push("begin");
      try { const value = await work(tx); events.push("commit"); return value; }
      catch (error) { events.push("rollback"); throw error; }
    },
    documentType,
  };
}
const consume = (db, overrides = {}) => consumeWriteNumber(db.tx, user(db.documentType), db.documentType, {
  reservationId, documentNo: number, date, documentId: "doc-1", ...overrides,
});

test("real reservation consumption succeeds for each of the four document types", async () => {
  const cases = [
    ["fertilizer_powder_mixing", "20261125"],
    ["production_quality", "20261125"],
    ["packaging_report", "20261127"],
    ["packing_summary", "20261127"],
  ];
  for (const [documentType, lockKey] of cases) {
    const db = database({ type: documentType });
    await consume(db);
    assert.equal(db.calls[0].sql.includes(`(${lockKey},`), true, documentType);
    assert.ok(db.calls.some(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")), documentType);
  }
});

test("reservation ownership, expiry, type, number and date mismatches reject before consume", async () => {
  const invalidRows = [null, { ...reservation, reserved_by: "other-user" }, { ...reservation, status: "used" }, { ...reservation, expires_at: new Date(Date.now() - 60_000) }];
  for (const reservationRow of invalidRows) {
    const db = database({ reservationRow });
    await assert.rejects(consume(db), DocumentNumberError);
    assert.equal(db.calls.some(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")), false);
  }
  for (const input of [
    { documentNo: "MIX-2611002" },
    { date: "2026-11-26" },
  ]) {
    const db = database();
    await assert.rejects(consume(db, input), DocumentNumberError);
  }
  const wrongType = database({ type: "production_quality", reservationRow: reservation });
  await assert.rejects(consume(wrongType), DocumentNumberError);
  const unauthorized = database({ type: "production_quality" });
  await assert.rejects(consumeWriteNumber(unauthorized.tx, user(), "production_quality", {
    reservationId, documentNo: number, date, documentId: "doc-1",
  }), (error) => error.status === 403);
});

test("used numbers reject and valid consumption precedes document insert in one transaction", async () => {
  const duplicate = database({ duplicate: true });
  await assert.rejects(duplicate.write(() => consume(duplicate)), DocumentNumberError);
  assert.equal(duplicate.calls.some(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")), false);

  const success = database();
  await success.write(async (tx) => {
    await consumeWriteNumber(tx, user(), type, { reservationId, documentNo: number, date, documentId: "doc-1" });
    await tx.query("INSERT INTO foliar_fertilizer.m_fertilizer_powder_mixing (document_number) VALUES ($1)", [number]);
  });
  const consumedAt = success.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
  const insertedAt = success.calls.findIndex(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.m_fertilizer_powder_mixing"));
  assert.ok(consumedAt >= 0 && insertedAt > consumedAt);
  assert.deepEqual(success.events, ["begin", "document-insert", "commit"]);

  const rollback = database({ failInsert: true });
  await assert.rejects(rollback.write(async (tx) => {
    await consumeWriteNumber(tx, user(), type, { reservationId, documentNo: number, date, documentId: "doc-1" });
    await tx.query("INSERT INTO foliar_fertilizer.m_fertilizer_powder_mixing (document_number) VALUES ($1)", [number]);
  }), /document insert failed/);
  assert.deepEqual(rollback.events, ["begin", "document-insert", "rollback"]);
});

function packagingClient({ kind, duplicate = false, failInsert = false, previousReport = null } = {}) {
  const calls = [];
  const events = [];
  const prefix = kind === "packaging_report" ? "PKG-" : "IT-";
  const documentNo = formatDocumentNumber(prefix, date, 1, { yearFormat: "YY", sequenceDigits: 3 });
  const typeUser = user(kind);
  const query = async (sql, values = []) => {
    calls.push({ sql, values });
    if (sql === "BEGIN") events.push("begin");
    if (sql === "COMMIT") events.push("commit");
    if (sql === "ROLLBACK") events.push("rollback");
    if (sql.includes("FROM foliar_fertilizer.document_number_reservations")) {
      const selected = { ...reservation, document_type: kind, document_no: documentNo, prefix, reserved_by: typeUser.id };
      return { rows: selected.id === values[0] && kind === values[1] && typeUser.id === values[2] && documentNo === values[3] && date === values[4] ? [selected] : [], rowCount: 1 };
    }
    if (sql.startsWith("SELECT payload FROM foliar_fertilizer.packaging_reports")) return { rows: previousReport ? [{ payload: previousReport }] : [], rowCount: previousReport ? 1 : 0 };
    if (sql.startsWith("SELECT payload FROM foliar_fertilizer.packing_summaries")) return { rows: [], rowCount: 0 };
    if (sql.startsWith("SELECT 1 FROM foliar_fertilizer.packaging_reports") || sql.startsWith("SELECT 1 FROM foliar_fertilizer.packing_summaries")) return { rows: duplicate ? [{ exists: 1 }] : [], rowCount: duplicate ? 1 : 0 };
    if (sql.startsWith("SELECT r.id, ref.summary_id")) return { rows: [], rowCount: 0 };
    if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return { rows: [{ id: reservationId }], rowCount: 1 };
    if (sql.startsWith("INSERT INTO foliar_fertilizer.packaging_reports") || sql.startsWith("INSERT INTO foliar_fertilizer.packing_summaries")) {
      events.push("document-insert");
      if (failInsert) throw new Error("document insert failed");
    }
    return { rows: [], rowCount: 0 };
  };
  return { calls, events, typeUser, documentNo, connect: async () => ({ query, release() {} }) };
}

test("packaging report and packing summary persist only after their own reservation is consumed", async () => {
  const reportDb = packagingClient({ kind: "packaging_report" });
  const report = { ...newReportForPackaging(), documentNumber: reportDb.documentNo, documentDate: date, location: packagingProfiles.ITECH.locations[0] };
  await writePackaging(reportDb.typeUser, "packaging_report", { action: "save", document: report, numberReservationId: reservationId }, reportDb.connect);
  assert.deepEqual(reportDb.events, ["begin", "document-insert", "commit"]);
  assert.ok(reportDb.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) < reportDb.calls.findIndex(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.packaging_reports")));

  const summaryDb = packagingClient({ kind: "packing_summary" });
  const summary = { id: "", documentNo: summaryDb.documentNo, location: "Plant", date, updatedAt: "", items: [{ id: "item-1", productName: "Fertilizer", sizeKg: "1", quantity: "1", unit: "bag", remark: "" }], signers: { packer: "", supervisor: "", packingHead: "", approver: "" }, reportIds: [] };
  await writePackaging(summaryDb.typeUser, "packing_summary", { action: "save", document: summary, numberReservationId: reservationId }, summaryDb.connect);
  assert.deepEqual(summaryDb.events, ["begin", "document-insert", "commit"]);
  assert.ok(summaryDb.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) < summaryDb.calls.findIndex(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.packing_summaries")));
});

test("a packing item keeps its size unit, and a new size needs one", async () => {
  const save = async (item) => {
    const db = packagingClient({ kind: "packing_summary" });
    const document = { id: "", documentNo: db.documentNo, location: "Plant", date, updatedAt: "", items: [{ id: "item-1", productName: "Fertilizer", sizeKg: "20", quantity: "1", unit: "ถัง", remark: "", ...item }], signers: { packer: "", supervisor: "", packingHead: "", approver: "" }, reportIds: [] };
    return { db, saved: await writePackaging(db.typeUser, "packing_summary", { action: "save", document, numberReservationId: reservationId }, db.connect) };
  };
  const { db } = await save({ sizeUnit: " ลิตร " });
  const insert = db.calls.find(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.packing_summaries"));
  assert.match(JSON.stringify(insert.values), /sizeUnit[^,]*ลิตร/);
  await assert.rejects(save({ sizeUnit: "" }), /หน่วยนับ\(ขนาด\)/);
  await save({ sizeKg: "", sizeUnit: "" });
  await save({}); // Saved before the unit existed: kg.
  const { packingSizeUnit, tonnesPerSizeUnit } = await import(summaryDomainUrl);
  assert.deepEqual([{ sizeKg: "25" }, { sizeKg: "" }, { sizeKg: "20", sizeUnit: "ลิตร" }].map(packingSizeUnit), ["กิโลกรัม", "", "ลิตร"]);
  assert.deepEqual(["กก.", "ก.ก", "กิโลกรัม", "ตัน", "ลิตร", ""].map(tonnesPerSizeUnit), [0.001, 0.001, 0.001, 1, null, null]);
});

test("packaging backend keeps issued numbers immutable on edit", async () => {
  const previous = { ...newReportForPackaging(), id: "2c11aa33-34f2-4c68-94a7-c7ab5831c7dd", documentNumber: "PKG-OLD", documentDate: date, location: packagingProfiles.ITECH.locations[0], updatedAt: "2026-11-25T00:00:00.000Z", createdAt: "2026-11-25T00:00:00.000Z" };
  const db = packagingClient({ kind: "packaging_report", previousReport: previous });
  const changed = { ...previous, documentNumber: db.documentNo };
  await assert.rejects(writePackaging(db.typeUser, "packaging_report", { action: "save", document: changed, numberReservationId: reservationId }, db.connect), /Document numbers cannot be changed/);
  assert.equal(db.calls.some(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")), false);
  assert.equal(db.calls.some(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.packaging_reports")), false);
  assert.deepEqual(db.events, ["begin", "rollback"]);
});

test("migration 0028 requires shared 0024/0025 and 0027 settings, not 0026 settings", () => {
  const runner = read("scripts/migrate-remaining-production-document-numbers.mjs");
  const migration = read("migrations/0028_remaining_production_document_numbers.up.sql");
  for (const [type, prefix] of [
    ["product_production_orders_v1", "PRD-"],
    ["raw_material_receiving", "INB-"],
    ["production_receipts_v1", "PRV-"],
  ]) {
    assert.equal(runner.includes(`["${type}","${prefix}"]`), false, `${type} must not gate 0028 in the runner`);
    assert.equal(migration.includes(`document_type='${type}'`), false, `${type} must not gate 0028 in SQL`);
  }
  for (const [type, prefix] of [
    ["production_reports", "RP-"],
    ["sample_submissions", "SS-"],
    ["qc_organic_fertilizer", "QC-OF-"],
    ["material_requisitions", "ST-"],
  ]) {
    assert.ok(runner.includes(`["${type}","${prefix}"]`), `${type} remains an applicable prerequisite`);
  }
  assert.ok(migration.includes("document_type='material_requisitions'"));
  assert.ok(migration.includes("CREATE UNIQUE INDEX"));
  assert.ok(migration.includes("INSERT INTO foliar_fertilizer.document_number_counters"));
  assert.ok(migration.includes("HAVING count(*)>1"));
});

test("packing summary delete hides the row, frees its reports and rejects stale versions", async () => {
  const id = "2c11aa33-34f2-4c68-94a7-c7ab5831c7dd";
  const updatedAt = "2026-11-25T00:00:00.000Z";
  const run = async (command, records = [{ payload: { id, updatedAt } }]) => {
    const calls = [];
    const connect = async () => ({
      query: async (sql, values) => {
        calls.push({ sql, values });
        return sql.startsWith("SELECT payload") ? { rows: records, rowCount: records.length } : { rows: [], rowCount: 0 };
      },
      release() {},
    });
    const error = await writePackaging(user("packing_summary"), "packing_summary", { action: "delete", ...command }, connect).then(() => null, (issue) => issue);
    return { calls, error };
  };

  const deleted = await run({ id, updatedAt });
  assert.equal(deleted.error, null);
  const unlink = deleted.calls.findIndex(({ sql }) => sql.startsWith("DELETE FROM foliar_fertilizer.packing_summary_reports"));
  const hide = deleted.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.packing_summaries SET payload"));
  assert.ok(unlink >= 0 && hide > unlink);
  const patch = JSON.parse(deleted.calls[hide].values[1]);
  assert.ok(patch.deletedAt && patch.updatedAt > updatedAt);
  assert.equal(deleted.calls.at(-1).sql, "COMMIT");

  for (const stale of [await run({ id, updatedAt: "2026-11-24T00:00:00.000Z" }), await run({ id, updatedAt }, [])]) {
    assert.equal(stale.error.status, 409);
    assert.equal(stale.calls.some(({ sql }) => /^(UPDATE|DELETE)/.test(sql)), false);
    assert.equal(stale.calls.at(-1).sql, "ROLLBACK");
  }
});
