import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const service = await readFile(new URL("../src/server/document-number/service.ts", import.meta.url), "utf8");
const production = await readFile(new URL("../src/server/production-v1.ts", import.meta.url), "utf8");
const workspace = await readFile(new URL("../src/features/production-flow/production-reports-workspace.tsx", import.meta.url), "utf8");
const migration = await readFile(new URL("../migrations/0024_production_report_document_numbers.up.sql", import.meta.url), "utf8");

test("Production Reports uses central reservation and settings with legacy RP- format", () => {
  assert.match(service, /type === "production_reports"[\s\S]*?production_v1_documents[\s\S]*?kind='report'/);
  assert.match(migration, /VALUES \('production_reports','RP-','YY',3,false\)/);
  assert.match(migration, /max\(substring\(document_no from 8\)::integer\)/);
});

test("new reports require a reservation and consume it in the document transaction", () => {
  assert.match(production, /if \(!previous\)[\s\S]*?raw\.reservationId[\s\S]*?consumeNumber\(client, user, "production_reports"/);
  assert.match(production, /await consumeNumber\(client, user, "production_reports",[\s\S]*?await writeDocument\(\s*client,\s*user,\s*"report"/);
  assert.match(production, /previous\?\.documentNumber \?\?/);
  assert.match(service, /status='reserved' AND expires_at>clock_timestamp\(\) FOR UPDATE/);
  assert.match(service, /reserved_by=\$3 AND document_no=\$4 AND document_date=\$5/);
  assert.match(service, /production_v1_documents WHERE kind='report' AND upper\(btrim\(document_no\)\)=\$1/);
});

test("report UI clears a reservation when its date changes and exposes a read-only document number", () => {
  assert.match(workspace, /DocumentNumberGeneratorDialog type="production_reports"/);
  assert.match(workspace, /value=\{report\.documentNumber\} readOnly/);
  assert.match(workspace, /reservation\?\.id/);
});

test("migration registers only settings and derives counters without rewriting saved documents", () => {
  assert.match(migration, /production_v1_documents[\s\S]*?kind='report'/);
  assert.doesNotMatch(migration, /UPDATE foliar_fertilizer\.production_v1_documents/);
  assert.match(migration, /current_database\(\) <> 'production'[\s\S]*?current_user <> 'foliar_fertilizer_owner'/);
  assert.match(migration, /document_type='material_issues'/);
});

// Behavioral tests: compile real modules, deny live DB access, mock SQL only.
const { createRequire } = await import('node:module');
const { runInNewContext } = await import('node:vm');
const { webcrypto, randomUUID, createHash } = await import('node:crypto');
const ts = createRequire(import.meta.url)('typescript');
const auth = {
  requireFactoryModule(user, key) {
    if (!user.modules.includes(key)) throw Error('ACCESS_DENIED');
  },
  requireFactoryRole() { throw Error('unexpected role check'); },
};
const noLiveDb = { getFactoryDatabasePool() { throw Error('unexpected live DB access'); } };
function loadModule(sourceText, imports = {}) {
  const compiled = ts.transpileModule(sourceText, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
    reportDiagnostics: true,
  });
  assert.equal(compiled.diagnostics?.filter(d => d.category === ts.DiagnosticCategory.Error).length ?? 0, 0);
  const exports = {};
  runInNewContext(compiled.outputText, {
    exports, require(id) {
      assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`);
      return imports[id];
    }, crypto: webcrypto, structuredClone, Date, JSON, Number, String, Object, Array, Set, Map, Error, Intl,
  });
  return exports;
}
const contract = loadModule(await readFile(new URL('../src/lib/document-number/contract.ts', import.meta.url), 'utf8'));
const domain = loadModule(await readFile(new URL('../src/features/production-flow/production-flow-domain.ts', import.meta.url), 'utf8'));
const numberService = loadModule(service, {
  'server-only': {}, 'node:crypto': { randomUUID },
  '../auth/access-repository.ts': noLiveDb,
  '../auth/auth-service.ts': auth,
  '../../lib/document-number/contract.ts': contract,
});
const { saveProduction } = loadModule(production, {
  'server-only': {}, 'node:crypto': { createHash }, './auth/access-repository.ts': noLiveDb,
  '../features/product-production-orders-v1/order-unit.ts': {},
  '../features/product-production-orders-v1/order-materials.ts': {},
  './auth/auth-service.ts': auth,
  './document-number/service.ts': numberService,
  './factory-masters.ts': { loadMasters() { throw Error('unexpected master access'); } },
  './production-pending-packing.ts': loadModule(await readFile(new URL('../src/server/production-pending-packing.ts', import.meta.url), 'utf8'), {'server-only': {}}),
  './production-rm-stock.ts': {},
  '../features/bom/bom-domain.ts': {},
  '../features/purchase-orders/po-domain.ts': { validDay: contract.validDocumentDate },
  '../features/production-flow/production-flow-domain.ts': domain,
});
const user = { id: '42', displayName: 'Tester', modules: ['production_reports'] };
const orderId = '11111111-1111-4111-8111-111111111111';
const reservationId = '22222222-2222-4222-8222-222222222222';
const day = '2026-11-28';
const docNo = 'RP-2611001';
const order = { id: orderId, date: day, documentNumber: 'PRD-2611001', sheet: {
  id: orderId, orderId, lines: [{ orderLineId: orderId, plannedQuantity: 75, plannedUnit: 'ตัน', ingredients: [{ materialId: 'RM', code: 'RM', name: 'Raw', unit: 'ตัน', quantity: 30, remarks: '' }] }],
} };
const reportInput = () => ({ ...domain.newProductionReport(order.sheet, orderId, docNo), reportDate: day, reservationId });
function database({ owner = user.id, expired = false, duplicate = false, failWrite = false, failConsume = false } = {}) {
  let report = null;
  let reservation = { id: reservationId, document_type: 'production_reports', reserved_by: owner, document_no: docNo, document_date: day, prefix: 'RP-', sequence: 1, expires_at: new Date('2099-01-01'), status: 'reserved', year_format: 'YY', sequence_digits: 3, warehouse_code: '' };
  let before;
  const calls = [];
  const client = {
    async query(sql, args = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      calls.push({ q, args });
      if (q === 'BEGIN') { before = structuredClone({ report, reservation }); return { rows: [] }; }
      if (q === 'ROLLBACK') { ({ report, reservation } = before); return { rows: [] }; }
      if (q === 'COMMIT' || q === 'SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)') return { rows: [] };
      if (q.startsWith('SELECT payload FROM foliar_fertilizer.production_v1_documents')) {
        assert.match(q, /WHERE kind=\$1/);
        return { rows: (args[0] === 'order' ? [order] : args[0] === 'report' && report ? [report] : []).map(payload => ({ payload: structuredClone(payload) })) };
      }
      if (q.startsWith('SELECT id,document_no,document_date::text') && q.includes('document_number_reservations')) {
        assert.match(q, /id=\$1 AND document_type=\$2 AND reserved_by=\$3 AND document_no=\$4 AND document_date=\$5 AND status='reserved' AND expires_at>clock_timestamp\(\) FOR UPDATE/);
        const matches = [reservation.id, reservation.document_type, reservation.reserved_by, reservation.document_no, reservation.document_date].every((value, i) => value === args[i]);
        return { rows: matches && !expired && reservation.status === 'reserved' ? [structuredClone(reservation)] : [] };
      }
      if (q.startsWith("SELECT 1 FROM foliar_fertilizer.production_v1_documents WHERE kind='report'")) {
        assert.match(q, /upper\(btrim\(document_no\)\)=\$1/);
        assert.equal(args[0], docNo);
        return { rows: duplicate ? [{ '?column?': 1 }] : [] };
      }
      if (q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')) {
        assert.match(q, /status='used'/); assert.match(q, /expires_at>clock_timestamp\(\)/);
        assert.equal(args[0], reservationId);
        if (failConsume) return { rows: [] };
        reservation.status = 'used'; reservation.used_document_id = args[1];
        return { rows: [{ id: reservationId }] };
      }
      if (q.startsWith('INSERT INTO foliar_fertilizer.production_v1_documents')) {
        assert.equal(args[1], 'report'); assert.equal(args[2], docNo);
        assert.equal(args[4], orderId); assert.equal(args[6], user.id);
        if (failWrite) throw Error('simulated write failure');
        report = JSON.parse(args[5]);
        assert.equal(report.id, args[0]);
        return { rows: [], rowCount: 1 };
      }
      throw Error(`Unexpected SQL: ${q}`);
    }, release() {},
  };
  return { connect: async () => client, calls, report: () => report, reservation: () => reservation };
}
const save = (db, row = reportInput()) => saveProduction(user, 'report', { action: 'save', row }, db.connect);
function assertNoWrite(db) {
  assert.equal(db.report(), null);
  assert.equal(db.reservation().status, 'reserved');
  assert.ok(!db.calls.some(({ q }) => q.startsWith('INSERT INTO')));
  assert.equal(db.calls.at(-1).q, 'ROLLBACK');
}
test('behavior: valid reservation is consumed before report insert and committed', async () => {
  const db = database(); const result = await save(db);
  assert.ok(result.saved); assert.equal(result.saved.documentNumber, docNo);
  assert.equal(db.reservation().status, 'used');
  assert.equal(db.reservation().used_document_id, result.saved.id);
  const consume = db.calls.findIndex(({ q }) => q.startsWith('UPDATE foliar_fertilizer.document_number_reservations'));
  const insert = db.calls.findIndex(({ q }) => q.startsWith('INSERT INTO'));
  assert.ok(consume >= 0 && insert > consume);
  assert.equal(db.calls.at(-1).q, 'COMMIT');
});
for (const [name, options, overrides] of [
  ['wrong owner', { owner: 'other' }, {}],
  ['expired reservation', { expired: true }, {}],
  ['wrong document number', {}, { documentNumber: 'RP-2611002' }],
  ['wrong date', {}, { reportDate: '2026-11-29' }],
  ['missing reservation', {}, { reservationId: undefined }],
  ['duplicate persisted number', { duplicate: true }, {}],
  ['expiry during consume', { failConsume: true }, {}],
]) {
  test(`behavior: rejects ${name} without writing a report`, async () => {
    const db = database(options);
    await assert.rejects(save(db, { ...reportInput(), ...overrides }), e => e instanceof numberService.DocumentNumberError && e.status === 409);
    assertNoWrite(db);
  });
}
test('behavior: failed insert rolls back consumed reservation', async () => {
  const db = database({ failWrite: true });
  await assert.rejects(save(db), /simulated write failure/);
  assert.equal(db.report(), null); assert.equal(db.reservation().status, 'reserved');
  assert.ok(db.calls.some(({ q }) => q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')));
  assert.equal(db.calls.at(-1).q, 'ROLLBACK');
});
test('behavior: editing a report preserves its number without consuming again', async () => {
  const db = database(); const initial = (await save(db)).saved;
  db.calls.length = 0;
  const edited = await save(db, { ...initial, note: 'edited', documentNumber: 'RP-2611999' });
  assert.equal(edited.saved.id, initial.id);
  assert.equal(edited.saved.documentNumber, docNo);
  assert.equal(db.report().documentNumber, docNo);
  assert.ok(!db.calls.some(({ q }) => q.includes('document_number_reservations')));
  assert.equal(db.calls.at(-1).q, 'COMMIT');
});
test('behavior: invalid domain data does not consume a reservation', async () => {
  const db = database(); const result = await save(db, { ...reportInput(), goodQuantity: 1000 });
  assert.ok(result.errors.goodQuantity); assert.equal(result.saved, undefined);
  assert.equal(db.reservation().status, 'reserved'); assert.equal(db.report(), null);
  assert.ok(!db.calls.some(({ q }) => q.includes('document_number_reservations') || q.startsWith('INSERT INTO')));
});

for (const [type, docNo, collisionSql] of [
  ['product_production_orders_v1', 'PRD-2611001', "production_v1_documents WHERE kind='order'"],
  ['production_receipts_v1', 'PRV-2611001', "production_v1_documents WHERE kind='receipt'"],
  ['raw_material_receiving', 'INB-2611001', 'warehouse_receipts WHERE upper'],
]) {
  test(`behavior: ${type} reservation is owned, typed and consumed against its backing table`, async () => {
    const calls = [];
    const owner = { ...user, modules: [type] };
    const row = { id: reservationId, document_type: type, reserved_by: user.id, document_no: docNo, document_date: day,
      prefix: docNo.slice(0, docNo.indexOf(String(day.slice(2,4))+day.slice(5,7))), sequence: 1,
      expires_at: new Date('2099-01-01'), status: 'reserved', year_format: 'YY', sequence_digits: 3, warehouse_code: '' };
    const client = { async query(sql, args = []) {
      const q = sql.replace(/\s+/g, ' ').trim(); calls.push({ q, args });
      if (q.startsWith('SELECT id,document_no,document_date::text')) {
        assert.equal(args[1], type); assert.equal(args[2], user.id); assert.equal(args[3], docNo); assert.equal(args[4], day);
        return { rows: [row] };
      }
      if (q.startsWith('SELECT 1 FROM foliar_fertilizer.')) {
        assert.ok(q.includes(collisionSql)); return { rows: [] };
      }
      if (q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')) {
        assert.equal(args[0], reservationId); return { rows: [{ id: reservationId }] };
      }
      throw Error(`Unexpected SQL: ${q}`);
    } };
    await numberService.consumeNumber(client, owner, type, { reservationId, documentNo: docNo, date: day, documentId: orderId });
    assert.equal(calls.length, 3);
    assert.ok(calls[0].q.includes("reserved_by=$3 AND document_no=$4 AND document_date=$5"));
    assert.ok(calls[2].q.includes("status='used'"));
  });
}
