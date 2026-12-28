"use client";
import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import { useId, useState, type ReactNode } from "react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Textarea } from "../ui/textarea";
import { Label } from "../ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogClose,
} from "../ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../ui/alert-dialog";
export interface FormField {
  name: string;
  label: string;
  type?: "text" | "textarea" | "date" | "datetime-local" | "number";
  value?: string;
  min?: string;
  step?: string;
  required?: boolean;
}
export function FormDialog({
  title,
  description,
  trigger,
  fields,
  onSubmit,
  submitLabel = "บันทึก",
  destructive = false,
  validate,
  thaiDates = false,
}: {
  title: string;
  description: string;
  trigger: ReactNode;
  fields: FormField[];
  onSubmit: (values: Record<string, string>) => void;
  submitLabel?: string;
  destructive?: boolean;
  validate?: (values: Record<string, string>) => string | null;
  thaiDates?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const id = useId();
  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        setOpen(v);
        setError("");
      }}
    >
      <DialogTrigger asChild>{trigger}</DialogTrigger>
      <DialogContent className="max-h-[85dvh] overflow-y-auto bg-surface">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        <form
          className="space-y-5"
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const values = Object.fromEntries(
              fields.map((f) => [
                f.name,
                String(data.get(f.name) ?? "").trim(),
              ]),
            );
            if (fields.some((f) => f.required && !values[f.name])) {
              setError("กรุณากรอกข้อมูลที่จำเป็นให้ครบ");
              return;
            }
            if (
              fields.some(
                (f) =>
                  f.type === "number" &&
                  (!Number.isFinite(Number(values[f.name])) ||
                    Number(values[f.name]) < Number(f.min ?? 0)),
              )
            ) {
              setError("กรุณาระบุจำนวนที่ถูกต้อง");
              return;
            }
            const validationError = validate?.(values);
            if (validationError) {
              setError(validationError);
              return;
            }
            onSubmit(values);
            setOpen(false);
          }}
        >
          {fields.map((f) => (
            <div key={f.name} className="space-y-2">
              <Label htmlFor={`${id}-${f.name}`}>
                {f.label}
                {f.required && <span className="text-danger"> *</span>}
              </Label>
              {f.type === "textarea" ? (
                <Textarea
                  id={`${id}-${f.name}`}
                  name={f.name}
                  defaultValue={f.value}
                  required={f.required}
                  rows={3}
                />
              ) : (
                (thaiDates && (f.type === "date" || f.type === "datetime-local") ? <ThaiDateInput id={`${id}-${f.name}`} name={f.name} type={f.type} defaultValue={f.value} required={f.required} min={f.min} step={f.step} /> : <Input
                  id={`${id}-${f.name}`}
                  name={f.name}
                  type={f.type ?? "text"}
                  defaultValue={f.value}
                  required={f.required}
                  min={f.min}
                  step={f.step}
                />)
              )}
            </div>
          ))}
          {error && (
            <p role="alert" className="text-danger">
              {error}
            </p>
          )}
          <p className="text-xs text-muted-foreground">
            สาธิต UI เท่านั้น · ไม่ส่งข้อมูลไปยังระบบจริง
          </p>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="outline">
                ยกเลิก
              </Button>
            </DialogClose>
            <Button
              type="submit"
              variant={destructive ? "destructive" : "default"}
            >
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ConfirmDialog({
  title,
  description,
  trigger,
  onConfirm,
  live = false,
  variant = "default",
  confirmLabel,
  cancelLabel = "ยกเลิก",
  confirmDisabled = false,
  open,
  onOpenChange,
  onCloseAutoFocus,
}: {
  title: string;
  description: ReactNode;
  trigger?: ReactNode;
  onConfirm: () => void;
  live?: boolean;
  variant?: "default" | "destructive";
  confirmLabel?: string;
  cancelLabel?: string;
  confirmDisabled?: boolean;
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /** Puts the focus back when the button that opened the dialog is gone, such as an item of a closed menu. */
  onCloseAutoFocus?: (event: Event) => void;
}) {
  const isDestructive = variant === "destructive";

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {trigger && <AlertDialogTrigger asChild>{trigger}</AlertDialogTrigger>}

      <AlertDialogContent
        appearance={variant}
        className={isDestructive ? undefined : "bg-surface"}
        onCloseAutoFocus={onCloseAutoFocus}
      >
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>
            {description}
            {!live && " · เปลี่ยนเฉพาะ demo state"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>{cancelLabel}</AlertDialogCancel>
          <AlertDialogAction
            variant={isDestructive ? "destructive" : "default"}
            disabled={confirmDisabled}
            onClick={onConfirm}
          >
            {confirmLabel ?? (isDestructive ? "ลบเอกสาร" : "ยืนยัน")}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** Asks before leaving a form that holds changes that are not saved. */
export function LeaveFormDialog({
  open,
  onOpenChange,
  onConfirm,
  description = "ข้อมูลที่กรอกหรือแก้ไขไว้ยังไม่ได้บันทึก หากกลับไปแล้วเปิดเอกสารอื่น ข้อมูลอาจหายไป",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: () => void;
  description?: string;
}) {
  return (
    <ConfirmDialog
      live
      variant="destructive"
      open={open}
      onOpenChange={onOpenChange}
      title="กลับประวัติโดยไม่บันทึก?"
      description={description}
      cancelLabel="กรอกต่อ"
      confirmLabel="กลับประวัติ"
      onConfirm={onConfirm}
    />
  );
}

export interface DeleteBlockedReferenceItem {
  id: string;
  name: string;
  code?: string;
  documentNumber?: string;
}

export interface DeleteBlockedReferenceGroup {
  id: string;
  pageName: string;
  count: number;
  items: readonly DeleteBlockedReferenceItem[];
}

export interface DeleteBlockedDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  itemName: string;
  itemCode?: string;
  references: readonly DeleteBlockedReferenceGroup[];
}

export function DeleteBlockedDialog({
  open,
  onOpenChange,
  itemName,
  itemCode,
  references,
}: DeleteBlockedDialogProps) {
  const totalCount = references.reduce(
    (total, reference) => total + reference.count,
    0,
  );

  return (
    <AlertDialog
      open={open}
      onOpenChange={onOpenChange}
    >
      <AlertDialogContent
        appearance="destructive"
        className="max-h-[85dvh] overflow-y-auto data-[size=default]:sm:max-w-lg"
      >
        <AlertDialogHeader>
          <AlertDialogTitle>
            ไม่สามารถลบข้อมูลได้
          </AlertDialogTitle>

          <AlertDialogDescription>
            ข้อมูลนี้ถูกนำไปใช้งานในรายการอื่นของระบบ
          </AlertDialogDescription>
        </AlertDialogHeader>

        <div className="min-w-0 space-y-4 text-left text-gray-900">
          {/* Selected master item */}
          <section className="space-y-1 rounded-lg border border-gray-200 bg-gray-50 p-3">
            <p className="text-xs font-medium text-gray-500">
              ข้อมูลที่ต้องการลบ
            </p>

            <p className="wrap-break-word text-sm font-semibold">
              {itemName}
            </p>

            {itemCode && (
              <p className="wrap-break-word text-xs text-gray-600">
                รหัส: {itemCode}
              </p>
            )}
          </section>

          {/* Reference summary */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold">
              รายการที่เกี่ยวข้อง
            </h3>

            <span className="text-xs text-gray-500">
              ทั้งหมด {totalCount.toLocaleString("th-TH")} รายการ
            </span>
          </div>

          {/* Reference groups */}
          <div className="max-h-[35dvh] space-y-3 overflow-y-auto pr-1">
            {references.map((reference) => (
              <section
                key={reference.id}
                className="overflow-hidden rounded-lg border border-gray-200"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 bg-gray-50 px-3 py-2.5">
                  <h4 className="wrap-break-word text-sm font-semibold">
                    {reference.pageName}
                  </h4>

                  <span className="shrink-0 text-xs text-gray-500">
                    {reference.count.toLocaleString("th-TH")} รายการ
                  </span>
                </div>

                <div className="divide-y divide-gray-100">
                  {reference.items.map((item) => (
                    <div
                      key={item.id}
                      className="space-y-1 px-3 py-2.5"
                    >
                      <p className="wrap-break-word text-sm font-medium">
                        {item.name}
                      </p>

                      {item.code && (
                        <p className="wrap-break-word text-xs text-gray-600">
                          รหัส: {item.code}
                        </p>
                      )}

                      {item.documentNumber && (
                        <p className="wrap-break-word text-xs text-gray-600">
                          เลขที่เอกสาร: {item.documentNumber}
                        </p>
                      )}
                    </div>
                  ))}

                  {reference.items.length === 0 && (
                    <p className="px-3 py-3 text-xs text-gray-500">
                      ไม่พบรายละเอียดรายการเพิ่มเติม
                    </p>
                  )}
                </div>

                {reference.count > reference.items.length && (
                  <p className="border-t border-gray-200 px-3 py-2 text-xs text-gray-500">
                    แสดง {reference.items.length.toLocaleString("th-TH")} จาก{" "}
                    {reference.count.toLocaleString("th-TH")} รายการ
                  </p>
                )}
              </section>
            ))}

            {references.length === 0 && (
              <p className="rounded-lg border border-dashed border-gray-200 p-3 text-sm text-gray-500">
                ยังไม่มีรายละเอียดการอ้างอิงเพิ่มเติม
              </p>
            )}
          </div>
        </div>

        <AlertDialogFooter>
          <AlertDialogAction
            variant="destructive"
            className="min-w-28"
          >
            รับทราบ
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
