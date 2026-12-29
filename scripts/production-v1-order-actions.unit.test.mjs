import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { resolve } from 'node:path';
import { runInNewContext } from 'node:vm';
import { webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';

// Exercise the actual server module, substituting only external dependency/DB boundaries.
const requireLocal = createRequire(import.meta.url);
const ts = requireLocal('typescript');
const source = readFileSync(resolve(process.env.NAN_ORDER_SERVER_SOURCE || 'src/server/production-v1.ts'), 'utf8');
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }, reportDiagnostics: true });
assert.equal(compiled.diagnostics?.filter((item) => item.category === ts.DiagnosticCategory.Error).length ?? 0, 0);
const authUser = { id: '42', displayName: 'Tester', modules: ['product_production_orders_v1', 'production_reports', 'production_receipts_v1'] };
const orderId = '11111111-1111-4111-8111-111111111111';
const createdAt = '2026-11-28T00:00:00.000Z';
const formulaId = 'formula-original';
const fixture = () => ({
  id: orderId, documentNumber: 'PRD-2611002', date: '2026-11-28', location: 'Plant', formulaId, amount: '75', note: '', mixingReference: '', createdAt,
  rows: [{ id: 'row-1', date: '', lineT1Qty: '', lineT1Lot: '', lineT2Qty: '', lineT2Lot: '', lineT4Qty: '', lineT4Lot: '', shift: '', producer: '' }],
  signers: { preparedBy: '', qaOfficer: '', productionOfficer: '', manager: '' },
  sheet: { id: orderId, orderId, orderNumber: 'PRD-2611002', orderDate: '2026-11-28', issuedAt: createdAt, issuedBy: 'Original', lines: [{ orderLineId: orderId, inventoryItemId: '', productCode: 'FG', productName: 'Original product', lot: '', plannedQuantity: 75, plannedUnit: 'ตัน', formulaId, formulaCode: 'F', formulaName: 'Original formula', formulaVersion: '1', batchSize: 1, batchUnit: 'ตัน', batchCount: 75, ingredients: [{ materialId: 'RM', code: 'RM', name: 'Raw', unit: 'ตัน', quantity: 30, remarks: '' }], packaging: [] }] },
});
const bom = { masters: [{ id: 'fg', code: 'NEW-FG', name: 'New product', usageType: 'ผลิต' }, { id: 'rm', code: 'RM', name: 'Raw', usageType: 'ใช้' }], formulas: [{ id: 'formula-new', masterId: 'fg', status: 'ACTIVE', unit: 'ตัน', code: 'NEW', name: 'New formula', version: '2', batchSize: 1, ingredients: [{ materialId: 'rm', quantity: 0.25, unit: 'ตัน', remarks: '' }], packaging: [] }] };
const loadPure = (path, modules = {}) => {
  const pure = {};
  runInNewContext(ts.transpileModule(readFileSync(resolve(path), 'utf8'), { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText, { exports: pure, crypto: webcrypto, require: (id) => modules[id] });
  return pure;
};
const deps = {
  'node:crypto': requireLocal('node:crypto'),
  '../features/product-production-orders-v1/order-unit.ts': loadPure('src/features/product-production-orders-v1/order-unit.ts'),
  'server-only': {},
  './auth/access-repository.ts': { getFactoryDatabasePool: () => { throw Error('unexpected live DB access'); } },
  './auth/auth-service.ts': { requireFactoryModule: (user, key) => { if (!user.modules.includes(key)) throw Error('ACCESS_DENIED'); } },
  './production-pending-packing.ts': loadPure('src/server/production-pending-packing.ts', { 'server-only': {} }),
  './factory-masters.ts': { loadMasters: async () => ({ rows: [] }) },
  '../features/product-production-orders-v1/order-materials.ts': loadPure('src/features/product-production-orders-v1/order-materials.ts'),
  '../features/bom/bom-domain.ts': loadPure('src/features/bom/bom-domain.ts'),
  '../features/purchase-orders/po-domain.ts': { validDay: (date) => /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date },
  '../features/production-flow/production-flow-domain.ts': {},
  './document-number/service.ts': { consumeNumber: async () => { throw Error('unexpected document-number consume in order action test'); }, DocumentNumberError: class DocumentNumberError extends Error {} },
};
const bioTotals = loadPure('src/features/stock_products_bio/stock_products_bio_totals.ts', { './stock_products_bio_domain.ts': { ITEM_FIELDS: [], SUMMARY_FIELDS: [], STOCK_SHEET: '' } });
deps['./production-rm-stock.ts'] = loadPure('src/server/production-rm-stock.ts', {
  'server-only': {}, '../features/product-production-orders-v1/order-materials.ts': deps['../features/product-production-orders-v1/order-materials.ts'],
  '../features/stock_products_bio/stock_products_bio_totals.ts': bioTotals,
  '../features/stock_rm_ff/stock_rm_ff_domain.ts': loadPure('src/features/stock_rm_ff/stock_rm_ff_domain.ts'),
});
const exports = {};
runInNewContext(compiled.outputText, { exports, require: (id) => { assert.ok(Object.hasOwn(deps, id), `Unexpected import ${id}`); return deps[id]; }, crypto: webcrypto, Date, JSON, Number, String, Object, Array, Set, Error }, { filename: 'production-v1.compiled.cjs' });
const { saveProduction, readProduction } = exports;

function database({ linked = false, remainingReceipt = false, missing = false, failWrite = false, stock = [] } = {}) {
  let record = missing ? null : fixture();
  let savedBefore, stockBefore;
  const calls = [];
  const client = {
    async query(sql, args = []) {
      const q = sql.replace(/\s+/g, ' ').trim();
      calls.push({ q, args });
      if (q === 'BEGIN' || q === 'BEGIN READ ONLY') { savedBefore = structuredClone(record); stockBefore = structuredClone(stock); return { rows: [] }; }
      if (q === 'ROLLBACK') { record = savedBefore; stock.splice(0, stock.length, ...stockBefore); return { rows: [] }; }
      if (q.startsWith("SELECT id, code_new") && q.includes("production_pending_packing_items")) return {rows: []};
      if (q.startsWith("INSERT INTO foliar_fertilizer.production_pending_packing_items")) {
        assert.equal(args[0],null);
        assert.equal(args[1],"NEW-FG");
        return {rows:[{id:"packing-item",code_new:null,code_old:args[1]}]};
      }
      if (q.startsWith("INSERT INTO foliar_fertilizer.production_pending_packing_movements")) {
        assert.equal(args[0],"packing-item");
        assert.equal(args[2],"RECEIVED");
        return {rows:[{id:"packing-move",item_id:args[0]}]};
      }
      if (q.startsWith("INSERT INTO foliar_fertilizer.production_pending_packing_history")) {
        assert.equal(args[0],"packing-move");
        assert.equal(args[4],authUser.id);
        return {rows:[]};
      }
      if (q.includes("FROM running_balances")) return {rows:[]};
      if (q.includes('FROM foliar_fertilizer.production_pending_packing_movements')) {
        if (args.length === 2) assert.equal(args[1], orderId);
        if (q.startsWith('SELECT EXISTS')) return { rows: [{linked: remainingReceipt}] };
        assert.match(q, /FOR UPDATE/);
        return {rows: []};
      }
      if (q === 'COMMIT' || q.includes('pg_advisory_xact_lock')) return { rows: [] };
      if (q.includes("source_group_code = 'stock_rm_ff_month'")) {
        assert.match(q, /d\.status = 'CONFIRMED'.*FOR UPDATE OF l/); assert.equal(args[0], '2026-11-01');
        return { rows: structuredClone(stock) };
      }
      if (q.startsWith('UPDATE foliar_fertilizer.r_stock_document_lines')) {
        stock.find((line) => line.id === args[0]).data = JSON.parse(args[1]); return { rowCount: 1, rows: [] };
      }
      if (q.includes("WHERE r.id=$1") && q.includes("FOR UPDATE")) {
        assert.equal(args[1], authUser.id); assert.equal(args[2], '26'); assert.equal(args[3], '11');
        return { rows: [{ doc_no: 'PRD-2611003' }] };
      }
      if (q.startsWith('INSERT INTO foliar_fertilizer.production_v1_documents')) {
        assert.equal(args[1], 'order'); assert.equal(args[2], 'PRD-2611003');
        record = JSON.parse(args[5]); return { rowCount: 1, rows: [] };
      }
      if (q.startsWith('UPDATE foliar_fertilizer.production_order_doc_no_reservations')) {
        assert.match(q, /status='used'/); return { rowCount: 1, rows: [] };
      }
      if (q.includes('WHERE id=$1') && q.includes('FOR UPDATE')) {
        assert.match(q, /kind='order' AND NOT \(payload \? 'deletedAt'\)/);
        return { rows: record && !record.deletedAt && args[0] === record.id ? [{ payload: structuredClone(record) }] : [] };
      }
      if (q.includes('AS linked')) { assert.match(q, /order_id=\$1 AND kind IN \('report','receipt'\)/); assert.equal(args[0], orderId); return { rows: [{ linked }] }; }
      if (q.startsWith('UPDATE foliar_fertilizer.production_v1_documents')) {
        assert.match(q, /WHERE id=\$1 AND kind='order' AND NOT \(payload \? 'deletedAt'\)/);
        assert.equal(args[0], orderId); assert.equal(args[3], authUser.id);
        if (failWrite) return { rowCount: 0, rows: [] };
        record = JSON.parse(args[2]); return { rowCount: 1, rows: [] };
      }
      if (q.startsWith('SELECT payload FROM foliar_fertilizer.production_bom')) return { rows: [{ payload: structuredClone(bom) }] };
      if (q.includes('WHERE kind=$1 ORDER BY') || q.includes('WHERE kind=$1 AND')) {
        assert.match(q, /kind <> 'order' OR NOT \(payload \? 'deletedAt'\)/);
        return { rows: args[0] === 'order' && record && !record.deletedAt ? [{ payload: structuredClone(record) }] : [] };
      }
      if (q.startsWith('WITH reusable')) {
        // Verify allocator retains the soft-deleted document in its number history.
        assert.doesNotMatch(q, /deletedAt/); assert.match(q, /production_v1_documents/);
        return { rows: [{ seq: '3', reused: false }] };
      }
      throw Error(`Unexpected SQL in test: ${q}`);
    },
    release() {},
  };
  return { connect: async () => client, record: () => record, calls };
}
const edit = (row, revision = createdAt) => ({ action: 'edit', id: orderId, expectedRevision: revision, row });
const remove = (revision = createdAt) => ({ action: 'delete', id: orderId, expectedRevision: revision });

test('edit keeps number, id and original formula snapshot; no new reservation', async () => {
  const db = database();
  const result = await saveProduction(authUser, 'order', edit({ ...fixture(), note: 'changed', date: '2026-11-29' }), db.connect);
  assert.equal(result.id, orderId); assert.equal(result.documentNumber, 'PRD-2611002'); assert.equal(result.createdAt, createdAt);
  assert.equal(result.sheet.orderDate, '2026-11-29'); assert.equal(result.sheet.issuedAt, createdAt);
  assert.equal(result.sheet.lines[0].formulaVersion, '1'); assert.equal(result.sheet.lines[0].ingredients[0].quantity, 30);
  assert.equal(result.note, 'changed'); assert.ok(result.revision); assert.equal(db.record().note, 'changed');
  assert.ok(db.calls.some(({ q }) => q.includes('pg_advisory_xact_lock')));
  assert.ok(!db.calls.some(({ q }) => q.includes('doc_no_reservations') || q.includes('production_bom')));
  assert.equal(db.calls.at(-1).q, 'COMMIT');
});

test('quantity change scales existing material and batch quantities without loading live BOM', async () => {
  const db = database();
  const result = await saveProduction(authUser, 'order', edit({ ...fixture(), amount: '150' }), db.connect);
  const line = result.sheet.lines[0];
  assert.equal(line.plannedQuantity, 150); assert.equal(line.batchCount, 150); assert.equal(line.ingredients[0].quantity, 60);
  assert.ok(!db.calls.some(({ q }) => q.includes('production_bom')));
});

test('selecting a different active formula updates snapshot but not PRD or original creation date', async () => {
  const db = database();
  const result = await saveProduction(authUser, 'order', edit({ ...fixture(), formulaId: 'formula-new', amount: '80' }), db.connect);
  assert.equal(result.id, orderId); assert.equal(result.documentNumber, 'PRD-2611002'); assert.equal(result.createdAt, createdAt);
  assert.equal(result.sheet.lines[0].formulaId, 'formula-new'); assert.equal(result.sheet.lines[0].ingredients[0].quantity, 20);
  assert.ok(!db.calls.some(({ q }) => q.includes('doc_no_reservations')));
});

test('the amount multiplies the BOM formula and the planned output follows its base quantity', async () => {
  const [formula] = bom.formulas;
  const original = { ...formula };
  try {
    for (const [unit, plannedUnit] of [['L', 'ลิตร'], ['กิโลกรัม', 'กิโลกรัม'], ['ซอง', 'ซอง']]) for (const amount of [1, 2, 0.5]) {
      Object.assign(formula, { unit, batchSize: 1000 });
      const result = await saveProduction(authUser, 'order', edit({ ...fixture(), formulaId: 'formula-new', amount: String(amount) }), database().connect);
      const [line] = result.sheet.lines;
      assert.equal(line.plannedUnit, plannedUnit); assert.equal(line.plannedQuantity, amount * 1000); assert.equal(line.batchCount, amount);
      assert.equal(line.ingredients[0].quantity, formula.ingredients[0].quantity * amount);
    }
    // Changing the amount of a saved order keeps its output in step.
    const db = database();
    const saved = await saveProduction(authUser, 'order', edit({ ...fixture(), formulaId: 'formula-new', amount: '1' }), db.connect);
    const again = await saveProduction(authUser, 'order', edit({ ...saved, amount: '3' }, saved.revision), db.connect);
    assert.equal(again.sheet.lines[0].plannedQuantity, 3000); assert.equal(again.sheet.lines[0].ingredients[0].quantity, 0.75);
    formula.unit = ' ';
    await assert.rejects(saveProduction(authUser, 'order', edit({ ...fixture(), formulaId: 'formula-new' }), database().connect), (e) => e.status === 400 && /หน่วย/.test(e.message));
  } finally { Object.assign(formula, original); }
});

test('order can change, add and remove materials without touching the BOM', async () => {
  const known = fixture().sheet.lines[0].ingredients[0];
  const row = (patch) => ({ materialId: known.materialId, code: 'HACK', name: 'HACK', unit: 'กรัม', quantity: 12.5, ...patch });
  const water = row({ materialId: 'manual:1', code: '', name: 'น้ำ', unit: 'ลิตร', quantity: 0.00006 });
  const send = (materials, db = database()) => saveProduction(authUser, 'order', edit({ ...fixture(), materials }), db.connect);
  const [changed, added] = (await send([row({}), water])).sheet.lines[0].ingredients;
  assert.equal(changed.code, known.code); assert.equal(changed.name, known.name);
  assert.equal(changed.quantity, 12.5); assert.equal(changed.unit, 'กรัม');
  assert.equal(added.name, 'น้ำ'); assert.equal(added.quantity, 0.00006); assert.equal(added.unit, 'ลิตร');
  assert.deepEqual((await send([water])).sheet.lines[0].ingredients.map((item) => item.name), ['น้ำ']);
  const created = await saveProduction(authUser, 'order', { action: 'save', row: { ...fixture(), formulaId: 'formula-new', reservationId: '22222222-2222-4222-8222-222222222222', materials: [water] } }, database().connect);
  assert.equal(created.sheet.lines[0].ingredients[0].name, 'น้ำ');
  for (const bad of [[], [row({ quantity: 0 })], [row({ quantity: '5' })], [row({ unit: '' })], [water, water], [{ ...water, name: '' }]])
    await assert.rejects(send(bad), (e) => e.status === 400);
});

test('BOM still opens with its other stock sources when the pending-packing table is missing', async () => {
  const user = { ...authUser, modules: [...authUser.modules, 'bom'] };
  const read = async (missing) => {
    const db = database();
    let asked = 0;
    const data = await readProduction(user, 'bom', async () => {
      const client = await db.connect();
      return { ...client, query: async (sql, args) => {
        if (sql.includes('to_regclass')) return { rows: [{ missing }] };
        if (sql.includes('m_stock_raw_material_codes')) return { rows: [{ code: 'RM1', name: 'Raw 1', category_code: '', category_name: '' }] };
        if (sql.includes('production_pending_packing_items')) { asked++; return { rows: [{ id: 'u1', code: '1001', name: 'น้ำรอบรรจุ', unit: 'กก.' }] }; }
        if (sql.includes('r_stock_document_lines')) return { rows: [] };
        return client.query(sql, args);
      } };
    });
    return { asked, sources: Array.from(data.ingredientOptions, (item) => item.source), masters: data.masterOptions.length };
  };
  assert.deepEqual(await read(true), { asked: 0, sources: ['raw_material_code'], masters: 0 });
  assert.deepEqual(await read(false), { asked: 2, sources: ['raw_material_code', 'pending_packing'], masters: 1 });
});

test('formula packaging is taken from stock and reaches the order; RM codes are refused as packaging', async () => {
  const user = { ...authUser, modules: [...authUser.modules, 'bom'] };
  let stored = structuredClone({ ...bom, formulas: bom.formulas.map((item) => ({ ...item, history: [] })) });
  const db = database({ stock: [{ id: '7', code: '1001', data: { summary: { closing_weight: '5' }, daily: [] } }] });
  const connect = async () => {
    const client = await db.connect();
    return { ...client, query: async (sql, args) => {
      if (sql.includes('m_stock_raw_material_codes')) return { rows: [{ code: 'RM1', name: 'Raw 1', category_code: '', category_name: '' }] };
      if (sql.includes("'stock_customer_materials:'")) return { rows: [{ code: 'C1', name: 'ฉลากลูกค้า', unit: 'ดวง', category: '', customer: '' }] };
      if (sql.includes("'stock_remaining_materials_ff'")) return { rows: [{ code: 'P1', name: 'ขวด 1 ลิตร', unit: 'ใบ', category: '' }] };
      if (sql.includes('to_regclass')) return { rows: [{ missing: false }] };
      if (sql.includes('production_pending_packing_items') && sql.includes('WHERE is_active')) return { rows: [{ id: 'u1', code: '1001', name: 'น้ำรอบรรจุ', unit: 'กก.' }] };
      if (sql.startsWith('SELECT payload FROM foliar_fertilizer.production_bom')) return { rows: [{ payload: structuredClone(stored) }] };
      if (sql.startsWith('INSERT INTO foliar_fertilizer.production_bom')) { stored = JSON.parse(args[0]); return { rows: [] }; }
      return client.query(sql, args);
    } };
  };
  const hash = (code, name) => requireLocal('node:crypto').createHash('sha256').update(JSON.stringify([code, name])).digest('hex').slice(0, 16);
  const pack = (materialId) => ({ materialId, quantity: 2, unit: 'ใบ', remarks: '', materialName: 'HACK' });
  const row = (packaging, ingredients = []) => ({ id: '', masterId: 'fg', code: 'F', name: 'F', version: 'V9', status: 'ACTIVE', unit: 'ลิตร', effectiveDate: '', notes: '', batchSize: 10, ingredients: [{ materialId: 'rm', quantity: 1, unit: 'ลิตร', remarks: '' }, ...ingredients], packaging });
  const save = (packaging, ingredients) => saveProduction(user, 'bom', { action: 'formula', row: row(packaging, ingredients) }, connect);
  await assert.rejects(save([pack('rm-code:RM1')]), (e) => e.status === 400 && /บรรจุภัณฑ์/.test(e.message));
  const { savedId } = await save([pack('rem-mat:' + hash('P1', 'ขวด 1 ลิตร')), pack('cust-mat:' + hash('C1', 'ฉลากลูกค้า')), pack('pend-pack:u1')], [{ ...pack('pend-pack:u1'), unit: 'กก.' }]);
  const saved = stored.formulas.find((item) => item.id === savedId);
  assert.equal(saved.packaging.map((item) => `${item.materialCode} ${item.materialName}`).join(), 'P1 ขวด 1 ลิตร,C1 ฉลากลูกค้า,1001 น้ำรอบรรจุ');
  const order = await saveProduction(user, 'order', edit({ ...fixture(), formulaId: savedId, amount: '50' }), connect);
  assert.equal(order.sheet.lines[0].packaging.map((item) => `${item.name} ${item.quantity}`).join(), 'ขวด 1 ลิตร 100,ฉลากลูกค้า 100,น้ำรอบรรจุ 100');
  // A pending-packing product with the same code as a raw material must not take that raw material's stock.
  assert.equal(order.stockPostings.length, 0);
  assert.equal(order.stockSkipped.some((item) => item.name === 'น้ำรอบรรจุ'), true);
});

test('saving an order issues only its raw materials; edit and delete give them back', async () => {
  const cell = (closing) => ({ no: 1, item_name: null, source_row: 5, year_months: [], daily: [], summary: { closing_weight: closing, closing_value: '9', issued_weight: '0', total_issued_for_production: '', total_issued_weight: '0' } });
  const stock = [{ id: '7', code: '1001', data: cell('10.3') }, { id: '8', code: '1002', data: cell('5') }];
  const db = database({ stock });
  const order = fixture();
  const line = order.sheet.lines[0];
  line.ingredients = [
    { materialId: 'rm-code:RM-1001', code: 'RM-1001', name: 'A', unit: 'กก.', quantity: 0.1, remarks: '' },
    { materialId: 'manual:w', code: '', name: 'น้ำ', unit: 'ลิตร', quantity: 9, remarks: '' },
    { materialId: 'rm-code:RM-9', code: 'RM-9', name: 'B', unit: 'กรัม', quantity: 9, remarks: '' },
    { materialId: 'rm-code:RM-1002', code: 'RM-1002', name: 'C', unit: 'ลิตร', quantity: 1, remarks: '' },
  ];
  line.packaging = [{ materialId: 'rem-mat:1', code: '1002', name: 'ขวด', unit: 'กก.', quantity: 1, remarks: '' }];
  Object.assign(db.record(), order);
  const send = (materials, revision) => saveProduction(authUser, 'order', edit({ ...order, materials }, revision), db.connect);
  const rows = (quantity, unit = 'กก.') => line.ingredients.map((item, index) => index ? item : { ...item, quantity, unit });

  const first = await send(rows(300, 'กรัม'));
  assert.equal(stock[0].data.summary.closing_weight, '10'); assert.equal(stock[0].data.summary.total_issued_for_production, '0.3');
  assert.equal(stock[0].data.daily[0].date, '2026-11-28'); assert.equal(stock[0].data.daily[0].values.issued_for_production, '0.3');
  assert.equal(stock[0].data.source_row, 5); assert.equal(stock[0].data.summary.closing_value, '9');
  assert.equal(stock[1].data.summary.closing_weight, '5');
  assert.equal(first.stockSkipped.map((item) => item.name).join(), 'น้ำ,C,B');
  const second = await send(rows(4), first.revision);
  assert.equal(stock[0].data.summary.closing_weight, '6.3');
  // The whole balance is available again because the order's own issue is returned first.
  const third = await send(rows(10.3), second.revision);
  assert.equal(stock[0].data.summary.closing_weight, '0');
  assert.equal(third.stockShort.length, 0);
  // A shortage warns but still saves, and deleting restores the balance from below zero.
  const fourth = await send(rows(10.4), third.revision);
  assert.equal(fourth.stockShort.join(), 'A ต้องใช้ 10.4 กก. คงเหลือ 10.3 กก.');
  assert.equal(stock[0].data.summary.closing_weight, '-0.1'); assert.equal(db.record().revision, fourth.revision);
  await saveProduction(authUser, 'order', remove(fourth.revision), db.connect);
  assert.equal(stock[0].data.summary.closing_weight, '10.3'); assert.equal(stock[0].data.summary.issued_weight, '0');
  assert.equal(db.record().stockPostings.length, 0);

  // After an Excel import the old line is gone, so nothing is given back to the new one.
  const imported = [{ id: '7', code: '1001', data: cell('10') }];
  const again = database({ stock: imported });
  Object.assign(again.record(), order);
  const saved = await saveProduction(authUser, 'order', edit({ ...order, materials: rows(1) }), again.connect);
  imported.splice(0, 1, { id: '70', code: '1001', data: cell('50') });
  await saveProduction(authUser, 'order', remove(saved.revision), again.connect);
  assert.equal(imported[0].data.summary.closing_weight, '50');
});

test('form rows rescale with the output and keep added materials when the formula changes', () => {
  const m = loadPure('src/features/product-production-orders-v1/order-materials.ts', { './order-unit.ts': deps['../features/product-production-orders-v1/order-unit.ts'] });
  const formula = { unit: 'ลิตร', batchSize: 1000, ingredients: [{ materialId: 'rm', quantity: 0.792, unit: 'กิโลกรัม' }] };
  const [first] = m.materialsFromFormula(formula, [{ id: 'rm', code: '1403', name: '0-40-54' }]);
  assert.equal(m.materialQuantity(first, 1), 0.792); assert.equal(m.materialQuantity(first, 5000), 3960);
  assert.equal(m.materialQuantity(m.materialsFromOrder([{ materialId: 'rm', quantity: 6 }], 2)[0], 3), 9);
  const typed = m.enterQuantity(m.manualMaterial('x'), '0.3', 3);
  assert.equal(m.materialQuantity(typed, 9), 0.9);
  assert.equal(m.enterQuantity(typed, '', 3).perUnit, null);
  assert.equal(m.replaceFormulaRows([first, typed], [{ ...first, id: 'rm2' }]).slice(0, 2).map((row) => row.id).join(), 'rm2,manual:x');
  const blank = m.padMaterials([]);
  assert.equal(blank.length, 5); assert.equal(new Set(blank.map((row) => row.id)).size, 5);
  assert.equal(m.materialsInput(blank, 1).length, 0); assert.match(m.materialsError(blank, 1), /อย่างน้อย/);
  const picked = m.insertMaterial(m.replaceFormulaRows(blank, [first]), { ...first, id: 'rm3' });
  assert.equal(picked.length, 5); assert.equal(picked.slice(0, 2).map((row) => row.id).join(), 'rm,rm3');
  assert.equal(m.materialsInput(picked, 1).length, 2); assert.equal(m.materialsError(picked, 1), '');
  assert.equal(m.padMaterials(Array(12).fill(first)).length, 12);
  assert.match(m.materialsError([], 1), /อย่างน้อย/); assert.match(m.materialsError([typed], 3), /ชื่อ/);
  assert.match(m.materialsError([{ ...typed, name: 'น้ำ' }], 3), /หน่วย/);
  assert.equal(m.materialsError([{ ...typed, name: 'น้ำ', unit: 'ลิตร' }], 3), '');
});

test('order users without the BOM module still get the names of formula materials', async () => {
  const { state } = await readProduction(authUser, 'bom', database().connect);
  assert.ok(state.masters.some((row) => row.id === 'rm' && row.name === 'Raw'));
});

test('date cannot move into another PRD month; failed update rolls back', async () => {
  const db = database();
  await assert.rejects(saveProduction(authUser, 'order', edit({ ...fixture(), date: '2026-12-01' }), db.connect), (e) => e.status === 400);
  assert.equal(db.record().date, '2026-11-28'); assert.equal(db.calls.at(-1).q, 'ROLLBACK');
});

test('linked report or receipt blocks both edit and delete before any update', async () => {
  for (const command of [edit(fixture()), remove()]) {
    const db = database({ linked: true });
    await assert.rejects(saveProduction(authUser, 'order', command, db.connect), (e) => e.status === 409);
    assert.ok(!db.calls.some(({ q }) => q.startsWith('UPDATE'))); assert.equal(db.calls.at(-1).q, 'ROLLBACK');
  }
});

test('optimistic revision blocks stale edits and stale deletes', async () => {
  const db = database();
  await saveProduction(authUser, 'order', edit({ ...fixture(), note: 'first' }), db.connect);
  for (const command of [edit({ ...fixture(), note: 'stale' }), remove()]) {
    await assert.rejects(saveProduction(authUser, 'order', command, db.connect), (e) => e.status === 409);
  }
  assert.equal(db.record().note, 'first'); assert.equal(db.record().deletedAt, undefined);
});

test('a receipt still confirmed after cancellation rolls back the delete', async () => {
  const db = database({ remainingReceipt: true });
  await assert.rejects(saveProduction(authUser, 'order', remove(), db.connect),
    e => e.status === 409 && /สินค้ารอบรรจุ/.test(e.message));
  assert.ok(db.calls.some(({q}) => q === 'ROLLBACK'));
  assert.ok(!db.calls.some(({q}) => q === 'COMMIT'));
  assert.equal(db.record().deletedAt, undefined);
});

test('soft delete preserves the PRD, order id and reservation; hides from all V1 list consumers', async () => {
  const db = database();
  const result = await saveProduction(authUser, 'order', remove(), db.connect);
  assert.equal(result.documentNumber, 'PRD-2611002'); assert.equal(db.record().id, orderId);
  assert.equal(db.record().documentNumber, 'PRD-2611002'); assert.ok(db.record().deletedAt); assert.equal(db.record().deletedBy, authUser.id);
  assert.ok(!db.calls.some(({ q }) => q.startsWith('DELETE') || q.includes('doc_no_reservations')));
  assert.equal((await readProduction(authUser, 'order', db.connect)).documents.length, 0);
  assert.equal((await readProduction(authUser, 'report', db.connect)).sheets.length, 0);
  assert.equal((await readProduction(authUser, 'receipt', db.connect)).orders.length, 0);
  await assert.rejects(saveProduction(authUser, 'order', edit(fixture()), db.connect), (e) => e.status === 404);
  const next = await saveProduction(authUser, 'order', { action: 'preview_doc_no', date: '2026-11-28' }, db.connect);
  assert.equal(next.docNo, 'PRD-2611003');
});

test('missing module permission denies management before connecting to DB', () => {
  for (const command of [edit(fixture()), remove()]) {
    assert.throws(() => saveProduction({ ...authUser, modules: [] }, 'order', command, () => { throw Error('unexpected connect'); }), /ACCESS_DENIED/);
  }
});

test('failed write and missing document return conflict/not found without data change', async () => {
  const db = database({ failWrite: true });
  await assert.rejects(saveProduction(authUser, 'order', remove(), db.connect), (e) => e.status === 409);
  assert.equal(db.record().deletedAt, undefined); assert.equal(db.calls.at(-1).q, 'ROLLBACK');
  const missing = database({ missing: true });
  await assert.rejects(saveProduction(authUser, 'order', remove(), missing.connect), (e) => e.status === 404);
});


test('original create still checks and consumes a PRD reservation in one transaction', async () => {
  const db = database();
  const result = await saveProduction(authUser, 'order', { action: 'save', row: { ...fixture(), formulaId: 'formula-new', reservationId: '22222222-2222-4222-8222-222222222222' } }, db.connect);
  assert.equal(result.documentNumber, 'PRD-2611003'); assert.notEqual(result.id, orderId);
  const received = db.calls.filter(({q})=>q.startsWith("INSERT INTO foliar_fertilizer.production_pending_packing_movements"));
  assert.equal(received.length, 1);
  assert.equal(received[0].args[5],result.id);
  assert.equal(received[0].args[6],result.documentNumber);
  assert.equal(received[0].args[3],String(result.sheet.lines[0].plannedQuantity));
  assert.ok(db.calls.some(({ q }) => q.includes('WHERE r.id=$1') && q.includes('FOR UPDATE')));
  assert.ok(db.calls.some(({ q }) => q.startsWith('UPDATE foliar_fertilizer.production_order_doc_no_reservations')));
  assert.equal(db.calls.at(-1).q, 'COMMIT');
});
