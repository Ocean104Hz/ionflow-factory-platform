import assert from "node:assert/strict";
import { test } from "node:test";
import { attachmentLimit, isAttachmentMime, isAttachmentId, matchesAttachmentSignature, MAX_ATTACHMENT_BYTES } from "../src/features/sample_submission_log/submission_log_attachment_contract.ts";

test("optional files and bounded file count, per-file size and total size", () => {
  assert.equal(attachmentLimit([]), undefined);
  assert.equal(attachmentLimit(Array.from({length: 5}, () => ({size: 1024}))), undefined);
  assert.ok(attachmentLimit(Array.from({length: 6}, () => ({size: 1024}))));
  assert.ok(attachmentLimit([{size: 0}]));
  assert.ok(attachmentLimit([{size: MAX_ATTACHMENT_BYTES + 1}]));
  assert.equal(attachmentLimit(Array.from({length: 4}, () => ({size: MAX_ATTACHMENT_BYTES}))), undefined);
  assert.ok(attachmentLimit(Array.from({length: 5}, () => ({size: MAX_ATTACHMENT_BYTES}))));
});
test("only allow declared image and PDF signatures; reject spoofed content", () => {
  assert.equal(isAttachmentMime("image/svg+xml"), false);
  assert.equal(isAttachmentMime("application/pdf"), true);
  assert.equal(matchesAttachmentSignature("image/jpeg", Uint8Array.of(255,216,255,224)), true);
  assert.equal(matchesAttachmentSignature("image/png", Uint8Array.of(137,80,78,71,13,10,26,10)), true);
  assert.equal(matchesAttachmentSignature("image/webp", Buffer.from("RIFF0000WEBP")), true);
  assert.equal(matchesAttachmentSignature("application/pdf", Buffer.from("%PDF-1.7")), true);
  assert.equal(matchesAttachmentSignature("image/png", Buffer.from("%PDF-1.7")), false);
  assert.equal(matchesAttachmentSignature("application/pdf", Buffer.from("<html>")), false);
  assert.equal(isAttachmentId("../../test"), false);
  assert.equal(isAttachmentId("21b21738-ef46-4e6b-bd77-1a37a94fa138"), true);
});
