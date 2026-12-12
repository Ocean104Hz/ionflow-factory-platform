export const MAX_ATTACHMENTS = 5;
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
export const MAX_TOTAL_ATTACHMENT_BYTES = 20 * 1024 * 1024;
export const ATTACHMENT_MIMES = ["image/jpeg", "image/png", "image/webp", "application/pdf"] as const;
export type AttachmentMime = (typeof ATTACHMENT_MIMES)[number];
export type SampleLogAttachment = {
  id: string;
  name: string;
  mime: AttachmentMime;
  size: number;
  file?: File;
};
export function isAttachmentMime(value: unknown): value is AttachmentMime {
  return ATTACHMENT_MIMES.some(mime => mime === value);
}
export function isAttachmentId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
export function attachmentLimit(items: readonly {size: number}[]): string | undefined {
  if (items.length > MAX_ATTACHMENTS) return "แนบได้สูงสุด 5 ไฟล์";
  if (items.some(x => !Number.isSafeInteger(x.size) || x.size < 1 || x.size > MAX_ATTACHMENT_BYTES)) return "ไฟล์ต้องมีขนาดไม่เกิน 5 MB และไม่เป็นไฟล์ว่าง";
  if (items.reduce((sum, x) => sum + x.size, 0) > MAX_TOTAL_ATTACHMENT_BYTES) return "ไฟล์รวมต้องไม่เกิน 20 MB";
}
export function matchesAttachmentSignature(mime: AttachmentMime, bytes: Uint8Array): boolean {
  const ascii = (start: number, count: number) => String.fromCharCode(...bytes.slice(start, start + count));
  if (mime === "image/jpeg") return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return [137,80,78,71,13,10,26,10].every((value, i) => bytes[i] === value);
  if (mime === "image/webp") return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
  return ascii(0, 5) === "%PDF-";
}
