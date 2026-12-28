"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { Search } from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Input } from "@/src/components/ui/input";
import { Popover, PopoverAnchor, PopoverContent } from "@/src/components/ui/popover";
import type { ProductOption } from "./movement-report-domain";

const maxVisible = 100;

/** Text box that suggests stock products. Free text stays allowed for products that are not in stock. */
export function MovementProductCombobox({ label, placeholder, value, products, loadError, onRetry, onChange, onPick }: {
  label: string; placeholder: string; value: string; products: ProductOption[] | null; loadError: string;
  onRetry: () => void; onChange: (value: string) => void; onPick: (product: ProductOption) => void;
}) {
  const listId = useId();
  const input = useRef<HTMLInputElement>(null);
  const activeOption = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  // Until the user types, show every product, not only those matching the value already chosen.
  const [typed, setTyped] = useState(false);
  const [active, setActive] = useState(-1);
  const keyword = open && typed ? value.trim().toLowerCase() : "";
  const matches = open ? (products ?? []).filter((item) => `${item.code} ${item.name}`.toLowerCase().includes(keyword)) : [];
  const visible = matches.slice(0, maxVisible);

  useEffect(() => { activeOption.current?.scrollIntoView({ block: "nearest" }); }, [active]);

  function show() { if (!open) { setTyped(false); setActive(-1); setOpen(true); } }
  function pick(product: ProductOption) { onPick(product); setOpen(false); }
  function handleKey(event: KeyboardEvent) {
    if (event.nativeEvent.isComposing) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!open) { show(); return; }
      const step = event.key === "ArrowDown" ? 1 : -1;
      setActive((current) => Math.max(0, Math.min(visible.length - 1, current + step)));
    } else if (event.key === "Enter" && open && visible[active]) {
      event.preventDefault();
      pick(visible[active]);
    }
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div className="relative">
          <Input ref={input} role="combobox" aria-label={label} aria-expanded={open} aria-controls={open ? listId : undefined} aria-autocomplete="list"
            aria-activedescendant={open && visible[active] ? `${listId}-${active}` : undefined} autoComplete="off" placeholder={placeholder} className="pr-11" title={value || undefined}
            value={value} onClick={show} onKeyDown={handleKey}
            onChange={(event) => { onChange(event.currentTarget.value); setTyped(true); setActive(-1); setOpen(true); }} />
          <span aria-hidden className="pointer-events-none absolute inset-y-2 right-0 flex items-center border-l px-2.5 text-muted-foreground"><Search className="size-4" /></span>
        </div>
      </PopoverAnchor>
      <PopoverContent align="start" className="factory-itech-theme w-[min(36rem,calc(100vw-2rem))] p-1"
        onOpenAutoFocus={(event) => event.preventDefault()} onCloseAutoFocus={(event) => event.preventDefault()}
        onInteractOutside={(event) => { if (input.current?.contains(event.target as Node)) event.preventDefault(); }}>
        {loadError ? (
          <div role="alert" className="flex items-center gap-2 p-2 text-sm text-danger">{loadError}<Button type="button" size="sm" variant="outline" onClick={onRetry}>ลองใหม่</Button></div>
        ) : (
          <p role="status" className="px-2 py-1.5 text-xs text-muted-foreground">
            {products === null ? "กำลังโหลดสต็อกสินค้า..." : !matches.length ? "ไม่พบในสต็อกสินค้า ใช้ข้อความที่พิมพ์ได้"
              : `สต็อกสินค้า ${matches.length} รายการ${matches.length > maxVisible ? ` แสดง ${maxVisible} รายการแรก พิมพ์เพื่อค้นหา` : ""}`}
          </p>
        )}
        <div id={listId} role="listbox" aria-label="สต็อกสินค้า" className="max-h-72 overflow-y-auto">
          {visible.map((item, index) => (
            <Button key={JSON.stringify([item.code, item.name])} ref={index === active ? activeOption : undefined} id={`${listId}-${index}`} type="button" variant="ghost" role="option" tabIndex={-1}
              aria-selected={index === active} className="h-auto w-full justify-start gap-3 whitespace-normal px-2 py-1.5 text-left font-normal aria-selected:bg-accent"
              onMouseDown={(event) => event.preventDefault()} onClick={() => pick(item)}>
              <span className="w-28 shrink-0 break-words font-medium">{item.code || "-"}</span>
              <span className="min-w-0 flex-1 break-words">{item.name}</span>
              <span className="shrink-0 text-xs text-muted-foreground">{item.unit}</span>
            </Button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}
