"use client";
import Image from "next/image";
import { usePathname } from "next/navigation";
import { moduleUrl } from "@/src/lib/factory-path";
import { CloudUpload, FileText, X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { SectionCard } from "@/src/components/factory/patterns";
import { Button } from "@/src/components/ui/button";
import { attachmentLimit, isAttachmentMime, MAX_ATTACHMENTS, type SampleLogAttachment } from "./submission_log_attachment_contract";

function AttachmentPreview({ item, documentId }: { item: SampleLogAttachment; documentId: string }) {
  const pathname = usePathname();
  const [localUrl, setLocalUrl] = useState("");
  const file = item.file;
  useEffect(() => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => { if (typeof reader.result === "string") setLocalUrl(reader.result); };
    reader.readAsDataURL(file);
    return () => { if (reader.readyState === FileReader.LOADING) reader.abort(); };
  }, [file]);
  const url = file ? localUrl : moduleUrl(`/api/sample-submission-log/attachments?documentId=${encodeURIComponent(documentId)}&attachmentId=${encodeURIComponent(item.id)}`,pathname);
  return (
    <a href={url || undefined} target={file ? undefined : "_blank"} download={file ? item.name : undefined} rel="noreferrer" aria-label={`เปิด ${item.name}`} className="flex min-w-0 flex-1 items-center gap-3 rounded-md focus-visible:outline-2">
      <span className="relative flex size-14 shrink-0 items-center justify-center overflow-hidden rounded border bg-muted/30">
        {item.mime.startsWith("image/") && url ? <Image src={url} alt="" fill unoptimized className="object-cover" /> : <FileText className="size-6 text-muted-foreground" />}
      </span>
      <span className="min-w-0 flex-1"><span className="block truncate text-sm font-medium" title={item.name}>{item.name}</span><span className="block text-xs text-muted-foreground">{item.size < 1024 * 1024 ? `${Math.ceil(item.size / 1024)} KB` : `${(item.size / 1024 / 1024).toFixed(2)} MB`}</span></span>
    </a>
  );
}
export function SubmissionLogAttachments({ documentId, items, onChange, disabled }: { documentId: string; items: SampleLogAttachment[]; onChange?: (items: SampleLogAttachment[]) => void; disabled: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  const [error, setError] = useState("");
  const locked = disabled || !onChange;
  function add(files: File[]) {
    if (locked || !onChange || !files.length) return;
    const next: SampleLogAttachment[] = [...items];
    for (const file of files) {
      if (!isAttachmentMime(file.type)) { setError("รองรับเฉพาะ JPG, PNG, WEBP และ PDF"); return; }
      next.push({ id: crypto.randomUUID(), name: file.name, mime: file.type, size: file.size, file });
    }
    const issue = attachmentLimit(next);
    if (issue) { setError(issue); return; }
    setError(""); onChange(next);
  }
  return (
    <SectionCard title="แนบรูปและเอกสาร" subtitle="แนบรูปภาพหรือเอกสารประกอบการนำส่งตัวอย่าง">
      {onChange && <>
        <input ref={input} type="file" multiple accept="image/jpeg,image/png,image/webp,application/pdf" className="sr-only" tabIndex={-1} disabled={locked || items.length >= MAX_ATTACHMENTS} aria-label="เลือกไฟล์แนบ" onChange={event => { add(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
        <button type="button" disabled={locked || items.length >= MAX_ATTACHMENTS} aria-describedby={id} onClick={() => input.current?.click()} onDragOver={event => event.preventDefault()} onDrop={event => { event.preventDefault(); add(Array.from(event.dataTransfer.files)); }} className="flex w-full flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-primary/40 bg-primary/5 px-4 py-7 text-center transition-colors hover:bg-primary/10 focus-visible:outline-2 disabled:cursor-not-allowed disabled:opacity-60">
          <CloudUpload className="size-8 text-primary" />
          <span className="text-sm font-medium">คลิกเพื่อแนบไฟล์ หรือ ลากและวางไฟล์ที่นี่</span>
          <span id={id} className="text-xs text-muted-foreground">รองรับ JPG, PNG, WEBP และ PDF · สูงสุด 5 ไฟล์ · 5 MB ต่อไฟล์ · รวมไม่เกิน 20 MB</span>
        </button>
        {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      </>}
      <p className="mt-3 text-sm font-medium">ไฟล์ที่แนบ ({items.length}/{MAX_ATTACHMENTS})</p>
      {items.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">ไม่มีไฟล์แนบ</p> : <div className="mt-2 grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {items.map(item => <div key={item.id} className="flex min-w-0 items-center gap-2 rounded-lg border p-2">
          <AttachmentPreview item={item} documentId={documentId} />
          {onChange && <Button type="button" variant="ghost" size="icon" disabled={locked} aria-label={`ลบ ${item.name}`} onClick={() => { setError(""); onChange(items.filter(entry => entry.id !== item.id)); }}><X className="size-4" /></Button>}
        </div>)}
      </div>}
    </SectionCard>
  );
}
