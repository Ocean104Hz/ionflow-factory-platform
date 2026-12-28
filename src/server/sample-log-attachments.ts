import { businessContext } from "./factory-runtime/business-context.ts";
import { documentObject } from "./factory-runtime/storage.ts";

function scopedObject(document:string,id:string) {
  const ctx=businessContext();
  return ctx && documentObject(ctx.factory.id,ctx.jobId,"sample",document,id);
}
import "server-only";
import { createHash, randomUUID } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import type { PoolClient } from "pg";
import { attachmentLimit, isAttachmentId, isAttachmentMime, matchesAttachmentSignature, MAX_ATTACHMENTS, MAX_ATTACHMENT_BYTES, MAX_TOTAL_ATTACHMENT_BYTES, type SampleLogAttachment } from "../features/sample_submission_log/submission_log_attachment_contract.ts";
import { QcError } from "./qc-documents.ts";

type Metadata = Omit<SampleLogAttachment, "file">;
type StoredAttachment = { id: string; display_name: string; mime_type: Metadata["mime"]; size_bytes: number; sha256: string; bucket_name: string; object_path: string };
type Upload = { id: string; name: string; mime: Metadata["mime"]; bytes: Buffer; hash: string };
export type UploadedObject = { bucket: string; path: string; generation: string };
const table = "foliar_fertilizer.sample_submission_log_attachments";
const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/devstorage.read_write"] });
function bucketName() {
  const bucket = process.env.SAMPLE_SUBMISSION_LOG_ATTACHMENTS_BUCKET?.trim();
  if (!bucket) throw new QcError(503, "ยังไม่ได้ตั้งค่าพื้นที่จัดเก็บไฟล์แนบ");
  return bucket;
}
function objectUrl(bucket: string, path: string) {
  return `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(path)}`;
}
async function storageRequest(url: string, init: RequestInit = {}) {
  const token = await auth.getAccessToken();
  if (!token) throw new Error("Storage credentials unavailable");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`Storage request failed (${response.status})`);
  return response;
}
export async function discardUploadedObjects(objects: readonly UploadedObject[]) {
  for (const object of objects) {
    try { await storageRequest(`${objectUrl(object.bucket, object.path)}?ifGenerationMatch=${encodeURIComponent(object.generation)}`, { method: "DELETE" }); }
    catch { console.error("Sample log attachment rollback cleanup failed", { path: object.path }); }
  }
}
function record(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new QcError(400, "ข้อมูลไฟล์แนบไม่ถูกต้อง");
  return value as Record<string, unknown>;
}
function parseUploads(value: unknown): Upload[] {
  if (!Array.isArray(value) || value.length > MAX_ATTACHMENTS) throw new QcError(400, "รายการไฟล์แนบไม่ถูกต้อง");
  const ids = new Set<string>();
  let total = 0;
  return value.map(raw => {
    const { id, name, mime, data } = record(raw);
    if (!isAttachmentId(id) || ids.has(id) || typeof name !== "string" || !name.trim() || name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(name) || !isAttachmentMime(mime) || typeof data !== "string" || data.length > Math.ceil(MAX_ATTACHMENT_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data)) throw new QcError(400, "ข้อมูลไฟล์แนบไม่ถูกต้อง");
    const bytes = Buffer.from(data, "base64");
    total += bytes.length;
    if (bytes.toString("base64") !== data || bytes.length < 1 || bytes.length > MAX_ATTACHMENT_BYTES || total > MAX_TOTAL_ATTACHMENT_BYTES || !matchesAttachmentSignature(mime, bytes)) throw new QcError(422, "ชนิดหรือขนาดไฟล์แนบไม่ถูกต้อง");
    ids.add(id);
    return { id, name: name.trim(), mime, bytes, hash: createHash("sha256").update(bytes).digest("hex") };
  });
}
const metadata = (row: StoredAttachment): Metadata => ({ id: row.id, name: row.display_name, mime: row.mime_type, size: row.size_bytes });
export async function prepareSampleLogAttachments(client: PoolClient, documentId: string, selection: unknown, files: unknown, uploaded: UploadedObject[]) {
  if (!Array.isArray(selection) || selection.length > MAX_ATTACHMENTS || !selection.every(isAttachmentId) || new Set(selection).size !== selection.length) throw new QcError(400, "รายการไฟล์แนบไม่ถูกต้อง");
  const incoming = parseUploads(files);
  const existing = (await client.query<StoredAttachment>(`SELECT id, display_name, mime_type, size_bytes, sha256, bucket_name, object_path FROM ${table} WHERE document_id=$1 AND removed_at IS NULL`, [documentId])).rows;
  const prior = new Map(existing.map(item => [item.id, item]));
  const additions = new Map(incoming.map(item => [item.id, item]));
  if (incoming.some(item => !selection.includes(item.id) || prior.has(item.id))) throw new QcError(400, "รายการไฟล์แนบไม่ตรงกับเอกสาร");
  const selected = selection.map(id => {
    const old = prior.get(id);
    if (old) return { old, hash: old.sha256, size: old.size_bytes };
    const fresh = additions.get(id);
    if (!fresh) throw new QcError(400, "ไม่พบไฟล์แนบในเอกสารนี้");
    return { fresh, hash: fresh.hash, size: fresh.bytes.length };
  });
  const issue = attachmentLimit(selected);
  if (issue) throw new QcError(422, issue);
  if (new Set(selected.map(item => item.hash)).size !== selected.length) throw new QcError(422, "มีไฟล์แนบซ้ำกัน");
  const records: StoredAttachment[] = [];
  for (const item of selected) {
    if (item.old) { records.push(item.old); continue; }
    if (!item.fresh) throw new Error("Missing attachment");
    const fresh = item.fresh;
    const id = randomUUID();
    const target = scopedObject(documentId,id);
      const bucket = target?.bucket ?? bucketName();
      const path = target?.path ?? `sample-submission-log/${documentId}/${id}`;
      if(target) {
        // The scoped role can only create or read. Never delete with legacy ADC.
        const response=await target.request(new Uint8Array(fresh.bytes));
        await response.body?.cancel();
      } else {
        const response = await storageRequest(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(path)}`, { method: "POST", headers: { "Content-Type": fresh.mime }, body: new Uint8Array(fresh.bytes) });
    const result: unknown = await response.json();
    const generation = record(result).generation;
    if (typeof generation !== "string" || !/^\d+$/.test(generation)) throw new Error("Storage generation unavailable");
    uploaded.push({ bucket, path, generation });
      }
    records.push({ id, display_name: fresh.name, mime_type: fresh.mime, size_bytes: fresh.bytes.length, sha256: fresh.hash, bucket_name: bucket, object_path: path });
  }
  return { metadata: records.map(metadata), records, existingIds: new Set(existing.map(item => item.id)) };
}
export async function syncSampleLogAttachments(client: PoolClient, documentId: string, prepared: Awaited<ReturnType<typeof prepareSampleLogAttachments>>) {
  for (const row of prepared.records) {
    if (prepared.existingIds.has(row.id)) continue;
    await client.query(`INSERT INTO ${table} (id,document_id,display_name,mime_type,size_bytes,sha256,bucket_name,object_path) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id, documentId, row.display_name, row.mime_type, row.size_bytes, row.sha256, row.bucket_name, row.object_path]);
  }
  await client.query(`UPDATE ${table} SET removed_at=now() WHERE document_id=$1 AND removed_at IS NULL AND NOT (id=ANY($2::uuid[]))`, [documentId, prepared.records.map(row => row.id)]);
}
export async function openSampleLogAttachment(database: Pick<PoolClient,"query">, documentId: string, attachmentId: string) {
  if (!isAttachmentId(documentId) || !isAttachmentId(attachmentId)) throw new QcError(400,"รหัสไฟล์แนบไม่ถูกต้อง");
  const result = await database.query<StoredAttachment>(`SELECT a.id,a.display_name,a.mime_type,a.size_bytes,a.sha256,a.bucket_name,a.object_path FROM ${table} a JOIN foliar_fertilizer.qc_documents d ON d.id=a.document_id WHERE d.id=$1 AND a.id=$2 AND d.kind='sample_submission_log' AND d.deleted_at IS NULL AND a.removed_at IS NULL`, [documentId, attachmentId]);
  const row = result.rows[0];
  if (!row) throw new QcError(404,"ไม่พบไฟล์แนบ");
  const target=scopedObject(documentId,attachmentId);
  if (row.bucket_name !== (target?.bucket ?? bucketName()) || row.object_path !== (target?.path ?? `sample-submission-log/${documentId}/${attachmentId}`) || !isAttachmentMime(row.mime_type)) throw new QcError(503,"ข้อมูลที่จัดเก็บไฟล์ไม่ถูกต้อง");
  const response = target ? await target.request() : await storageRequest(`${objectUrl(row.bucket_name,row.object_path)}?alt=media`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== row.size_bytes || createHash("sha256").update(bytes).digest("hex") !== row.sha256) throw new QcError(503,"ข้อมูลไฟล์ไม่ตรงกับเอกสาร");
  return { bytes, mime: row.mime_type, name: row.display_name };
}
