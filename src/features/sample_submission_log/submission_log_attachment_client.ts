import { attachmentLimit, type SampleLogAttachment } from "./submission_log_attachment_contract";

async function encode(file: File): Promise<string> {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let raw = "";
  for (let i = 0; i < bytes.length; i += 0x8000) raw += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(raw);
}
export async function prepareSampleLogAttachments<T extends { id: string }>(document: T & { attachments?: SampleLogAttachment[] }, version: number | null | undefined, numberReservationId?: string) {
  const items = document.attachments ?? [];
  const issue = attachmentLimit(items);
  if (issue) throw new Error(issue);
  const files = [];
  for (const item of items) if (item.file) files.push({ id: item.id, name: item.name, mime: item.mime, data: await encode(item.file) });
  return { action: "save", version, ...(numberReservationId ? { numberReservationId } : {}), document: { ...document, attachments: items.map(({ id }) => id) }, files };
}
