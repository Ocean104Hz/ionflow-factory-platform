import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const contract = readFileSync('src/features/raw-material-receiving/receiving-image-contract.ts', 'utf8');
const service = readFileSync('src/server/warehouse-receipt-images.ts', 'utf8');
const route = readFileSync('app/api/warehouse-receipt-images/route.ts', 'utf8');
const workspace = readFileSync('src/features/raw-material-receiving/receiving-header.tsx', 'utf8');
const migration = readFileSync('migrations/0033_warehouse_receipt_images.up.sql', 'utf8');
test('receiving images have bounded count, per-file and total size with image-only MIME', () => {
  assert.match(contract, /MAX_RECEIVING_IMAGES = 5/);
  assert.match(contract, /MAX_RECEIVING_IMAGE_BYTES = 5 \* 1024 \* 1024/);
  assert.match(contract, /MAX_RECEIVING_IMAGE_TOTAL_BYTES = 20 \* 1024 \* 1024/);
  assert.match(contract, /image\/jpeg.*image\/png.*image\/webp/);
  assert.match(contract, /matchesReceivingImageSignature/);
});
test('server validates signatures and hashes private storage objects', () => {
  assert.match(service, /matchesReceivingImageSignature\(data\.mime, bytes\)/);
  assert.match(service, /createHash\("sha256"\)/);
  assert.match(service, /ifGenerationMatch=0/);
  assert.match(service, /bytes\.length !== row\.size_bytes/);
  assert.match(service, /r\.deleted_at IS NULL AND r\.payload IS NOT NULL/);
});
test('API requires trusted auth, CSRF and module access for upload and read', () => {
  assert.match(route, /assertTrustedAuthRequest/);
  assert.match(route, /assertCsrf/);
  assert.match(route, /requireFactoryModule\(user, "raw_material_receiving"\)/);
  assert.match(route, /syncReceivingImages/);
  assert.match(route, /openReceivingImage/);
});
test('form supports add and remove while history report displays stored images', () => {
  assert.match(workspace, /onChange=\{addImages\}/);
  assert.match(workspace, /setAttachments\(\(previous\)\s*=>\s*previous\.filter/);
  assert.match(workspace, /syncImages\(saved\.header\.documentNo\)/);
});
test('migration stores private object metadata and soft-removal history', () => {
  assert.match(migration, /REFERENCES foliar_fertilizer\.warehouse_receipts\(document_no\)/);
  assert.match(migration, /removed_at timestamptz/);
  assert.match(migration, /GRANT SELECT, INSERT, UPDATE/);
  assert.doesNotMatch(migration, /public-read|allUsers/i);
});
test('receiving save always releases saving state', () => {
  assert.match(
    workspace,
    /finally\s*\{\s*setSaving\(false\);?\s*\}/,
  );
});

test('receipt enters edit mode before syncing images', () => {
  assert.match(
    workspace,
    /setVersion\(saved\.savedAt\);\s*setEditingDocumentNo\(saved\.header\.documentNo\);\s*setReservation\(null\);\s*await syncImages\(saved\.header\.documentNo\);/,
  );
});
test('receiving resets form only after successful image sync', () => {
  assert.match(
    workspace,
    /await syncImages\(saved\.header\.documentNo\);\s*resetHeader\(\);\s*setNotice\(""\);\s*setSaveError\(""\);\s*setSaveNotice\(/,
  );
});