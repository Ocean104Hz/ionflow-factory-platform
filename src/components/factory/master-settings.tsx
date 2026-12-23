"use client";

import {
  RowActionItem,
  RowActionMenu,
} from "@/src/components/factory/row-action-menu";
import { useEffect, useId, useRef, useState } from "react";
import { Plus, Pencil, Trash2 } from "lucide-react";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { Alert, AlertDescription } from "../ui/alert";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "../ui/dialog";
import { ConfirmDialog } from "./confirm-dialog";
import {
  FactoryDataTable,
  Pagination,
  SectionCard,
  SelectField,
  StatusBadge,
  type Column,
} from "./patterns";
import { masterSettingTypes } from "@/src/lib/mock-data/master-settings";
import {
  blankMaster,
  masterKinds,
  parentKinds,
  type MasterKind,
  type MasterRow as MasterSettingRow,
} from "@/src/features/master-data/master-domain";
import {
  MasterDeleteBlockedError,
  useSettingsPostgres,
} from "./use-settings-postgres";

export function MasterSettings({
  kind,
  onDirtyChange,
}: {
  kind: MasterKind;
  onDirtyChange?: (dirty: boolean) => void;
}) {
  const id = useId();
  const title = masterKinds[kind];
  const { state, save, remove, loading, loadError, busy, retry } =
    useSettingsPostgres();
  const rows = state.rows.filter((row) => row.kind === kind);
  const [draft, setDraft] = useState<MasterSettingRow | null>(null);
  const [search, setSearch] = useState("");
  const [type, setType] = useState("all");
  const [status, setStatus] = useState("all");
  const [page, setPage] = useState(1);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");

  const [deleteBlocked, setDeleteBlocked] =
    useState<MasterDeleteBlockedError | null>(null);

  const editorOpener = useRef<HTMLButtonElement | null>(null);
  const deleteOpener = useRef<HTMLButtonElement | null>(null);
  const savedDraft = draft ? rows.find((row) => row.id === draft.id) : null;
  useEffect(() => {
    onDirtyChange?.(
      busy ||
        (draft !== null &&
          JSON.stringify(draft) !== JSON.stringify(savedDraft)),
    );
  }, [draft, savedDraft, busy, onDirtyChange]);
  const types =
    kind === "departments" || kind === "warehouses"
      ? masterSettingTypes[kind]
      : kind === "vehicleTypes"
        ? ["รถตัก", "รถยก", "อื่นๆ"]
        : [];
  const filtered = rows.filter(
    (row) =>
      `${row.code} ${row.name}`
        .toLocaleLowerCase("th-TH")
        .includes(search.trim().toLocaleLowerCase("th-TH")) &&
      (type === "all" || row.type === type) &&
      (status === "all" || row.active === (status === "active")),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(filtered.length / 10)),
  );
  const isEditing = draft ? rows.some((row) => row.id === draft.id) : false;
  function openEditor(
    opener: HTMLButtonElement | null,
    row?: MasterSettingRow,
  ) {
    editorOpener.current = opener;
    setDraft(
      row
        ? { ...row }
        : { ...blankMaster(kind, crypto.randomUUID()), type: types[0] ?? "" },
    );
    setError("");
    setMessage("");
  }
  function closeEditor() {
    setDraft(null);
    setError("");
  }
  const columns: Column<MasterSettingRow>[] = [
    {
      key: "type",
      label: "ประเภท / สังกัด",
      render: (row) => (
        <span>
          {[
            row.type,
            state.rows.find((r) => r.id === row.parentId)?.name,
            state.rows.find((r) => r.id === row.typeId)?.name,
            kind === "shifts"
              ? `${row.start}–${row.end}${row.end < row.start ? " (ข้ามวัน)" : ""}`
              : "",
          ]
            .filter(Boolean)
            .join(" · ") || "—"}
        </span>
      ),
    },
    {
      key: "code",
      label: "รหัส",
      render: (row) => (
        <span className="font-medium text-primary">{row.code}</span>
      ),
    },
    {
      key: "name",
      label: `ชื่อ${title}`,
      render: (row) => row.name,
    },
    {
      key: "status",
      label: "สถานะ",
      render: (row) => (
        <StatusBadge tone={row.active ? "success" : "neutral"}>
          {row.active ? "ใช้งาน" : "ปิดใช้งาน"}
        </StatusBadge>
      ),
    },
    {
      key: "actions",
      label: "จัดการ",
      render: (row) => (
        <RowActionMenu
          containsDialog
          label={`จัดการ ${row.code}`}
          triggerId={`${id}-manage-${row.id}`}
        >
          <RowActionItem
            type="button"
            aria-label={`แก้ไข ${row.code}`}
            onClick={() => {
              const opener = document.getElementById(`${id}-manage-${row.id}`);
              openEditor(
                opener instanceof HTMLButtonElement ? opener : null,
                row,
              );
            }}
          >
            <Pencil aria-hidden="true" />
            แก้ไข
          </RowActionItem>
          <RowActionItem
            type="button"
            aria-label={`${row.active ? "ปิด" : "เปิด"}ใช้งาน ${row.code}`}
            onClick={async () => {
              try {
                await save({ ...row, active: !row.active });
              } catch (e) {
                setError(e instanceof Error ? e.message : "ทำรายการไม่ได้");
                return;
              }
              setDraft((previous) =>
                previous?.id === row.id
                  ? { ...previous, active: !row.active }
                  : previous,
              );
              setMessage(
                `${row.active ? "ปิด" : "เปิด"}ใช้งาน ${row.code} แล้ว (PostgreSQL)`,
              );
            }}
          >
            {row.active ? "ปิดใช้งาน" : "เปิดใช้งาน"}
            {`${row.active ? "ปิด" : "เปิด"}ใช้งาน ${row.code}`}
          </RowActionItem>
          <ConfirmDialog
            title={`ลบ${title}`}
            description={`คุณต้องการลบ ${row.code} · ${row.name} หรือไม่? ระบบจะตรวจสอบการอ้างอิงก่อนลบข้อมูล`}
            trigger={
              <RowActionItem
                type="button"
                aria-label={`ลบ ${row.code}`}
                className="w-full justify-start text-destructive"
                disabled={busy}
              >
                <Trash2 aria-hidden="true" />
                ลบ
              </RowActionItem>
            }
            onConfirm={async () => {
              if (busy) return;

              setError("");
              setMessage("");
              setDeleteBlocked(null);

              const opener = document.getElementById(`${id}-manage-${row.id}`);

              deleteOpener.current =
                opener instanceof HTMLButtonElement ? opener : null;

              try {
                await remove(row.id);

                setDraft((previous) =>
                  previous?.id === row.id ? null : previous,
                );

                setMessage(`ลบ ${row.code} สำเร็จ`);
              } catch (error: unknown) {
                if (error instanceof MasterDeleteBlockedError) {
                  setDeleteBlocked(error);
                  return;
                }

                setError(
                  error instanceof Error
                    ? error.message
                    : "ไม่สามารถลบข้อมูลได้",
                );
              }
            }}
          />
        </RowActionMenu>
      ),
    },
  ];
  if (loading) return <p role="status">กำลังโหลด Settings จาก PostgreSQL…</p>;
  if (loadError)
    return (
      <Alert>
        <AlertDescription>
          <p role="alert">{loadError}</p>
          <Button type="button" variant="outline" onClick={retry}>
            ลองใหม่
          </Button>
        </AlertDescription>
      </Alert>
    );
  return (
    <fieldset disabled={busy} aria-busy={busy} className="min-w-0 space-y-4">
      <Alert>
        <AlertDescription>
          ข้อมูลหลักภายใน{title} · สามารถลบได้เฉพาะรายการที่ระบบยืนยันว่า
          ไม่ถูกอ้างอิง หากไม่สามารถลบได้ให้ปิดใช้งานแทน
        </AlertDescription>
      </Alert>
      <SectionCard
        title={`ตั้งค่า${title}`}
        subtitle={`จัดการรหัส ชื่อ ความสัมพันธ์ และสถานะ${title}สำหรับงานภายใน`}
        action={
          <Button
            type="button"
            variant="outline"
            onClick={(event) => openEditor(event.currentTarget)}
          >
            <Plus aria-hidden="true" />
            สร้าง{title}
          </Button>
        }
      >
        <div className="grid min-w-0 items-end gap-3 pb-4 sm:grid-cols-2 2xl:grid-cols-[minmax(180px,1fr)_140px_140px_auto]">
          <div className="grid gap-2">
            <Label htmlFor={`${id}-search`}>ค้นหารหัสหรือชื่อ{title}</Label>
            <Input
              id={`${id}-search`}
              placeholder={`ค้นหา${title}`}
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
            />
          </div>
          {types.length > 0 && (
            <SelectField
              label="ประเภท"
              value={type}
              onChange={(value) => {
                setType(value);
                setPage(1);
              }}
              options={[
                { value: "all", label: "ทุกประเภท" },
                ...types.map((value) => ({ value, label: value })),
              ]}
            />
          )}
          <SelectField
            label="สถานะ"
            value={status}
            onChange={(value) => {
              setStatus(value);
              setPage(1);
            }}
            options={[
              { value: "all", label: "ทุกสถานะ" },
              { value: "active", label: "ใช้งาน" },
              { value: "inactive", label: "ปิดใช้งาน" },
            ]}
          />
          <Button
            type="button"
            variant="outline"
            onClick={() => {
              setSearch("");
              setType("all");
              setStatus("all");
              setPage(1);
            }}
          >
            ล้างตัวกรอง
          </Button>
        </div>
        <FactoryDataTable
          columns={columns}
          rows={filtered.slice((currentPage - 1) * 10, currentPage * 10)}
          rowKey={(row) => row.id}
          minWidth={850}
          pagination={
            <Pagination
              page={currentPage}
              pageSize={10}
              total={filtered.length}
              onChange={setPage}
            />
          }
        />
      </SectionCard>
      {error && !draft && (
        <p
          role="alert"
          className="rounded-lg border border-danger/20 bg-danger/5 p-3 text-danger"
        >
          {error}
        </p>
      )}
      <Dialog
        open={draft !== null}
        onOpenChange={(open) => {
          if (!open && !busy) closeEditor();
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-xl"
          showCloseButton={false}
          onInteractOutside={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            editorOpener.current?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>
              {isEditing ? "แก้ไข" : "สร้าง"}
              {title}
            </DialogTitle>
            <DialogDescription>
              ระบุข้อมูล{title}สำหรับใช้งานภายในโรงงาน
            </DialogDescription>
          </DialogHeader>
          {draft && (
            <form
              onSubmit={async (event) => {
                event.preventDefault();
                if (busy) return;
                const saved = {
                  ...draft,
                  code: draft.code.trim().toUpperCase(),
                  name: draft.name.trim(),
                };
                try {
                  await save(saved);
                  setError("");
                } catch (e) {
                  setError(e instanceof Error ? e.message : "บันทึกไม่ได้");
                  return;
                }
                setDraft(null);
                setPage(1);
                setMessage(
                  `บันทึก ${saved.code} แล้ว (PostgreSQL)${search || type !== "all" || status !== "all" ? " · ล้างตัวกรองหากไม่พบรายการ" : ""}`,
                );
              }}
            >
              <fieldset
                disabled={busy}
                aria-busy={busy}
                className="min-w-0 space-y-4"
              >
                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="grid gap-2">
                    <Label htmlFor={`${id}-code`}>รหัส *</Label>
                    <Input
                      id={`${id}-code`}
                      value={draft.code}
                      maxLength={30}
                      required
                      onChange={(event) =>
                        setDraft({ ...draft, code: event.target.value })
                      }
                      aria-describedby={error ? `${id}-error` : undefined}
                    />
                  </div>
                  <div className="grid gap-2">
                    <Label htmlFor={`${id}-name`}>ชื่อ{title} *</Label>
                    <Input
                      id={`${id}-name`}
                      value={draft.name}
                      maxLength={100}
                      required
                      onChange={(event) =>
                        setDraft({ ...draft, name: event.target.value })
                      }
                    />
                  </div>
                  {types.length > 0 && (
                    <SelectField
                      label="ประเภท *"
                      value={draft.type}
                      onChange={(value) => setDraft({ ...draft, type: value })}
                      options={types.map((value) => ({ value, label: value }))}
                    />
                  )}
                  {parentKinds[kind] && (
                    <SelectField
                      label="หน่วยงาน / พื้นที่ต้นสังกัด"
                      value={draft.parentId || "none"}
                      onChange={(v) =>
                        setDraft({ ...draft, parentId: v === "none" ? "" : v })
                      }
                      options={[
                        { value: "none", label: "ไม่ระบุ" },
                        ...state.rows
                          .filter(
                            (r) =>
                              r.id !== draft.id &&
                              parentKinds[kind]?.includes(r.kind) &&
                              (r.active || r.id === draft.parentId),
                          )
                          .map((r) => ({
                            value: r.id,
                            label: `${r.code} · ${r.name}${r.active ? "" : " (ปิดใช้งาน)"}`,
                          })),
                      ]}
                    />
                  )}
                  {(kind === "vehicles" || kind === "materials") && (
                    <SelectField
                      label={kind === "materials" ? "หน่วยนับ *" : "ประเภทรถ *"}
                      value={draft.typeId || "none"}
                      onChange={(v) =>
                        setDraft({ ...draft, typeId: v === "none" ? "" : v })
                      }
                      options={[
                        {
                          value: "none",
                          label:
                            kind === "materials"
                              ? "เลือกหน่วยนับ"
                              : "เลือกประเภทรถ",
                        },
                        ...state.rows
                          .filter(
                            (r) =>
                              r.kind ===
                                (kind === "materials"
                                  ? "units"
                                  : "vehicleTypes") &&
                              (r.active || r.id === draft.typeId),
                          )
                          .map((r) => ({ value: r.id, label: r.name })),
                      ]}
                    />
                  )}
                  {(kind === "shifts"
                    ? (["start", "end"] as const)
                    : kind === "suppliers"
                      ? (["contact", "phone"] as const)
                      : []
                  ).map((key) => (
                    <div className="grid gap-2" key={key}>
                      <Label htmlFor={`${id}-${key}`}>
                        {
                          {
                            start: "เวลาเริ่มกะ *",
                            end: "เวลาสิ้นสุดกะ *",
                            contact: "ผู้ติดต่อ (จำลอง)",
                            phone: "โทรศัพท์ (จำลอง)",
                          }[key]
                        }
                      </Label>
                      <Input
                        id={`${id}-${key}`}
                        type={kind === "shifts" ? "time" : "text"}
                        value={draft[key]}
                        onChange={(e) =>
                          setDraft({ ...draft, [key]: e.target.value })
                        }
                      />
                    </div>
                  ))}
                  <SelectField
                    label="สถานะการใช้งาน"
                    value={draft.active ? "active" : "inactive"}
                    onChange={(value) =>
                      setDraft({ ...draft, active: value === "active" })
                    }
                    options={[
                      { value: "active", label: "ใช้งาน" },
                      { value: "inactive", label: "ปิดใช้งาน" },
                    ]}
                  />
                </div>
                {error && (
                  <p
                    id={`${id}-error`}
                    role="alert"
                    className="text-sm text-danger"
                  >
                    {error}
                  </p>
                )}
                <DialogFooter>
                  <Button type="button" variant="outline" onClick={closeEditor}>
                    ยกเลิก
                  </Button>
                  <Button type="submit">
                    {busy ? "กำลังบันทึก…" : `บันทึก${title}`}
                  </Button>
                </DialogFooter>
              </fieldset>
            </form>
          )}
        </DialogContent>
      </Dialog>
      <Dialog
        open={deleteBlocked !== null}
        onOpenChange={(open) => {
          if (!open) {
            setDeleteBlocked(null);
          }
        }}
      >
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto motion-reduce:animate-none sm:max-w-2xl"
          showCloseButton={false}
          onCloseAutoFocus={(event) => {
            if (deleteOpener.current?.isConnected) {
              event.preventDefault();
              deleteOpener.current.focus();
            }
          }}
        >
          <DialogHeader>
            <DialogTitle className="text-destructive">
              ไม่สามารถลบข้อมูลได้
            </DialogTitle>

            <DialogDescription>{deleteBlocked?.message}</DialogDescription>
          </DialogHeader>

          {deleteBlocked && (
            <div className="min-w-0 space-y-4">
              {/* Selected master */}
              <div className="rounded-lg border border-border bg-muted/30 p-4">
                <p className="text-xs text-muted-foreground">
                  รายการที่ต้องการลบ
                </p>

                <p className="mt-1 wrap-break-word font-semibold text-foreground">
                  {deleteBlocked.itemCode} · {deleteBlocked.itemName}
                </p>
              </div>

              {/* Reference groups */}
              <div className="space-y-3">
                <h3 className="text-sm font-semibold text-foreground">
                  รายการที่ตรวจพบว่าเกี่ยวข้อง
                </h3>

                {deleteBlocked.references.length === 0 && (
                  <p className="rounded-lg border border-border p-4 text-sm text-muted-foreground">
                    ยังไม่สามารถแสดงรายละเอียดรายการอ้างอิงได้
                  </p>
                )}

                {deleteBlocked.references.map((group) => (
                  <section
                    key={group.id}
                    className="min-w-0 overflow-hidden rounded-lg border border-border"
                  >
                    {/* Group header */}
                    <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/30 px-4 py-3">
                      <h4 className="min-w-0 wrap-break-word text-sm font-semibold text-foreground">
                        {group.pageName}
                      </h4>

                      <span className="shrink-0 text-xs text-muted-foreground">
                        {group.count.toLocaleString("th-TH")} รายการ
                      </span>
                    </div>

                    {/* Reference items */}
                    <div className="divide-y divide-border">
                      {group.items.map((item) => (
                        <div
                          key={item.id}
                          className="min-w-0 space-y-1 px-4 py-3"
                        >
                          {item.code && (
                            <p className="wrap-break-word text-xs font-medium text-muted-foreground">
                              {item.code}
                            </p>
                          )}

                          <p className="wrap-break-word text-sm font-medium text-foreground">
                            {item.name}
                          </p>

                          {item.documentNumber && (
                            <p className="wrap-break-word text-xs text-muted-foreground">
                              เลขที่เอกสาร: {item.documentNumber}
                            </p>
                          )}
                        </div>
                      ))}

                      {group.items.length === 0 && (
                        <p className="px-4 py-3 text-sm text-muted-foreground">
                          ไม่มีรายละเอียดเพิ่มเติมสำหรับรายการนี้
                        </p>
                      )}

                      {group.count > group.items.length &&
                        group.items.length > 0 && (
                          <p className="px-4 py-3 text-xs text-muted-foreground">
                            และอีก{" "}
                            {(group.count - group.items.length).toLocaleString(
                              "th-TH",
                            )}{" "}
                            รายการ
                          </p>
                        )}
                    </div>
                  </section>
                ))}
              </div>

              {/* Incomplete reference warning */}
              {deleteBlocked.referencesIncomplete && (
                <Alert>
                  <AlertDescription>
                    ระบบยังตรวจสอบรายละเอียดข้อมูลอ้างอิงได้ไม่ครบ
                    รายการที่แสดงอาจไม่ใช่ทั้งหมด
                  </AlertDescription>
                </Alert>
              )}

              <p className="text-sm text-muted-foreground">
                กรุณาตรวจสอบรายการที่เกี่ยวข้อง หรือปิดใช้งานข้อมูลนี้แทนการลบ
              </p>
            </div>
          )}

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setDeleteBlocked(null)}
            >
              รับทราบ
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <p role="status" className="text-sm text-muted-foreground">
        {message}
      </p>
    </fieldset>
  );
}
