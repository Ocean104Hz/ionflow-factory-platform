// NAN_LAB_ITECH_THEME_V1
"use client";

import {
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
} from "react";

import { ChevronDown, Download, Eye, FileText, Pencil, Printer, Trash2 } from "lucide-react";
import { Button } from "../ui/button";

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";

export function RowActionMenu({
  children,
  label = "จัดการรายการ",
  readOnly = false,
  containsDialog = false,
  triggerId,
  appearance = "default",
  contentClassName,
}: {
  children: ReactNode;
  label?: string;
  readOnly?: boolean;
  containsDialog?: boolean;
  triggerId?: string;
  appearance?: "default" | "itech";
  contentClassName?: string;
}) {
  const [keepMounted, setKeepMounted] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);

  const Icon = readOnly ? Eye : Pencil;
  const isItech = appearance === "itech";

  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (open && containsDialog) {
          setKeepMounted(true);
        }

        if (containsDialog) {
          requestAnimationFrame(() => {
            const active = document.activeElement;

            if (open && active === trigger.current) {
              menu.current
                ?.querySelector<HTMLElement>(
                  '[role="menuitem"]:not([data-disabled])',
                )
                ?.focus();
            } else if (
              !open &&
              (
                active === document.body ||
                menu.current?.contains(active)
              )
            ) {
              trigger.current?.focus();
            }
          });
        }
      }}
    >
      <DropdownMenuTrigger asChild>
        <Button
          ref={trigger}
          id={triggerId}
          type="button"
          variant={isItech ? "outline" : "ghost"}
          size={isItech ? "sm" : "icon"}
          className={
            isItech
              ? "factory-itech-action-trigger"
              : undefined
          }
          aria-label={label}
        >
          {isItech ? (
            <>
              จัดการ
              <ChevronDown
                className="size-3.5"
                aria-hidden="true"
              />
            </>
          ) : (
            <Icon aria-hidden="true" />
          )}
        </Button>
      </DropdownMenuTrigger>

      <DropdownMenuContent
        ref={menu}
        align="end"
        forceMount={keepMounted ? true : undefined}
        onInteractOutside={(event) => {
          // The mounted layer also sees the toggle click as an outside interaction.
          // Let the trigger handle it once, including when reopening the hidden menu.
          const target = event.target;

          if (
            target instanceof Node &&
            trigger.current?.contains(target)
          ) {
            event.preventDefault();
          }
        }}
        className={
          [
            isItech
              ? "factory-itech-action-menu data-[state=closed]:hidden"
              : "min-w-40 data-[state=closed]:hidden",
            contentClassName,
          ].filter(Boolean).join(" ")
        }
      >
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function RowActionItem({
  disabled,
  children,
  ...props
}: ComponentProps<typeof Button>) {
  return (
    <DropdownMenuItem
      asChild
      disabled={disabled}
    >
      <Button
        type="button"
        disabled={disabled}
        variant="ghost"
        size="sm"
        className="w-full justify-start"
        {...props}
      >
        {children}
      </Button>
    </DropdownMenuItem>
  );
}

/** Standard document-history actions. Omitted handlers stay disabled. */
export function DocumentHistoryActions({
  label = "จัดการเอกสาร", disabled = false, readOnly = false,
  onView, onPrint, onEdit, onExport, onDelete, triggerRef, onCloseAutoFocus,
}: {
  label?: string;
  disabled?: boolean;
  readOnly?: boolean;
  onView?: () => void;
  onPrint?: () => void;
  onEdit?: () => void;
  onExport?: () => void;
  onDelete?: () => void;
  triggerRef?: (node: HTMLButtonElement | null) => void;
  onCloseAutoFocus?: ComponentProps<typeof DropdownMenuContent>["onCloseAutoFocus"];
}) {
  const itemClass = "min-h-10 cursor-pointer gap-2.5 rounded-lg px-3 py-2 text-sm focus:bg-muted focus:text-foreground";
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button ref={triggerRef} type="button" variant="outline" size="sm"
          className="h-8 gap-1.5 rounded-lg px-2.5 text-xs font-medium" aria-label={label} disabled={disabled}>
          จัดการ <ChevronDown className="size-3.5" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" sideOffset={8}
        className="w-52 max-w-[calc(100vw-24px)] rounded-xl border bg-popover p-1.5 text-popover-foreground shadow-md"
        onCloseAutoFocus={onCloseAutoFocus}>
        <DropdownMenuItem className={itemClass} disabled={!onView} onSelect={onView}><FileText className="text-current" aria-hidden="true" />ดูรายงาน</DropdownMenuItem>
        <DropdownMenuItem className={itemClass} disabled={!onPrint} onSelect={onPrint}><Printer className="text-current" aria-hidden="true" />พิมพ์เอกสาร</DropdownMenuItem>
        {!readOnly && <DropdownMenuItem className={itemClass} disabled={!onEdit} onSelect={onEdit}><Pencil className="text-current" aria-hidden="true" />แก้ไข</DropdownMenuItem>}
        <DropdownMenuItem className={itemClass} disabled={!onExport} onSelect={onExport} title={!onExport ? "ยังไม่เปิดใช้งานการนำออก Excel" : undefined}><Download className="text-current" aria-hidden="true" />นำออก Excel</DropdownMenuItem>
        {!readOnly && <DropdownMenuItem className={itemClass} variant="destructive" disabled={!onDelete} onSelect={onDelete}><Trash2 aria-hidden="true" />ลบเอกสาร</DropdownMenuItem>}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
