import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const server=readFileSync('src/server/warehouse-documents.ts','utf8');
const history=readFileSync('src/features/raw-material-receiving/receiving-history.tsx','utf8');
const route=readFileSync('app/api/warehouse-documents/route.ts','utf8');
const migration=readFileSync('migrations/0032_warehouse_receipts_soft_delete.up.sql','utf8');
test('soft delete checks version and user authorization',()=>{
 assert.match(server,/export async function deleteReceipt/);
 assert.match(server,/stored.payload.savedAt !== version/);
 assert.match(server,/SET deleted_at=clock_timestamp/);
 assert.match(server,/requireFactoryModule\(user, "raw_material_receiving"\)/);
});
test('history and edit exclude deleted receipts',()=>{
 assert.match(server,/payload IS NOT NULL AND deleted_at IS NULL ORDER BY/);
 assert.match(server,/if \(stored.deleted_at !== null\) throw/);
});
test('UI and API issue delete command with savedAt version',()=>{
 assert.match(history,/<ConfirmDialog/);
 assert.match(history,/onDelete=/);
 assert.match(history,/version: deleting.savedAt/);
 assert.match(route,/body.action === "delete"/);
});
test('migration retains document number',()=>{
 assert.match(migration,/ADD COLUMN deleted_at timestamptz/);
 assert.doesNotMatch(migration,/DELETE FROM/i);
});
