import { readFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { randomUUID } from 'node:crypto';
import { isDeepStrictEqual } from 'node:util';
import assert from 'node:assert/strict';
import test from 'node:test';

const ts = createRequire(import.meta.url)('typescript');
const noLiveDb = { getFactoryDatabasePool() { throw Error('unexpected live database access'); } };
const auth = {
  requireFactoryModule(user, module) { if (!user.modules.includes(module)) throw Error('ACCESS_DENIED'); },
  requireFactoryRole() { throw Error('unexpected role check'); },
};
function compile(source, imports = {}) {
  const result = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
  assert.equal(result.diagnostics?.filter(item => item.category === ts.DiagnosticCategory.Error).length ?? 0, 0);
  const exports = {};
  runInNewContext(result.outputText, {
    exports,
    require(id) { assert.ok(Object.hasOwn(imports, id), `Unexpected import ${id}`); return imports[id]; },
    crypto: { randomUUID }, structuredClone, Date, JSON, Number, String, Object, Array, Set, Map, Error, Intl, Math, RegExp,
  });
  return exports;
}
async function source(path) { return readFile(resolve(path), 'utf8'); }
const contract = compile(await source('src/lib/document-number/contract.ts'));
const numberService = compile(await source('src/server/document-number/service.ts'), {
  'server-only': {}, 'node:crypto': { randomUUID }, '../auth/access-repository.ts': noLiveDb,
  '../auth/auth-service.ts': auth, '../../lib/document-number/contract.ts': contract,
});
const requisitionDomain = compile(await source('src/features/material-requisitions/material-requisition-domain.ts'));
const inboundNumbers = compile(await source('src/features/raw-material-receiving/document-number.ts'));
const receivingDomain = compile(await source('src/features/raw-material-receiving/receiving-domain.ts'), {
  './document-number': inboundNumbers,
});
const warehouse = compile(await source('src/server/warehouse-documents.ts'), {
  'server-only': {}, 'node:crypto': { randomUUID }, 'node:util': { isDeepStrictEqual },
  './auth/access-repository.ts': noLiveDb, './auth/auth-service.ts': auth,
  './document-number/service.ts': numberService,
  '../features/raw-material-receiving/document-number.ts': inboundNumbers,
  '../features/raw-material-receiving/receiving-domain.ts': receivingDomain,
  '../features/material-requisitions/material-requisition-domain.ts': requisitionDomain,
});
const user = { id: '42', displayName: 'Tester', modules: ['material_requisitions'], roles: [] };
const date = '2026-11-28';
const number = 'ST-2611001';
const reservationId = '22222222-2222-4222-8222-222222222222';
const document = (patch = {}) => ({
  ...requisitionDomain.blankRequisition(), location: 'Plant', date, doc_no: number,
  material_details: [{ ...requisitionDomain.newMaterial('row-1'), m_item_name: 'RM', m_size: 1, m_qty: 2, m_unit: 'kg' }],
  ...patch,
});

function database({ owner = user.id, expired = false, type = 'material_requisitions', numberOverride = number,
  dateOverride = date, collision = false, failInsert = false, initial = null, reservationExists = true } = {}) {
  let docs = initial ? [structuredClone(initial)] : [];
  let lastSequence = 0;
  let reservation = reservationExists ? { id: reservationId, document_type: type, reserved_by: owner, document_no: numberOverride,
    document_date: dateOverride, prefix: 'ST-', period_key: '202611', scope_key: '', sequence: 1,
    expires_at: expired ? new Date('2000-01-01T00:00:00Z') : new Date('2099-01-01T00:00:00Z'),
    status: 'reserved', year_format: 'YY', sequence_digits: 3, warehouse_code: '' } : null;
  let snapshot;
  const calls = [];
  const client = {
    async query(sql, args = []) {
      const q = sql.replace(/\s+/g, ' ').trim(); calls.push({ q, args });
      if (q === 'BEGIN') { snapshot = structuredClone({ docs, reservation, lastSequence }); return { rows: [] }; }
      if (q === 'ROLLBACK') { ({ docs, reservation, lastSequence } = snapshot); return { rows: [] }; }
      if (q === 'COMMIT' || q.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (q.startsWith('SELECT prefix,year_format,sequence_digits,use_warehouse_code')) return { rows: [{ prefix: 'ST-', year_format: 'YY', sequence_digits: 3, use_warehouse_code: false }] };
      if (q.startsWith('SELECT upper(code) AS code')) return { rows: [] };
      if (q.startsWith('SELECT last_seq FROM foliar_fertilizer.document_number_counters')) return { rows: lastSequence ? [{ last_seq: lastSequence }] : [] };
      if (q.startsWith('SELECT upper(btrim(document_no)) AS number FROM foliar_fertilizer.warehouse_requisitions'))
        return { rows: docs.map(row => ({ number: row.doc_no })) };
      if (q.startsWith('SELECT id,document_no,sequence,prefix,period_key,scope_key,warehouse_code,year_format,sequence_digits,status,expires_at>clock_timestamp() AS active'))
        return { rows: reservation?.document_type === args[0] ? [{ ...reservation, active: !expired }] : [] };
      if (q.startsWith('SELECT id,document_no,document_date::text,expires_at,warehouse_code FROM foliar_fertilizer.document_number_reservations'))
        return { rows: reservation?.document_type === args[0] && reservation.reserved_by === args[1] && !expired ? [{ ...reservation }] : [] };
      if (q.startsWith('INSERT INTO foliar_fertilizer.document_number_counters')) { lastSequence = Math.max(lastSequence, args[2]); return { rows: [], rowCount: 1 }; }
      if (q.startsWith('INSERT INTO foliar_fertilizer.document_number_reservations')) {
        reservation = { ...reservation, id: args[0], document_type: args[1], period_key: args[2], prefix: args[3],
          document_no: args[4], document_date: args[5], sequence: args[6], reserved_by: args[7], status: 'reserved',
          expires_at: new Date('2099-01-01T00:00:00Z'), year_format: args[8], sequence_digits: args[9], warehouse_code: args[10] };
        return { rows: [{ ...reservation }] };
      }
      if (q.startsWith('SELECT payload FROM foliar_fertilizer.warehouse_requisitions WHERE lower(document_no)'))
        return { rows: docs.filter(row => !row.deleted_at && row.id !== args[1] && row.doc_no.toLowerCase() === String(args[0]).toLowerCase()).map(payload => ({ payload })) };
      if (q.startsWith('SELECT payload FROM foliar_fertilizer.warehouse_requisitions')) {
        const found = docs.find(row => row.id === args[0] && !row.deleted_at);
        return { rows: found ? [{ payload: structuredClone(found) }] : [] };
      }
      if (q.startsWith('SELECT id,document_no,document_date::text,prefix,sequence,expires_at,status,year_format,sequence_digits,warehouse_code FROM foliar_fertilizer.document_number_reservations')) {
        const values = [reservation.id, reservation.document_type, reservation.reserved_by, reservation.document_no, reservation.document_date];
        return { rows: values.every((value, i) => value === args[i]) && !expired && reservation.status === 'reserved' ? [{ ...reservation }] : [] };
      }
      if (q.startsWith('SELECT 1 FROM foliar_fertilizer.warehouse_requisitions WHERE upper(btrim(document_no))'))
        return { rows: collision || docs.some(row => row.doc_no.toUpperCase() === args[0].toUpperCase()) ? [{ '?column?': 1 }] : [] };
      if (q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')) {
        reservation.status = 'used'; reservation.used_document_id = args[1]; return { rows: [{ id: reservationId }] };
      }
      if (q.startsWith('INSERT INTO foliar_fertilizer.warehouse_requisitions')) {
        if (failInsert) throw Error('simulated insert failure');
        const row = JSON.parse(args[2]); docs = [...docs.filter(existing => existing.id !== args[0]), row]; return { rows: [] };
      }
      throw Error(`Unexpected SQL: ${q}`);
    }, release() {},
  };
  return { client, connect: async () => client, calls, docs: () => docs, reservation: () => reservation, counter: () => lastSequence };
}

async function createSaved(db, doc = document(), id = reservationId) {
  return warehouse.writeRequisition(user, { action: 'save', document: doc, numberReservationId: id }, db.connect);
}

test('behavior: generate a monthly ST number and consume the owned reservation before insert, then commit', async () => {
  const db = database({ reservationExists: false });
  const state = await numberService.readNumberState(user, 'material_requisitions', date, undefined, db.client);
  assert.equal(state.preview.documentNo, number);
  const reservation = await numberService.reserveNumber(user, 'material_requisitions', { date, prefix: 'ST-', expected: number }, db.connect);
  assert.equal(reservation.documentNo, number);
  assert.equal(db.counter(), 1);
  const counterWrite = db.calls.find(({ q }) => q.startsWith('INSERT INTO foliar_fertilizer.document_number_counters'));
  assert.equal(counterWrite.args[0], 'material_requisitions');
  const saved = await createSaved(db, document(), reservation.id);
  assert.equal(saved.doc_no, number);
  const consume = db.calls.findIndex(({ q }) => q.startsWith('UPDATE foliar_fertilizer.document_number_reservations'));
  const insert = db.calls.findIndex(({ q }) => q.startsWith('INSERT INTO foliar_fertilizer.warehouse_requisitions'));
  assert.ok(consume >= 0 && insert > consume);
  assert.equal(db.calls.at(-1).q, 'COMMIT');
});

for (const [label, options, draftPatch] of [
  ['missing reservation', {}, {}],
  ['wrong owner', { owner: 'other' }, {}],
  ['expired reservation', { expired: true }, {}],
  ['wrong document type', { type: 'production_reports' }, {}],
  ['wrong document number', { numberOverride: 'ST-2611002' }, {}],
  ['wrong date', { dateOverride: '2026-11-29' }, {}],
  ['duplicate historical number', { collision: true }, {}],
]) {
  test(`behavior: rejects ${label} and rolls back without inserting`, async () => {
    const db = database(options);
    const id = label === 'missing reservation' ? null : reservationId;
    const input = label === 'wrong document number' ? document({ doc_no: number }) : document(draftPatch);
    await assert.rejects(createSaved(db, input, id), error => error instanceof numberService.DocumentNumberError && error.status === 409);
    assert.equal(db.docs().length, 0);
    assert.equal(db.calls.at(-1).q, 'ROLLBACK');
    assert.ok(!db.calls.some(({ q }) => q.startsWith('INSERT INTO foliar_fertilizer.warehouse_requisitions')));
  });
}

test('behavior: failed insert rolls back the consumed reservation and counter state', async () => {
  const db = database({ failInsert: true });
  await assert.rejects(createSaved(db), /simulated insert failure/);
  assert.equal(db.reservation().status, 'reserved');
  assert.equal(db.docs().length, 0);
  assert.ok(db.calls.some(({ q }) => q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')));
  assert.equal(db.calls.at(-1).q, 'ROLLBACK');
});

test('behavior: editing preserves the original number and rejects a changed number without consuming again', async () => {
  const previous = { ...document(), id: '11111111-1111-4111-8111-111111111111', createdAt: '2026-11-28T00:00:00.000Z', updatedAt: '2026-11-28T00:00:00.000Z' };
  const db = database({ initial: previous });
  const edited = await warehouse.writeRequisition(user, { action: 'save', document: { ...previous, location: 'Other' }, version: previous.updatedAt }, db.connect);
  assert.equal(edited.doc_no, previous.doc_no);
  assert.ok(!db.calls.some(({ q }) => q.startsWith('UPDATE foliar_fertilizer.document_number_reservations')));
  const changed = database({ initial: previous });
  await assert.rejects(warehouse.writeRequisition(user, { action: 'save', document: { ...previous, doc_no: 'ST-2611002' }, version: previous.updatedAt }, changed.connect), error => error.status === 409);
  assert.equal(changed.docs()[0].doc_no, previous.doc_no);
  assert.equal(changed.calls.at(-1).q, 'ROLLBACK');
});

test('behavior: archived document numbers remain unavailable', async () => {
  const archived = { ...document(), id: '11111111-1111-4111-8111-111111111111', deleted_at: '2026-11-29T00:00:00.000Z' };
  const db = database({ initial: archived, reservationExists: true });
  await assert.rejects(createSaved(db), error => error instanceof numberService.DocumentNumberError && error.status === 409);
  assert.equal(db.calls.at(-1).q, 'ROLLBACK');
  assert.equal(db.docs().length, 1);
});

test('behavior: missing module permission is rejected before database access', async () => {
  const db = database();
  await assert.rejects(warehouse.writeRequisition({ ...user, modules: [] }, { action: 'save', document: document(), numberReservationId: reservationId }, db.connect), /ACCESS_DENIED/);
  assert.equal(db.calls.length, 0);
});

test('migration 0027 prerequisites exclude 0026 while retaining shared 0024/0025 settings and integrity guards', async () => {
  const [runner, migration] = await Promise.all([
    source('scripts/migrate-material-requisition-document-numbers.mjs'),
    source('migrations/0027_material_requisition_document_numbers.up.sql'),
  ]);
  for (const [type, prefix] of [
    ['product_production_orders_v1', 'PRD-'],
    ['raw_material_receiving', 'INB-'],
    ['production_receipts_v1', 'PRV-'],
  ]) {
    assert.equal(runner.includes(`["${type}","${prefix}"]`), false, `${type} must not gate 0027 in the runner`);
    assert.equal(migration.includes(`document_type='${type}'`), false, `${type} must not gate 0027 in SQL`);
  }
  for (const [type, prefix] of [
    ['production_reports', 'RP-'],
    ['sample_submissions', 'SS-'],
    ['qc_organic_fertilizer', 'QC-OF-'],
  ]) {
    assert.ok(runner.includes(`["${type}","${prefix}"]`), `${type} remains a shared-schema prerequisite`);
    assert.ok(migration.includes(`document_type='${type}'`), `${type} remains an SQL prerequisite`);
  }
  assert.ok(runner.includes('active_central_reservations'));
  assert.ok(runner.includes('central_counters'));
  assert.ok(runner.includes('duplicate_groups'));
  assert.ok(migration.includes('GROUP BY lower(btrim(document_no)) HAVING count(*)>1'));
  assert.ok(migration.includes('INSERT INTO foliar_fertilizer.document_number_counters'));
  assert.ok(migration.includes('CREATE UNIQUE INDEX warehouse_requisition_number_all'));
});

test('Migration 0026 remains independent and can merge counters after 0027/0028', async () => {
  const [runner, migration] = await Promise.all([
    source('scripts/migrate-prd-inb-production-receipt-document-numbers.mjs'),
    source('migrations/0026_prd_inb_production_receipt_document_numbers.up.sql'),
  ]);
  for (const type of [
    'material_requisitions',
    'fertilizer_powder_mixing',
    'production_quality',
    'packaging_report',
    'packing_summary',
  ]) {
    assert.equal(runner.includes(`'${type}'`), false, `${type} must not become a 0026 runner prerequisite`);
    assert.equal(migration.includes(`'${type}'`), false, `${type} must not become a 0026 SQL dependency`);
  }
  assert.ok(migration.includes('ON CONFLICT(document_type,period_key,scope_key) DO UPDATE'));
  assert.ok(migration.includes('greatest(document_number_counters.last_seq,EXCLUDED.last_seq)'));
});
