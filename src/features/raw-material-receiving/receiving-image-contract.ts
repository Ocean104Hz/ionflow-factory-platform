export const MAX_RECEIVING_IMAGES = 5;
export const MAX_RECEIVING_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_RECEIVING_IMAGE_TOTAL_BYTES = 20 * 1024 * 1024;
export const RECEIVING_IMAGE_MIMES = ["image/jpeg", "image/png", "image/webp"] as const;
export type ReceivingImageMime = (typeof RECEIVING_IMAGE_MIMES)[number];
export type ReceivingImage = { id: string; name: string; mime: ReceivingImageMime; size: number };
export function isReceivingImageMime(value: unknown): value is ReceivingImageMime {
  return RECEIVING_IMAGE_MIMES.some((mime) => mime === value);
}
export function isReceivingImageId(value: unknown): value is string {
  return typeof value === "string" && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}
export function receivingImageLimit(items: readonly Pick<ReceivingImage, "size">[]): string | undefined {
  if (items.length > MAX_RECEIVING_IMAGES) return "แนบรูปภาพได้สูงสุด 5 รูป";
  if (items.some(({ size }) => !Number.isSafeInteger(size) || size < 1 || size > MAX_RECEIVING_IMAGE_BYTES)) return "รูปภาพแต่ละไฟล์ต้องมีขนาดไม่เกิน 5 MB";
  if (items.reduce((sum, item) => sum + item.size, 0) > MAX_RECEIVING_IMAGE_TOTAL_BYTES) return "รูปภาพทั้งหมดต้องมีขนาดรวมไม่เกิน 20 MB";
}
export function matchesReceivingImageSignature(mime: ReceivingImageMime, bytes: Uint8Array): boolean {
  const ascii = (start: number, count: number) => String.fromCharCode(...bytes.slice(start, start + count));
  if (mime === "image/jpeg") return bytes.length >= 4 && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255;
  if (mime === "image/png") return [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  return bytes.length >= 12 && ascii(0, 4) === "RIFF" && ascii(8, 4) === "WEBP";
}
