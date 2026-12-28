import { businessContext } from "./factory-runtime/business-context.ts";
import { documentObject } from "./factory-runtime/storage.ts";

function scopedObject(document:string,id:string) {
  const ctx=businessContext();
  return ctx && documentObject(ctx.factory.id,ctx.jobId,"receiving",document,id);
}
import "server-only";
import { createHash } from "node:crypto";
import { GoogleAuth } from "google-auth-library";
import type { PoolClient } from "pg";
import { WarehouseDocumentError } from "./warehouse-documents.ts";
import { isReceivingImageId, isReceivingImageMime, matchesReceivingImageSignature, receivingImageLimit, MAX_RECEIVING_IMAGE_BYTES, MAX_RECEIVING_IMAGES, type ReceivingImage, type ReceivingImageMime } from "../features/raw-material-receiving/receiving-image-contract.ts";

const table = "foliar_fertilizer.warehouse_receipt_images";
const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/devstorage.read_write"] });
type Row = { id: string; display_name: string; mime_type: ReceivingImageMime; size_bytes: number; sha256: string; bucket_name: string; object_path: string };
type Incoming = { id: string; name: string; mime: ReceivingImageMime; bytes: Buffer; hash: string };
function bucketName() {
  const value = process.env.RAW_MATERIAL_RECEIVING_IMAGES_BUCKET?.trim();
  if (!value) throw new WarehouseDocumentError(503, "ยังไม่ได้ตั้งค่าพื้นที่จัดเก็บรูปภาพใบรับ");
  return value;
}
function objectUrl(bucket: string, path: string) { return `https://storage.googleapis.com/storage/v1/b/${encodeURIComponent(bucket)}/o/${encodeURIComponent(path)}`; }
async function storageRequest(url: string, init: RequestInit = {}) {
  const token = await auth.getAccessToken();
  if (!token) throw new Error("Storage credentials unavailable");
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${token}`);
  const response = await fetch(url, { ...init, headers, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(45_000) });
  if (!response.ok) throw new Error(`Storage request failed (${response.status})`);
  return response;
}
function object(value: unknown): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new WarehouseDocumentError(400, "ข้อมูลรูปภาพไม่ถูกต้อง");
  return value as Record<string, unknown>;
}
function parseFiles(value: unknown): Incoming[] {
  if (!Array.isArray(value) || value.length > MAX_RECEIVING_IMAGES) throw new WarehouseDocumentError(400, "รายการรูปภาพไม่ถูกต้อง");
  const parsed = value.map((raw) => {
    const data = object(raw);
    if (!isReceivingImageId(data.id) || typeof data.name !== "string" || !data.name.trim() || data.name.length > 255 || /[\x00-\x1f\x7f/\\]/.test(data.name) || !isReceivingImageMime(data.mime) || typeof data.data !== "string" || data.data.length > Math.ceil(MAX_RECEIVING_IMAGE_BYTES / 3) * 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(data.data)) throw new WarehouseDocumentError(400, "ข้อมูลรูปภาพไม่ถูกต้อง");
    const bytes = Buffer.from(data.data, "base64");
    if (bytes.length < 1 || bytes.length > MAX_RECEIVING_IMAGE_BYTES || bytes.toString("base64") !== data.data || !matchesReceivingImageSignature(data.mime, bytes)) throw new WarehouseDocumentError(422, "ชนิดหรือขนาดรูปภาพไม่ถูกต้อง");
    return { id: data.id, name: data.name.trim(), mime: data.mime, bytes, hash: createHash("sha256").update(bytes).digest("hex") };
  });
  if (new Set(parsed.map((file) => file.id)).size !== parsed.length) throw new WarehouseDocumentError(400, "รายการรูปภาพซ้ำกัน");
  return parsed;
}
const toMetadata = (row: Row): ReceivingImage => ({ id: row.id, name: row.display_name, mime: row.mime_type, size: row.size_bytes });
export async function listReceivingImages(database: Pick<PoolClient, "query">, documentNo: string): Promise<ReceivingImage[]> {
  const result = await database.query<Row>(`SELECT id,display_name,mime_type,size_bytes,sha256,bucket_name,object_path FROM ${table} WHERE document_no=$1 AND removed_at IS NULL ORDER BY created_at,id`, [documentNo]);
  return result.rows.map(toMetadata);
}
export async function syncReceivingImages(database: Pick<PoolClient, "query">, documentNo: string, selection: unknown, files: unknown): Promise<ReceivingImage[]> {
  if (typeof documentNo !== "string" || !/^[A-Za-z0-9-]{1,80}$/.test(documentNo) || !Array.isArray(selection) || selection.length > MAX_RECEIVING_IMAGES || !selection.every(isReceivingImageId) || new Set(selection).size !== selection.length) throw new WarehouseDocumentError(400, "รายการรูปภาพไม่ถูกต้อง");
  const incoming = parseFiles(files);
  const document = await database.query<{ active: boolean }>("SELECT (payload IS NOT NULL AND deleted_at IS NULL) AS active FROM foliar_fertilizer.warehouse_receipts WHERE document_no=$1", [documentNo]);
  if (!document.rows[0]?.active) throw new WarehouseDocumentError(409, "กรุณาบันทึกใบรับก่อนจัดการรูปภาพ");
  const existing = (await database.query<Row>(`SELECT id,display_name,mime_type,size_bytes,sha256,bucket_name,object_path FROM ${table} WHERE document_no=$1 AND removed_at IS NULL`, [documentNo])).rows;
  const old = new Map(existing.map((row) => [row.id, row]));
  if (incoming.length !== selection.filter((id) => !old.has(id)).length || incoming.some((file) => !selection.includes(file.id) || old.has(file.id))) throw new WarehouseDocumentError(400, "รายการรูปภาพใหม่ไม่ตรงกับรายการที่เลือก");
  const created: Row[] = [];
  const uploaded: { bucket: string; path: string; generation: string }[] = [];
  try {
    for (const file of incoming) {
      const id = file.id;
      const target = scopedObject(documentNo,id);
      const bucket = target?.bucket ?? bucketName();
      const path = target?.path ?? `warehouse-receipts/${encodeURIComponent(documentNo)}/${id}`;
      if(target) {
        // The scoped role can only create or read. Never delete with legacy ADC.
        const response=await target.request(new Uint8Array(file.bytes));
        await response.body?.cancel();
      } else {
        const response = await storageRequest(`https://storage.googleapis.com/upload/storage/v1/b/${encodeURIComponent(bucket)}/o?uploadType=media&ifGenerationMatch=0&name=${encodeURIComponent(path)}`, { method: "POST", headers: { "Content-Type": file.mime }, body: new Uint8Array(file.bytes) });
      const result = object(await response.json());
      if (typeof result.generation !== "string" || !/^\d+$/.test(result.generation)) throw new Error("Storage generation unavailable");
      uploaded.push({ bucket, path, generation: result.generation });
      }
      created.push({ id, display_name: file.name, mime_type: file.mime, size_bytes: file.bytes.length, sha256: file.hash, bucket_name: bucket, object_path: path });
    }
    const selectedFresh = selection.filter((id) => !old.has(id));
    if (selectedFresh.length !== created.length || created.some((row) => !selectedFresh.includes(row.id))) throw new WarehouseDocumentError(400, "ไม่พบรูปภาพที่เลือก");
    const freshById = new Map(created.map((row) => [row.id, row]));
    const selected = selection.map((id) => old.get(id) ?? freshById.get(id)).filter((row): row is Row => Boolean(row));
    const limit = receivingImageLimit(selected.map((row) => ({ size: row.size_bytes })));
    if (limit) throw new WarehouseDocumentError(422, limit);
    if (new Set(selected.map((row) => row.sha256)).size !== selected.length) throw new WarehouseDocumentError(422, "มีรูปภาพซ้ำกัน");
    for (const row of created) await database.query(`INSERT INTO ${table} (id,document_no,display_name,mime_type,size_bytes,sha256,bucket_name,object_path) VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`, [row.id, documentNo, row.display_name, row.mime_type, row.size_bytes, row.sha256, row.bucket_name, row.object_path]);
    await database.query(`UPDATE ${table} SET removed_at=now() WHERE document_no=$1 AND removed_at IS NULL AND NOT (id=ANY($2::uuid[]))`, [documentNo, selection]);
    return selected.map(toMetadata);
  } catch (error) {
    for (const item of uploaded) { try { await storageRequest(`${objectUrl(item.bucket, item.path)}?ifGenerationMatch=${encodeURIComponent(item.generation)}`, { method: "DELETE" }); } catch { console.error("Receiving image rollback cleanup failed", { path: item.path }); } }
    throw error;
  }
}
export async function openReceivingImage(database: Pick<PoolClient, "query">, documentNo: string, imageId: string) {
  if (typeof documentNo !== "string" || !isReceivingImageId(imageId)) throw new WarehouseDocumentError(400, "รหัสรูปภาพไม่ถูกต้อง");
  const result = await database.query<Row>(`SELECT a.id,a.display_name,a.mime_type,a.size_bytes,a.sha256,a.bucket_name,a.object_path FROM ${table} a JOIN foliar_fertilizer.warehouse_receipts r ON r.document_no=a.document_no WHERE a.document_no=$1 AND a.id=$2 AND a.removed_at IS NULL AND r.deleted_at IS NULL AND r.payload IS NOT NULL`, [documentNo, imageId]);
  const row = result.rows[0];
  if (!row) throw new WarehouseDocumentError(404, "ไม่พบรูปภาพ");
  const target=scopedObject(documentNo,imageId);
  if (row.bucket_name !== (target?.bucket ?? bucketName()) || row.object_path !== (target?.path ?? `warehouse-receipts/${encodeURIComponent(documentNo)}/${imageId}`) || !isReceivingImageMime(row.mime_type)) throw new WarehouseDocumentError(503, "ข้อมูลพื้นที่จัดเก็บรูปภาพไม่ถูกต้อง");
  const response = target ? await target.request() : await storageRequest(`${objectUrl(row.bucket_name, row.object_path)}?alt=media`);
  const bytes = new Uint8Array(await response.arrayBuffer());
  if (bytes.length !== row.size_bytes || createHash("sha256").update(bytes).digest("hex") !== row.sha256 || !matchesReceivingImageSignature(row.mime_type, bytes)) throw new WarehouseDocumentError(503, "ข้อมูลรูปภาพไม่ตรงกับเอกสาร");
  return { bytes, mime: row.mime_type, name: row.display_name };
}
