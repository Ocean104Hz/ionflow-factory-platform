"use client";

import { ThaiDateInput } from "@/src/components/ui/thai-date-input";
import Link from "@/src/components/factory/business-navigation";
import {
  useEffect,
  useId,
  useRef,
  useState,
  type PointerEvent,
  type ReactNode,
} from "react";
import { clampColumnWidth, fillColumnWidths } from "./history-table-widths";
import {
  selectionColumnLayout,
  useHistorySelection,
  type HistorySelection,
} from "./history-selection";
import {
  ArrowLeft,
  Inbox,
  AlertCircle,
  RefreshCw,
  Search,
  Columns3,
  RotateCcw,
  ChevronLeft,
  ChevronRight,
  ChevronsLeft,
  ChevronsRight,
  Plus,
} from "lucide-react";
import { Button } from "../ui/button";
import { ConfirmDialog, LeaveFormDialog } from "./confirm-dialog";
import { Badge } from "../ui/badge";
import {
  Breadcrumb,
  BreadcrumbList,
  BreadcrumbItem,
  BreadcrumbLink,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from "../ui/breadcrumb";
import { Popover, PopoverTrigger, PopoverContent } from "../ui/popover";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "../ui/dropdown-menu";
import { Alert, AlertTitle, AlertDescription } from "../ui/alert";
import {
  Empty,
  EmptyHeader,
  EmptyMedia,
  EmptyTitle,
  EmptyDescription,
  EmptyContent,
} from "../ui/empty";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from "../ui/card";
import { Input } from "../ui/input";
import ThaiBuddhistDatePicker from "../ui/thai-buddhist-date-picker";
import { Label } from "../ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../ui/select";
import { Skeleton } from "../ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { statusTones, type Tone } from "@/src/lib/constants/status";
import { cn } from "@/src/lib/utils";

export const FactoryFooter: (props: {
  className?: string;
  live?: boolean;
}) => null = () => null;

export function PageHeader({
  title,
  description,
  parent,
  actions,
}: {
  title: string;
  description?: string;
  parent?: { title: string; href: string };
  actions?: ReactNode;
}) {
  return (
    <div className="factory-page-header space-y-2">
      {parent && (
        <Breadcrumb>
          <BreadcrumbList className="text-xs">
            <BreadcrumbItem>
              <BreadcrumbLink asChild>
                <Link href={parent.href}>{parent.title}</Link>
              </BreadcrumbLink>
            </BreadcrumbItem>
            <BreadcrumbSeparator />
            <BreadcrumbItem>
              <BreadcrumbPage>{title}</BreadcrumbPage>
            </BreadcrumbItem>
          </BreadcrumbList>
        </Breadcrumb>
      )}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-start">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && (
            <p className="mt-2 max-w-2xl leading-relaxed text-muted-foreground">
              {description}
            </p>
          )}
        </div>
        {actions && (
          <div className="no-print flex flex-wrap gap-2">{actions}</div>
        )}
      </div>
    </div>
  );
}
export function BackButton({ href }: { href: string }) {
  return (
    <Button variant="outline" asChild>
      <Link href={href}>
        <ArrowLeft />
        กลับรายการ
      </Link>
    </Button>
  );
}
export function DocumentViewActions({
  showingForm,
  createLabel = "สร้างเอกสาร",
  disabled,
  confirmCreate = false,
  unsaved = false,
  unsavedMessage,
  onCreate,
  onHistory,
}: {
  showingForm: boolean;
  createLabel?: string;
  disabled?: boolean;
  confirmCreate?: boolean;
  /** Asks before going back while the form holds changes that are not saved. */
  unsaved?: boolean;
  unsavedMessage?: string;
  onCreate: () => void;
  onHistory: () => void;
}) {
  const [leaving, setLeaving] = useState(false);
  if (showingForm) {
    return (
      <>
        <Button
          type="button"
          variant="outline"
          disabled={disabled}
          onClick={() => (unsaved ? setLeaving(true) : onHistory())}
        >
          <ArrowLeft aria-hidden="true" />
          กลับประวัติ
        </Button>
        <LeaveFormDialog
          open={leaving}
          onOpenChange={setLeaving}
          description={unsavedMessage}
          onConfirm={onHistory}
        />
      </>
    );
  }
  const createButton = (
    <Button
      type="button"
      variant="outline"
      disabled={disabled}
      onClick={confirmCreate ? undefined : onCreate}
    >
      <Plus aria-hidden="true" />
      {createLabel}
    </Button>
  );
  return confirmCreate ? (
    <ConfirmDialog
      live
      title="สร้างเอกสารใหม่?"
      description="ข้อมูลที่แก้ไขและยังไม่บันทึกในฟอร์มปัจจุบันจะถูกแทนที่"
      trigger={createButton}
      onConfirm={onCreate}
    />
  ) : (
    createButton
  );
}
export function RefreshButton({ onClick }: { onClick?: () => void }) {
  const [message, setMessage] = useState("");
  return (
    <div className="flex items-center gap-2">
      <span role="status" className="text-xs text-muted-foreground">
        {message}
      </span>
      <Button
        variant="outline"
        onClick={() => {
          onClick?.();
          setMessage("อัปเดตข้อมูล demo แล้ว");
        }}
      >
        <RefreshCw />
        รีเฟรช
      </Button>
    </div>
  );
}
const tones: Record<Tone, string> = {
  neutral: "border-border bg-muted text-muted-foreground",
  info: "border-info/20 bg-info/8 text-info",
  warning: "border-warning/20 bg-warning/8 text-warning",
  success: "border-success/20 bg-success/8 text-success",
  destructive: "border-danger/20 bg-danger/8 text-danger",
};
export function StatusBadge({
  children,
  tone,
}: {
  children: string;
  tone?: Tone;
}) {
  return (
    <Badge
      variant="outline"
      className={cn(
        "rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap",
        tones[tone ?? statusTones[children] ?? "neutral"],
      )}
    >
      {children}
    </Badge>
  );
}
export function SectionCard({
  title,
  subtitle,
  action,
  children,
  className,
  contentClassName,
}: {
  title: string;
  subtitle?: string;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
  contentClassName?: string;
}) {
  return (
    <Card
      className={cn(
        "factory-section gap-4 overflow-hidden border py-5 shadow-none",
        className,
      )}
    >
      <CardHeader className="flex flex-col gap-2 px-5 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <CardTitle className="text-base leading-relaxed">
            <h2>{title}</h2>
          </CardTitle>
          {subtitle && (
            <CardDescription className="mt-1 leading-relaxed">
              {subtitle}
            </CardDescription>
          )}
        </div>
        {action && (
          <div className="no-print flex flex-wrap gap-2">{action}</div>
        )}
      </CardHeader>
      <CardContent className={cn("px-5", contentClassName)}>
        {children}
      </CardContent>
    </Card>
  );
}
export function InfoRow({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <div className="min-w-0 space-y-1.5">
      <dt className="text-xs text-muted-foreground">{label}</dt>
      <dd className="wrap-break-word font-medium leading-relaxed">
        {children}
      </dd>
    </div>
  );
}
export function InfoGrid({ children }: { children: ReactNode }) {
  return (
    <dl className="grid gap-x-6 gap-y-5 sm:grid-cols-2 xl:grid-cols-4">
      {children}
    </dl>
  );
}
export function EmptyState({
  title = "ไม่พบรายการ",
  description = "ลองเปลี่ยนตัวกรองหรือค้นหาด้วยคำอื่น",
  action,
}: {
  title?: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <Empty className="px-4 py-14">
      <EmptyHeader>
        <EmptyMedia>
          <Inbox className="size-9 text-muted-foreground" />
        </EmptyMedia>
        <EmptyTitle>{title}</EmptyTitle>
        <EmptyDescription>{description}</EmptyDescription>
      </EmptyHeader>
      {action && <EmptyContent>{action}</EmptyContent>}
    </Empty>
  );
}
export function ErrorState({ retry }: { retry?: () => void }) {
  return (
    <Alert variant="destructive" className="border-danger/20 bg-danger/5 p-5">
      <AlertCircle className="text-danger" />
      <AlertTitle>ไม่สามารถแสดงข้อมูลได้</AlertTitle>
      <AlertDescription className="mt-1 text-xs">
        ตัวอย่างสถานะผิดพลาด · ไม่มีการเรียก API
      </AlertDescription>
      {retry && (
        <Button
          variant="outline"
          className="col-start-2 mt-3 w-fit"
          onClick={retry}
        >
          ลองใหม่
        </Button>
      )}
    </Alert>
  );
}
export function LoadingState() {
  return (
    <div role="status" aria-label="กำลังโหลด" className="space-y-4 p-5">
      <span className="sr-only">กำลังโหลดข้อมูล</span>
      {[1, 2, 3, 4].map((n) => (
        <Skeleton key={n} className="h-10 w-full" />
      ))}
    </div>
  );
}
export interface Column<T> {
  key: string;
  label: string;
  header?: ReactNode;
  groupLabel?: string;
  hideable?: boolean;
  headerClassName?: string;
  fitInputValue?: boolean;
  cellProps?: (
    row: T,
    visibleColumns: readonly Column<T>[],
  ) => {
    colSpan?: number;
    rowHeader?: boolean;
    className?: string;
    title?: string;
  };
  render: (row: T, index: number) => ReactNode;
  numeric?: boolean;
  width?: number;
  minWidth?: number;
  maxWidth?: number;
  fixedWidth?: boolean;
  textOverflow?: "ellipsis" | "wrap";
}

export function FactoryDataTable<T>({
  columns: dataColumns,
  rows,
  rowKey,
  rowState,
  rowClassName,
  pagination,
  state = "normal",
  retry,
  minWidth = 1000,
  variant = "default",
  emptyMessage,
  selection,
}: {
  columns: Column<T>[];
  rows: T[];
  rowKey: (row: T) => string;
  rowState?: (row: T) => "selected" | undefined;
  rowClassName?: (row: T) => string;
  pagination?: ReactNode;
  state?: "normal" | "loading" | "error";
  retry?: () => void;
  minWidth?: number;
  variant?: "default" | "history";
  emptyMessage?: string;
  /** Adds the checkbox and # columns, and Excel export of the ticked rows. */
  selection?: HistorySelection<T>;
}) {
  const picker = useHistorySelection(selection, rows, rowKey);
  const columns: Column<T>[] = selection
    ? [
        {
          ...selectionColumnLayout,
          key: "select",
          label: "เลือก",
          header: picker.headerCheckbox,
          cellProps: () => ({ className: "px-2" }),
          textOverflow: "wrap",
          render: picker.rowCheckbox,
        },
        {
          ...selectionColumnLayout,
          key: "row-number",
          label: "#",
          cellProps: () => ({ className: "px-2 tabular-nums" }),
          render: (row) => picker.rowNumber(row),
        },
        ...dataColumns,
      ]
    : dataColumns;
  const [hidden, setHidden] = useState<string[]>([]);
  const [widths, setWidths] = useState<Record<string, number>>({});
  const [viewportWidth, setViewportWidth] = useState(0);
  const [resizing, setResizing] = useState<string | null>(null);
  const drag = useRef<{
    key: string;
    pointerId: number;
    startX: number;
    startWidth: number;
  } | null>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const isHistory = variant === "history";
  useEffect(() => {
    const element = viewport.current;
    if (!isHistory || !element) return;
    const measure = () => setViewportWidth(element.clientWidth);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [isHistory]);

  const visible = isHistory
    ? columns.filter(
        ({ key, hideable }) => hideable === false || !hidden.includes(key),
      )
    : columns;
  const visibleColumns = visible.length ? visible : columns;
  const hasGroups = visibleColumns.some((column) => Boolean(column.groupLabel));
  const headerBlocks: { label?: string; columns: Column<T>[] }[] = [];
  for (const column of visibleColumns) {
    const previous = headerBlocks[headerBlocks.length - 1];
    if (column.groupLabel && previous?.label === column.groupLabel) {
      previous.columns.push(column);
    } else {
      headerBlocks.push({ label: column.groupLabel, columns: [column] });
    }
  }
  const columnLabel = (column: Column<T>) =>
    column.groupLabel ? `${column.groupLabel} · ${column.label}` : column.label;
  const isGroupStart = (column: Column<T>, index: number) =>
    Boolean(
      column.groupLabel &&
      visibleColumns[index - 1]?.groupLabel !== column.groupLabel,
    );
  const defaultWidth = Math.ceil(minWidth / Math.max(1, dataColumns.length));
  const fittedWidths = isHistory
    ? fillColumnWidths(
        visibleColumns.map((column) => ({
          ...column,
          width: column.width ?? defaultWidth,
        })),
        widths,
        viewportWidth,
      )
    : {};
  const tableWidth = visibleColumns.reduce(
    (total, column) => total + (fittedWidths[column.key] ?? 0),
    0,
  );
  const resize = (column: Column<T>, requested: number) => {
    setWidths({
      ...widths,
      ...fittedWidths,
      [column.key]: clampColumnWidth(column, requested),
    });
  };
  const stopResize = (event: PointerEvent<HTMLElement>) => {
    if (drag.current?.pointerId !== event.pointerId) return;
    drag.current = null;
    setResizing(null);
    if (event.currentTarget.hasPointerCapture(event.pointerId)) {
      event.currentTarget.releasePointerCapture(event.pointerId);
    }
  };
  const autoFit = (column: Column<T>) => {
    if (!table.current) return;
    const probe = document.createElement("div");
    Object.assign(probe.style, {
      position: "fixed",
      left: "-100000px",
      top: "0",
      visibility: "hidden",
      width: "max-content",
    });
    probe.setAttribute("aria-hidden", "true");
    document.body.append(probe);
    let width = 0;
    try {
      for (const cell of table.current.querySelectorAll<HTMLElement>(
        "[data-column-key]",
      )) {
        if (cell.dataset.columnKey !== column.key) continue;
        const content = cell.querySelector<HTMLElement>(
          "[data-history-content]",
        );
        if (!content) continue;
        const clone = content.cloneNode(true) as HTMLElement;
        const input = column.fitInputValue
          ? content.querySelector("input")
          : null;
        const computed = window.getComputedStyle(input ?? content);
        if (input) clone.textContent = input.value || input.placeholder || " ";
        Object.assign(clone.style, {
          width: "max-content",
          maxWidth: "none",
          whiteSpace: "nowrap",
          overflow: "visible",
          font: computed.font,
          letterSpacing: computed.letterSpacing,
        });
        probe.replaceChildren(clone);
        const cellStyle = window.getComputedStyle(cell);
        const padding =
          parseFloat(cellStyle.paddingLeft) +
          parseFloat(cellStyle.paddingRight);
        const inputPadding = input
          ? parseFloat(computed.paddingLeft) + parseFloat(computed.paddingRight)
          : 0;
        width = Math.max(
          width,
          clone.getBoundingClientRect().width + padding + inputPadding,
        );
      }
    } finally {
      probe.remove();
    }
    resize(column, Math.ceil(width + 16));
  };

  const renderColumnHead = (c: Column<T>, rowSpan?: number) => (
    <TableHead
      key={c.key}
      scope="col"
      rowSpan={rowSpan}
      data-column-key={c.key}
      className={cn(
        "h-10 px-4 text-xs font-medium whitespace-nowrap",
        isHistory && "relative pr-6",
        c.numeric && "text-right",
        isGroupStart(c, visibleColumns.indexOf(c)) && "border-l",
        c.headerClassName,
      )}
    >
      {isHistory ? (
        <span
          data-history-content
          className="block truncate"
          title={c.header ? undefined : c.label}
        >
          {c.header ?? c.label}
        </span>
      ) : (
        (c.header ?? c.label)
      )}
      {isHistory && (
        <span
          role="separator"
          tabIndex={state === "loading" ? -1 : 0}
          aria-orientation="vertical"
          aria-valuemin={clampColumnWidth(c, 0)}
          aria-valuemax={clampColumnWidth(c, Infinity)}
          aria-valuenow={fittedWidths[c.key]}
          aria-disabled={state === "loading"}
          aria-label={`ปรับความกว้างคอลัมน์ ${columnLabel(c)}`}
          title="ลากหรือใช้ลูกศรซ้าย/ขวา · ดับเบิลคลิกหรือ Enter เพื่อปรับพอดี · Home เพื่อคืนค่า"
          className="factory-column-resize"
          data-resizing={resizing === c.key}
          onDoubleClick={() => {
            if (state !== "loading") autoFit(c);
          }}
          onPointerDown={(event) => {
            if (state === "loading" || event.button !== 0) return;
            event.preventDefault();
            event.stopPropagation();
            drag.current = {
              key: c.key,
              pointerId: event.pointerId,
              startX: event.clientX,
              startWidth: fittedWidths[c.key],
            };
            event.currentTarget.setPointerCapture(event.pointerId);
            setResizing(c.key);
          }}
          onPointerMove={(event) => {
            const current = drag.current;
            if (
              state === "loading" ||
              current?.key !== c.key ||
              current.pointerId !== event.pointerId
            )
              return;
            resize(c, current.startWidth + event.clientX - current.startX);
          }}
          onPointerUp={stopResize}
          onPointerCancel={stopResize}
          onLostPointerCapture={stopResize}
          onKeyDown={(event) => {
            if (
              state === "loading" ||
              !["ArrowLeft", "ArrowRight", "Home", "Enter"].includes(event.key)
            )
              return;
            event.preventDefault();
            event.stopPropagation();
            if (event.key === "Enter") autoFit(c);
            else
              resize(
                c,
                event.key === "Home"
                  ? (c.width ?? defaultWidth)
                  : fittedWidths[c.key] +
                      (event.key === "ArrowLeft" ? -16 : 16),
              );
          }}
        />
      )}
    </TableHead>
  );

  const renderBodyCells = (row: T, index: number) => {
    let coveredUntil = 0;
    return visibleColumns.flatMap((column, columnIndex) => {
      if (columnIndex < coveredUntil) return [];
      const options = column.cellProps?.(row, visibleColumns);
      const requested = options?.colSpan ?? 1;
      const span = Number.isSafeInteger(requested)
        ? Math.max(1, Math.min(requested, visibleColumns.length - columnIndex))
        : 1;
      coveredUntil = columnIndex + span;
      const props = {
        colSpan: span > 1 ? span : undefined,
        "data-column-key": isHistory && span === 1 ? column.key : undefined,
        className: cn(
          "px-4 py-2.5 align-middle",
          column.numeric && "text-right tabular-nums",
          isGroupStart(column, columnIndex) && "border-l",
          options?.className,
        ),
        title: options?.title,
      };
      const content = isHistory ? (
        <div
          data-history-content
          className={
            column.textOverflow === "wrap"
              ? "overflow-hidden whitespace-normal wrap-anywhere"
              : "truncate"
          }
        >
          {column.render(row, index)}
        </div>
      ) : (
        column.render(row, index)
      );
      return options?.rowHeader
        ? [
            <TableHead key={column.key} scope="row" {...props}>
              {content}
            </TableHead>,
          ]
        : [
            <TableCell key={column.key} {...props}>
              {content}
            </TableCell>,
          ];
    });
  };

  return (
    <>
    {picker.bar}
    <div
      className="factory-table min-w-0 overflow-hidden rounded-xl border bg-surface"
      data-variant={variant}
    >
      {isHistory && (
        <div className="flex flex-wrap gap-2 border-b px-4 py-3">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" size="sm">
                <Columns3 aria-hidden="true" />
                คอลัมน์
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className="max-h-[min(24rem,60dvh)] overflow-y-auto"
            >
              <DropdownMenuItem
                disabled={!hidden.length}
                onSelect={() => setHidden([])}
              >
                แสดงทุกคอลัมน์
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {columns.map((column) => {
                const checked = visibleColumns.includes(column);
                return (
                  <DropdownMenuCheckboxItem
                    key={column.key}
                    checked={checked}
                    disabled={
                      column.hideable === false ||
                      Boolean(column.header) ||
                      column.key === "actions" ||
                      column.label === "จัดการ" ||
                      (checked && visibleColumns.length === 1)
                    }
                    onSelect={(event) => event.preventDefault()}
                    onCheckedChange={(next) =>
                      setHidden((keys) =>
                        next
                          ? keys.filter((key) => key !== column.key)
                          : [...keys, column.key],
                      )
                    }
                  >
                    {columnLabel(column)}
                  </DropdownMenuCheckboxItem>
                );
              })}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="outline"
            size="sm"
            disabled={!Object.keys(widths).length}
            onClick={() => setWidths({})}
          >
            <RotateCcw aria-hidden="true" />
            รีเซ็ตความกว้าง
          </Button>
        </div>
      )}
      <Table
        ref={isHistory ? table : undefined}
        containerProps={{
          ref: isHistory ? viewport : undefined,
          tabIndex: 0,
          role: "region",
          "aria-label": "ตารางข้อมูล เลื่อนแนวนอนเพื่อดูทุกคอลัมน์",
          className:
            "focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        }}
        style={
          isHistory
            ? {
                width: tableWidth,
                minWidth: "100%",
                tableLayout: "fixed",
                borderCollapse: "separate",
                borderSpacing: 0,
              }
            : { minWidth }
        }
      >
        {isHistory &&
          (hasGroups ? (
            headerBlocks.map((block) => (
              <colgroup key={block.columns[0].key}>
                {block.columns.map((column) => (
                  <col
                    key={column.key}
                    style={{ width: fittedWidths[column.key] }}
                  />
                ))}
              </colgroup>
            ))
          ) : (
            <colgroup>
              {visibleColumns.map((column) => (
                <col
                  key={column.key}
                  style={{ width: fittedWidths[column.key] }}
                />
              ))}
            </colgroup>
          ))}
        <TableHeader variant={variant} className="bg-surface-muted">
          <TableRow>
            {hasGroups
              ? headerBlocks.map((block) =>
                  block.label ? (
                    <TableHead
                      key={`group-${block.columns[0].key}`}
                      scope="colgroup"
                      colSpan={block.columns.length}
                      className="border-l text-center font-semibold"
                    >
                      {block.label}
                    </TableHead>
                  ) : (
                    renderColumnHead(block.columns[0], 2)
                  ),
                )
              : visibleColumns.map((column) => renderColumnHead(column))}
          </TableRow>
          {hasGroups && (
            <TableRow>
              {visibleColumns
                .filter((column) => column.groupLabel)
                .map((column) => renderColumnHead(column))}
            </TableRow>
          )}
        </TableHeader>
        <TableBody>
          {state === "normal" && rows.length > 0 ? (
            rows.map((row, index) => (
              <TableRow
                key={rowKey(row)}
                data-state={rowState?.(row) ?? (selection && picker.isSelected(row) ? "selected" : undefined)}
                className={cn("hover:bg-surface-muted", rowClassName?.(row))}
              >
                {renderBodyCells(row, index)}
              </TableRow>
            ))
          ) : (
            <TableRow>
              <TableCell colSpan={visibleColumns.length}>
                {state === "loading" ? (
                  <LoadingState />
                ) : state === "error" ? (
                  <ErrorState retry={retry} />
                ) : (
                  <EmptyState title={emptyMessage} />
                )}
              </TableCell>
            </TableRow>
          )}
        </TableBody>
      </Table>
      {pagination}
    </div>
    </>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onChange,
  variant = "default",
  summary,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number) => void;
  variant?: "default" | "history";
  summary?: ReactNode;
}) {
  const pages = Math.max(1, Math.ceil(total / pageSize));
  if (variant === "history") {
    const current = Math.min(Math.max(page, 1), pages);
    return (
      <div className="factory-history-pagination flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-xs text-muted-foreground">
        <p role="status">
          {summary ??
            (total === 0
              ? "0 รายการ"
              : `${(current - 1) * pageSize + 1}–${Math.min(current * pageSize, total)} / ${total} รายการ`)}
        </p>
        <nav
          aria-label="แบ่งหน้าตาราง"
          className="flex flex-wrap items-center gap-2"
        >
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="rounded-lg"
            aria-label="หน้าแรก"
            disabled={current <= 1}
            onClick={() => onChange(1)}
          >
            <ChevronsLeft aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="rounded-lg"
            aria-label="หน้าก่อนหน้า"
            disabled={current <= 1}
            onClick={() => onChange(current - 1)}
          >
            <ChevronLeft aria-hidden="true" />
          </Button>
          <span
            className="rounded-lg bg-itech-primary/5 px-3 py-2 font-semibold tabular-nums text-itech-primary dark:text-foreground"
            aria-live="polite"
          >
            {current} / {pages}
          </span>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="rounded-lg"
            aria-label="หน้าถัดไป"
            disabled={current >= pages}
            onClick={() => onChange(current + 1)}
          >
            <ChevronRight aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="outline"
            size="icon-sm"
            className="rounded-lg"
            aria-label="หน้าสุดท้าย"
            disabled={current >= pages}
            onClick={() => onChange(pages)}
          >
            <ChevronsRight aria-hidden="true" />
          </Button>
        </nav>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-4 text-xs text-muted-foreground">
      <p>
        {total === 0
          ? "0 รายการ"
          : `${(page - 1) * pageSize + 1}–${Math.min(page * pageSize, total)} จาก ${total} รายการ`}
      </p>
      <nav aria-label="แบ่งหน้าตาราง" className="flex items-center gap-3">
        <Button
          variant="outline"
          size="sm"
          disabled={page <= 1}
          onClick={() => onChange(page - 1)}
        >
          ก่อนหน้า
        </Button>
        <span aria-live="polite">
          หน้า {page} / {pages}
        </span>
        <Button
          variant="outline"
          size="sm"
          disabled={page >= pages}
          onClick={() => onChange(page + 1)}
        >
          ถัดไป
        </Button>
      </nav>
    </div>
  );
}
export function HistoryFilterBar({
  search,
  from,
  to,
  pageSize,
  pageSizeOptions = [5, 10, 20, 50, 100],
  searchPlaceholder,
  dateError,
  onSearchChange,
  onFromChange,
  onToChange,
  onPageSizeChange,
  onClear,
  title,
  filteredCount,
  totalCount,
}: {
  search: string;
  from: string;
  to: string;
  pageSize: number;
  pageSizeOptions?: readonly number[];
  searchPlaceholder: string;
  dateError?: string;
  onSearchChange: (value: string) => void;
  onFromChange: (value: string) => void;
  onToChange: (value: string) => void;
  onPageSizeChange: (value: number) => void;
  onClear?: () => void;
  title?: string;
  filteredCount?: number;
  totalCount?: number;
}) {
  const id = useId();
  const [draft, setDraft] = useState({ search, from, to });
  const invalid = Boolean(draft.from && draft.to && draft.from > draft.to);
  function apply() {
    if (invalid) return;
    onSearchChange(draft.search);
    onFromChange(draft.from);
    onToChange(draft.to);
  }
  function clear() {
    setDraft({ search: "", from: "", to: "" });
    if (onClear) onClear();
    else {
      onSearchChange("");
      onFromChange("");
      onToChange("");
    }
  }
  return (
    <div className="min-w-0 space-y-4">
      <SectionCard
        title={title ?? "ประวัติเอกสาร"}
        subtitle={
          filteredCount !== undefined && totalCount !== undefined
            ? `พบ ${filteredCount} จาก ${totalCount} เอกสาร`
            : undefined
        }
      >
        <form
          className="space-y-3"
          onSubmit={(event) => {
            event.preventDefault();
            apply();
          }}
        >
          <div className="grid items-end gap-4 sm:grid-cols-2 xl:grid-cols-[1.35fr_1fr_1fr_auto]">
            <div className="min-w-0 space-y-2">
              <Label htmlFor={`${id}-search`}>ค้นหา</Label>
              <Input
                id={`${id}-search`}
                value={draft.search}
                placeholder={searchPlaceholder}
                onChange={(event) =>
                  setDraft((current) => ({
                    ...current,
                    search: event.currentTarget.value,
                  }))
                }
              />
            </div>
            <div className="factory-itech-date-filter min-w-0">
              <ThaiBuddhistDatePicker
                label="จากวันที่เอกสาร"
                value={draft.from}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, from: value }))
                }
              />
            </div>
            <div className="factory-itech-date-filter min-w-0">
              <ThaiBuddhistDatePicker
                label="ถึงวันที่เอกสาร"
                value={draft.to}
                onChange={(value) =>
                  setDraft((current) => ({ ...current, to: value }))
                }
                error={
                  invalid
                    ? "วันที่สิ้นสุดต้องไม่น้อยกว่าวันที่เริ่มต้น"
                    : undefined
                }
              />
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <Button type="submit" disabled={invalid}>
                ค้นหา
              </Button>
              <Button type="button" variant="outline" onClick={clear}>
                ล้างตัวกรอง
              </Button>
            </div>
          </div>
          {invalid && (
            <p role="alert" className="text-sm text-danger">
              กรุณาตรวจสอบช่วงวันที่
            </p>
          )}
          {!invalid && dateError && (
            <p role="alert" className="text-sm text-danger">
              {dateError}
            </p>
          )}
        </form>
      </SectionCard>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <p role="status" className="text-sm text-muted-foreground">
          ทั้งหมด{" "}
          <strong className="text-foreground">{filteredCount ?? 0}</strong>{" "}
          เอกสาร
        </p>
        <div className="min-w-36 space-y-2">
          <Label htmlFor={`${id}-size`}>แสดงต่อหน้า</Label>
          <Select
            value={String(pageSize)}
            onValueChange={(value) => onPageSizeChange(Number(value))}
          >
            <SelectTrigger id={`${id}-size`} className="w-full bg-surface">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {pageSizeOptions.map((size) => (
                <SelectItem key={size} value={String(size)}>
                  {size} รายการ
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      </div>
    </div>
  );
}

export interface Filters {
  search: string;
  status: string;
  from: string;
  to: string;
  pageSize: number;
  cancellation: string;
  productType: string;
}
export const defaultFilters: Filters = {
  search: "",
  status: "all",
  from: "",
  to: "",
  pageSize: 10,
  cancellation: "all",
  productType: "all",
};
export function SelectField({
  label,
  value,
  onChange,
  options,
  disabled = false,
  selectContentClassName,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: { value: string; label: string }[];
  disabled?: boolean;
  selectContentClassName?: string;
}) {
  const id = useId();
  return (
    <div className="grid min-w-0 gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger
          id={id}
          className="w-full bg-surface"
          disabled={disabled}
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent className={selectContentClassName}>
          {options.map((o) => (
            <SelectItem key={o.value} value={o.value}>
              {o.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
export function FilterBar({
  statuses,
  onApply,
  production = false,
  product = false,
  thaiDates = false,
}: {
  statuses: string[];
  onApply: (filters: Filters) => void;
  production?: boolean;
  product?: boolean;
  thaiDates?: boolean;
}) {
  const id = useId();
  const [draft, setDraft] = useState<Filters>(defaultFilters);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [filterError, setFilterError] = useState("");
  function apply() {
    // Portal fields are unmounted when closed, so retain their original date validation here.
    if (draft.from && draft.to && draft.to < draft.from) {
      setFilterError("วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น");
      setFiltersOpen(true);
      return;
    }
    setFilterError("");
    onApply(draft);
    setFiltersOpen(false);
  }
  const field = <K extends keyof Filters>(key: K, value: Filters[K]) =>
    setDraft((previous) => ({ ...previous, [key]: value }));
  return (
    <form
      id={`${id}-filters`}
      onSubmit={(e) => {
        e.preventDefault();
        apply();
      }}
      className="factory-filter grid items-end gap-3 sm:grid-cols-2 @[900px]/main:grid-cols-[minmax(160px,1fr)_170px_auto_auto]"
    >
      <div className="grid min-w-0 gap-2">
        <Label htmlFor={`${id}-search`}>ค้นหา</Label>
        <Input
          id={`${id}-search`}
          value={draft.search}
          onChange={(e) => field("search", e.target.value)}
          placeholder="เลขที่เอกสาร ลูกค้า หรือสินค้า"
        />
      </div>
      <SelectField
        label={product ? "สถานะ" : "สถานะเอกสาร"}
        value={draft.status}
        onChange={(v) => field("status", v)}
        options={[
          { value: "all", label: "ทั้งหมด" },
          ...statuses.map((v) => ({ value: v, label: v })),
        ]}
      />
      <Popover open={filtersOpen} onOpenChange={setFiltersOpen}>
        <PopoverTrigger asChild>
          <Button type="button" variant="outline">
            ตัวกรองเพิ่มเติม
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-[min(400px,calc(100vw-32px))]">
          <div className="grid gap-4 sm:grid-cols-2">
            {production && (
              <SelectField
                label="สถานะยกเลิก"
                value={draft.cancellation}
                onChange={(v) => field("cancellation", v)}
                options={[
                  { value: "all", label: "ทั้งหมด" },
                  { value: "none", label: "ไม่มีคำขอยกเลิก" },
                  { value: "pending", label: "รอพิจารณา" },
                ]}
              />
            )}
            {product && (
              <SelectField
                label="ประเภทสินค้า"
                value={draft.productType}
                onChange={(v) => field("productType", v)}
                options={[
                  { value: "all", label: "ทั้งหมด" },
                  ...["วัตถุดิบ", "สินค้าสำเร็จรูป", "บรรจุภัณฑ์"].map((v) => ({
                    value: v,
                    label: v,
                  })),
                ]}
              />
            )}
            <SelectField
              label="จำนวนต่อหน้า"
              value={String(draft.pageSize)}
              onChange={(v) => field("pageSize", Number(v))}
              options={[5, 10, 20].map((n) => ({
                value: String(n),
                label: `${n} รายการ`,
              }))}
            />
            {!product && (
              <>
                {(["from", "to"] as const).map((key) => (
                  <div key={key} className="grid min-w-0 gap-2">
                    <Label htmlFor={`${id}-${key}`}>
                      {key === "from" ? "วันที่เริ่มต้น" : "วันที่สิ้นสุด"}
                    </Label>
                    {thaiDates ? (
                      <ThaiDateInput
                        id={`${id}-${key}`}
                        type="date"
                        form={`${id}-filters`}
                        aria-invalid={!!filterError}
                        aria-describedby={
                          filterError ? `${id}-filter-error` : undefined
                        }
                        value={draft[key]}
                        min={key === "to" ? draft.from : undefined}
                        onValueChange={(nanDateValue) =>
                          field(key, nanDateValue)
                        }
                      />
                    ) : (
                      <Input
                        id={`${id}-${key}`}
                        type="date"
                        form={`${id}-filters`}
                        aria-invalid={!!filterError}
                        aria-describedby={
                          filterError ? `${id}-filter-error` : undefined
                        }
                        value={draft[key]}
                        min={key === "to" ? draft.from : undefined}
                        onChange={(e) => field(key, e.target.value)}
                      />
                    )}
                  </div>
                ))}
              </>
            )}
          </div>
          {filterError && (
            <p
              role="alert"
              id={`${id}-filter-error`}
              className="mt-3 text-sm text-danger"
            >
              {filterError}
            </p>
          )}
          <Button type="button" onClick={apply} className="mt-4 w-full">
            ใช้ตัวกรอง
          </Button>
        </PopoverContent>
      </Popover>
      <div className="flex flex-wrap items-end gap-2">
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            setDraft(defaultFilters);
            setFilterError("");
            onApply(defaultFilters);
          }}
        >
          ล้างตัวกรอง
        </Button>
        <Button type="submit" className="factory-itech-button-primary">
          <Search />
          ค้นหา
        </Button>
      </div>
    </form>
  );
}
