import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFileSync } from 'node:fs';
import { createJiti } from 'jiti';
import { fileURLToPath } from 'node:url';
const jiti = createJiti(import.meta.url, {
  alias: { 'server-only': fileURLToPath(new URL('../node_modules/server-only/empty.js', import.meta.url)) },
});
const { readNumberState } = await jiti.import('../src/server/document-number/service.ts');
const date = '2026-11-25';
const inbound = 'raw_material_receiving', prd = 'product_production_orders_v1';
const user = (type) => ({ id: '42', roles: [], modules: [type] });
function database({ type, legacySequences = [], prdHighWater = 0, last = 0, expired = [] }) {
  return { async query(sql, args = []) {
    const q = sql.replace(/\s+/g,' ').trim();
    let rows;
    if (q.startsWith('SELECT prefix,year_format')) rows = [{ prefix: 'NEW-', year_format: 'YYYY', sequence_digits: 4, use_warehouse_code: false }];
    else if (q.startsWith('SELECT upper(code) AS code')) rows = [];
    else if (q.startsWith('SELECT last_seq FROM')) rows = [{ last_seq: last }];
    else if (q.startsWith('SELECT upper(btrim(document_no)) AS number')) rows = [];
    else if (q.startsWith('SELECT id,document_no,sequence')) rows = expired.map(sequence => ({ id: String(sequence), sequence, prefix: 'NEW-', document_no: 'NEW-202611'+String(sequence).padStart(4,'0'), period_key: '202611', scope_key: '', warehouse_code: '', year_format: 'YYYY', sequence_digits: 4, status: 'reserved', active: false }));
    else if (q.startsWith('SELECT doc_no AS document_no') || q.startsWith('SELECT document_no FROM foliar_fertilizer.warehouse_receipts')) rows = [];
    else if (q.startsWith('SELECT sequence FROM foliar_fertilizer.warehouse_receipts')) { assert.equal(type,inbound); assert.equal(args[0],'2026-11'); rows = legacySequences.map(sequence=>({sequence})); }
    else if (q.startsWith('SELECT greatest(')) { assert.equal(type,prd); assert.deepEqual(args,['26','11']); rows = [{last_seq:prdHighWater}]; }
    else if (q.startsWith('SELECT id,document_no,document_date::text,expires_at')) rows = [];
    else throw Error('Unexpected SQL: '+q);
    return { rows, rowCount:rows.length };
  } };
}
test('INB custom prefix continues above legacy monthly sequence', async () => {
  const result = await readNumberState(user(inbound),inbound,date,undefined,database({type:inbound,legacySequences:[1,1000],last:4}));
  assert.equal(result.preview.sequence,1001);
  assert.equal(result.preview.documentNo,'NEW-2026111001');
});
test('INB does not reuse expired shared sequence occupied by a legacy receipt', async () => {
  const result = await readNumberState(user(inbound),inbound,date,undefined,database({type:inbound,legacySequences:[2],last:3,expired:[2,3]}));
  assert.equal(result.preview.sequence,3);
});
test('PRD continues above legacy counter with another prefix', async () => {
  const result = await readNumberState(user(prd),prd,date,undefined,database({type:prd,prdHighWater:12,last:8,expired:[7]}));
  assert.equal(result.preview.sequence,13);
});
test('legacy SQL includes shared reservation checks in reuse and PRD save', () => {
  const warehouse = readFileSync(new URL('../src/server/warehouse-documents.ts',import.meta.url),'utf8');
  const production = readFileSync(new URL('../src/server/production-v1.ts',import.meta.url),'utf8');
  assert.match(warehouse,/r\.sequence=w\.sequence/);
  assert.equal(production.split("shared.period_key='20'||r.yy||r.mm AND shared.sequence=r.seq").length-1,2);
});
