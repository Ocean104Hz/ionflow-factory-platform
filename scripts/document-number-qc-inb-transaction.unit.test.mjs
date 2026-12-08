import assert from "node:assert/strict";
import { createJiti } from "jiti";
import { fileURLToPath } from "node:url";
import { test } from "node:test";

const jiti = createJiti(import.meta.url, {
  alias: { "server-only": fileURLToPath(new URL("../node_modules/server-only/empty.js", import.meta.url)) },
});
const { writeQcDocument } = await jiti.import("../src/server/qc-documents.ts");
const { saveReceipt } = await jiti.import("../src/server/warehouse-documents.ts");
const { newSubmission } = await jiti.import("../src/features/sample-submissions/sample-submission-domain.ts");
const { formatDocumentNumber } = await jiti.import("../src/lib/document-number/contract.ts");

const ownerId = "10000000-0000-4000-8000-000000000001";
const reservationId = "20000000-0000-4000-8000-000000000002";
const date = "2026-11-25";
const user = (module) => ({ id: ownerId, firebaseUid: "mock-session", email: "operator@example.invalid", displayName: "Test operator", roles: [], modules: [module] });

function mockClient({ type, prefix, number, failAt } ) {
  const calls = [];
  const events = [];
  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });
      if (sql === "BEGIN") events.push("begin");
      if (sql === "COMMIT") events.push("commit");
      if (sql === "ROLLBACK") events.push("rollback");
      if (sql.startsWith("SELECT payload, version FROM foliar_fertilizer.qc_documents")) return { rows: [], rowCount: 0 };
      if (sql.includes("FROM foliar_fertilizer.document_number_reservations")) {
        const row = { id: reservationId, document_no: number, document_date: date, expires_at: new Date(Date.now() + 60_000),
          sequence: 1, prefix, period_key: "202611", scope_key: "", warehouse_code: "", active: true,
          year_format: "YY", sequence_digits: 3, status: "reserved", document_type: type, reserved_by: ownerId };
        const matches = values[0] === reservationId && values[1] === type && values[2] === ownerId && values[3] === number && values[4] === date;
        return { rows: matches ? [row] : [], rowCount: matches ? 1 : 0 };
      }
      if (sql.startsWith("SELECT 1 FROM foliar_fertilizer.qc_documents") || sql.startsWith("SELECT 1 FROM foliar_fertilizer.warehouse_receipts")) return { rows: [], rowCount: 0 };
      if (sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")) return { rows: [{ id: reservationId }], rowCount: 1 };
      if (sql.startsWith("INSERT INTO foliar_fertilizer.qc_documents")) {
        events.push("document-insert");
        if (failAt === "document") throw new Error("QC document insert failed");
      }
      if (sql.startsWith("INSERT INTO foliar_fertilizer.qc_audit")) {
        events.push("audit-insert");
        if (failAt === "audit") throw new Error("QC audit insert failed");
      }
      if (sql.includes("INSERT INTO foliar_fertilizer.warehouse_receipts")) {
        events.push("receipt-insert");
        if (failAt === "receipt") throw new Error("INB receipt insert failed");
      }
      return { rows: [], rowCount: 1 };
    },
    release() {},
  };
  return { client, calls, events, connect: async () => client };
}

test("QC create consumes a real reservation before document and audit, then commits together", async () => {
  const kind = "sample_submissions";
  const number = formatDocumentNumber("SS-", date, 1, { yearFormat: "YY", sequenceDigits: 3 });
  const db = mockClient({ type: kind, prefix: "SS-", number });
  const document = { ...newSubmission(), doc_no: number, doc_date: date, rows: [{ ...newSubmission().rows[0], product_name: "Sample", lot_no: "LOT-1" }] };
  await writeQcDocument(user(kind), kind, { action: "save", document, version: null, numberReservationId: reservationId }, db.connect);
  const consumedAt = db.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
  const insertedAt = db.calls.findIndex(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.qc_documents"));
  const auditedAt = db.calls.findIndex(({ sql }) => sql.startsWith("INSERT INTO foliar_fertilizer.qc_audit"));
  assert.ok(consumedAt >= 0 && insertedAt > consumedAt && auditedAt > insertedAt);
  assert.deepEqual(db.events, ["begin", "document-insert", "audit-insert", "commit"]);
});

test("QC document or audit failure rolls back reservation consumption and document write", async () => {
  const kind = "sample_submissions";
  const number = formatDocumentNumber("SS-", date, 1, { yearFormat: "YY", sequenceDigits: 3 });
  for (const failAt of ["document", "audit"]) {
    const db = mockClient({ type: kind, prefix: "SS-", number, failAt });
    const document = { ...newSubmission(), doc_no: number, doc_date: date, rows: [{ ...newSubmission().rows[0], product_name: "Sample", lot_no: "LOT-1" }] };
    await assert.rejects(writeQcDocument(user(kind), kind, { action: "save", document, version: null, numberReservationId: reservationId }, db.connect), new RegExp(`QC ${failAt} insert failed`));
    assert.equal(db.events.at(-1), "rollback");
    assert.equal(db.events.includes("commit"), false);
    assert.ok(db.calls.some(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations")));
  }
});

test("INB saveReceipt consumes the actual reservation before INSERT and rolls back on failure", async () => {
  const type = "raw_material_receiving";
  const number = `INB-${date.slice(2, 4)}${date.slice(5, 7)}001`;
  const receipt = { header: { location: "Factory", receiveDate: date, poDate: "", documentNo: number, poNo: "", supplierCode: "", supplierName: "Supplier", prNo: "", warehouseCode: "WH1", vendorBookNo: "", vendorDocumentNo: "", qcDocumentNumbers: [] },
    items: [{ id: "item-1", source: "manual", quantity: "1", unit: "bag", description: "Material", orderNoticeDate: date, materialCode: "RM-1", unitPrice: "10" }],
    note: "", signers: { issuerName: "", approverName: "", recorderName: "", inspectorName: "" } };
  for (const failAt of [undefined, "receipt"]) {
    const db = mockClient({ type, prefix: "INB-", number, failAt });
    if (failAt) await assert.rejects(saveReceipt(user(type), { document: receipt, reservationId }, db.connect), /INB receipt insert failed/);
    else await saveReceipt(user(type), { document: receipt, reservationId }, db.connect);
    const consumedAt = db.calls.findIndex(({ sql }) => sql.startsWith("UPDATE foliar_fertilizer.document_number_reservations"));
    const insertedAt = db.calls.findIndex(({ sql }) => sql.includes("INSERT INTO foliar_fertilizer.warehouse_receipts"));
    assert.ok(consumedAt >= 0 && insertedAt > consumedAt);
    assert.equal(db.events.at(-1), failAt ? "rollback" : "commit");
  }
});
