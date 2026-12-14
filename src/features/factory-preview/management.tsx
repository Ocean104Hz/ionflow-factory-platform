"use client";
import { Switch } from "@/src/components/ui/switch";
import type { Configuration } from "@/src/server/factories/modules";
import { dependencyWarning } from "@/src/server/factories/management-types";
import { useState, useEffect } from "react";
import {
  Building2,
  Factory,
  MoreHorizontal,
  Plus,
  Search,
  ChevronLeft,
  Users,
  History,
} from "lucide-react";
import { Button } from "@/src/components/ui/button";
import { Card } from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import { Label } from "@/src/components/ui/label";
import { Badge } from "@/src/components/ui/badge";
import { Checkbox } from "@/src/components/ui/checkbox";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/src/components/ui/table";
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
  SelectValue,
} from "@/src/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/src/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/src/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogTitle,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogAction,
  AlertDialogCancel,
} from "@/src/components/ui/alert-dialog";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/src/components/ui/tabs";
import { readFactoryCsrfToken } from "@/src/components/factory/use-settings-postgres";
import { themePresets } from "@/src/lib/branding";
import {
  timezones,
  type Entry,
  type Option,
  type Settings,
  type Assignments,
  type Audit,
  type Member,
} from "@/src/server/factories/management-types";

const statusText = {
  DRAFT: "แบบร่าง",
  ACTIVE: "ใช้งาน",
  INACTIVE: "ปิดใช้งาน",
};
const date = (value: string) =>
  new Date(value).toLocaleString("th-TH", {
    dateStyle: "medium",
    timeStyle: "short",
  });
const title = {
  company: "บริษัท",
  factory: "โรงงาน",
  settings: "การตั้งค่า",
  member: "สมาชิก",
};
function Status({ status }: { status: Entry["status"] }) {
  return (
    <Badge
      variant={
        status === "ACTIVE"
          ? "default"
          : status === "DRAFT"
            ? "secondary"
            : "outline"
      }
    >
      {statusText[status]}
    </Badge>
  );
}
async function api<T>(
  path: string,
  method = "GET",
  body?: object,
  signal?: AbortSignal,
): Promise<T> {
  const response = await fetch("/api/platform/" + path, {
    method,
    signal,
    cache: "no-store",
    headers: body
      ? {
          "Content-Type": "application/json",
          "x-csrf-token": await readFactoryCsrfToken(),
        }
      : {},
    body: JSON.stringify(body),
  });
  const result = await response.json();
  if (!response.ok || !result.ok)
    throw new Error(result.message || "โหลดข้อมูลไม่สำเร็จ");
  return result.data;
}
function Choice({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: Option[];
  value: string;
  onChange: (v: string) => void;
}) {
  return (
    <Select value={value} onValueChange={onChange}>
      <SelectTrigger aria-label={label} className="w-full min-w-0 sm:w-auto">
        <SelectValue placeholder={label} />
      </SelectTrigger>
      <SelectContent>
        {options.map((o) => (
          <SelectItem key={o.id} value={o.id}>
            {o.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
type Data = {
  companies: Entry[];
  rows: Entry[];
  detail?: Entry & { history: Audit[] };
  settings?: Settings | null;
  people?: Assignments;
  modules?: Configuration;
};
type Save = (
  path: string,
  method: "POST" | "PATCH",
  body: object,
) => Promise<void>;
function ErrorBox({ message }: { message: string }) {
  return (
    <div
      role="alert"
      className="flex flex-wrap items-center gap-2 text-sm text-destructive"
    >
      {message}
      <Button type="button" variant="outline" onClick={() => location.reload()}>
        โหลดใหม่
      </Button>
    </div>
  );
}
export function Management({ group, id }: { group: string; id?: string }) {
  const [revision, setRevision] = useState(0);
  const [data, setData] = useState<Data>();
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [tab, setTab] = useState("general");
  const [message, setMessage] = useState("");
  const company = group === "companies";
  const label = company ? "บริษัท" : "โรงงาน";
  const path = id ? group + "/" + id : group;
  useEffect(() => {
    const c = new AbortController();
    const get = <T,>(url: string) => api<T>(url, "GET", undefined, c.signal);
    Promise.all([
      get<Entry[]>("companies"),
      !company && !id ? get<Entry[]>(group) : [],
      id ? get<Entry & { history: Audit[] }>(path) : undefined,
      id && !company ? get<Settings | null>(path + "/settings") : undefined,
      id && !company ? get<Assignments>(path + "/members") : undefined,
      id && !company ? get<Configuration>(path + "/modules") : undefined,
    ])
      .then(([companies, rows, detail, settings, people, modules]) => {
        if (!c.signal.aborted)
          setData({
            companies,
            rows: company ? companies : rows,
            detail,
            settings,
            people,
            modules,
          });
      })
      .catch(() => {
        if (!c.signal.aborted) {
          setData(undefined);
          setError("โหลดทะเบียนไม่สำเร็จ โปรดตรวจสอบสิทธิ์แล้วลองอีกครั้ง");
        }
      });
    function hide() {
      document.documentElement.style.visibility = "hidden";
    }
    function restore(evt: PageTransitionEvent) {
      if (evt.persisted) location.reload();
    }
    window.addEventListener("pagehide", hide);
    window.addEventListener("pageshow", restore);
    return () => {
      c.abort();
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("pageshow", restore);
    };
  }, [company, group, id, path, revision]);
  const save: Save = async (url, method, body) => {
    setSaving(true);
    setMessage("");
    setError("");
    try {
      await api(url, method, body);
      setMessage("บันทึกแล้ว");
      setRevision((x) => x + 1);
    } catch (e) {
      const m = e instanceof Error ? e.message : "บันทึกไม่สำเร็จ";
      setError(m);
      throw e;
    } finally {
      setSaving(false);
    }
  };
  const props = { save, saving, error };
  const detail = data?.detail;
  return (
    <>
      <header className="border-b bg-card">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-4 px-4 py-4">
          <strong className="flex items-center gap-2 text-primary">
            <Factory /> Ionflow Factory
          </strong>
          <Badge variant="outline">ระบบทดลอง</Badge>
          <nav className="flex gap-2 sm:ml-auto">
            {(
              [
                ["companies", "บริษัท", Building2],
                ["factories", "โรงงาน", Factory],
              ] as const
            ).map(([key, name, Icon]) => (
              <Button
                key={String(key)}
                variant={group === key ? "default" : "ghost"}
                asChild
              >
                <a href={"/platform/" + key}>
                  <Icon />
                  {String(name)}
                </a>
              </Button>
            ))}
          </nav>
        </div>
      </header>
      <main className="mx-auto max-w-6xl space-y-5 px-4 py-7">
        {id && (
          <Button variant="ghost" asChild>
            <a href={"/platform/" + group}>
              <ChevronLeft />
              ทะเบียน{label}
            </a>
          </Button>
        )}
        <div className="factory-page-header flex flex-wrap items-center gap-3">
          <h1 className="min-w-0 break-words text-2xl font-bold">
            {detail?.name ?? "ทะเบียน" + label}
          </h1>
          {detail ? (
            <>
              <Badge variant="outline">{detail.code}</Badge>
              <Status status={detail.status} />
            </>
          ) : (
            data && <Badge variant="secondary">{data.rows.length} รายการ</Badge>
          )}
          <span role="status" className="text-sm text-primary">
            {saving ? "กำลังบันทึก…" : message}
          </span>
        </div>
        {error && <ErrorBox message={error} />}
        {!data && !error && (
          <Card role="status" className="p-6">
            กำลังโหลดทะเบียน…
          </Card>
        )}
        {data && !id && <RegistryList {...props} group={group} data={data} />}
        {detail && data && (
          <Tabs value={tab} onValueChange={setTab} className="gap-4">
            <TabsList className="grid w-full grid-cols-2 gap-1 group-data-[orientation=horizontal]/tabs:h-auto sm:flex sm:w-fit [&>button]:h-9">
              <TabsTrigger value="general">ข้อมูลทั่วไป</TabsTrigger>
              {!company && (
                <>
                  <TabsTrigger value="modules">โมดูล</TabsTrigger>
                  <TabsTrigger value="branding">สีและเขตเวลา</TabsTrigger>
                  <TabsTrigger value="members">
                    <Users />
                    สมาชิกและสิทธิ์
                  </TabsTrigger>
                </>
              )}
              <TabsTrigger value="audit">
                <History />
                ประวัติ
              </TabsTrigger>
            </TabsList>
            <TabsContent value="general">
              <Card className="max-w-2xl gap-4 p-6">
                {!company && (
                  <p>
                    บริษัท ·{" "}
                    {
                      data.companies.find((c) => c.id === detail.companyId)
                        ?.name
                    }
                  </p>
                )}
                <EditEntry
                  key={detail.version}
                  {...props}
                  group={group}
                  companies={data.companies}
                  entry={detail}
                />
                <p className="text-sm text-muted-foreground">
                  แก้ไขล่าสุด {date(detail.version)} ·
                  การเปิดทะเบียนยังไม่เปิดสิทธิ์ใช้งานโมดูลธุรกิจ
                </p>
                {!company && (
                  <div className="flex flex-wrap gap-2 border-t pt-4">
                    {["คลังสินค้า", "เลขเอกสาร", "ขั้นตอนอนุมัติ"].map((x) => (
                      <Button key={x} disabled variant="outline" size="sm">
                        {x} · เร็ว ๆ นี้
                      </Button>
                    ))}
                  </div>
                )}
              </Card>
            </TabsContent>
            {!company && data.people && (
              <>
                <TabsContent
                  value="modules"
                  forceMount
                  className="data-[state=inactive]:hidden"
                >
                  {data.modules && (
                    <ModulePanel
                      key={data.modules.version}
                      config={data.modules}
                      path={path}
                      save={save}
                      saving={saving}
                    />
                  )}
                </TabsContent>
                <TabsContent value="branding">
                  <Branding
                    key={data.settings?.version}
                    current={data.settings ?? null}
                    path={path}
                    {...props}
                  />
                </TabsContent>
                <TabsContent value="members">
                  <Members
                    key={revision}
                    path={path}
                    people={data.people}
                    {...props}
                  />
                </TabsContent>
              </>
            )}
            <TabsContent value="audit">
              <AuditList rows={detail.history} />
            </TabsContent>
          </Tabs>
        )}
      </main>
    </>
  );
}
type Props = { save: Save; saving: boolean; error: string };
function RegistryList({
  group,
  data,
  ...props
}: Props & { group: string; data: Data }) {
  const [search, setSearch] = useState(""),
    [filter, setFilter] = useState("*"),
    [parent, setParent] = useState("*");
  const [editing, setEditing] = useState<Entry | null>();
  const [confirm, setConfirm] = useState<Entry>();
  const company = group === "companies",
    label = company ? "บริษัท" : "โรงงาน";
  const rows = data.rows.filter(
    (r) =>
      (parent === "*" || r.companyId === parent) &&
      (filter === "*" || filter === r.status) &&
      (r.code + " " + r.name)
        .toLowerCase()
        .includes(search.trim().toLowerCase()),
  );
  return (
    <Card className="gap-4 p-4 sm:p-6">
      <div className="flex flex-wrap gap-3">
        <div className="relative min-w-0 grow">
          <Search className="absolute left-3 top-2.5 size-4 text-muted-foreground" />
          <Input
            className="pl-9"
            aria-label="ค้นหา"
            placeholder="ค้นหารหัสหรือชื่อ"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {!company && (
          <Choice
            label="กรองบริษัท"
            value={parent}
            onChange={setParent}
            options={[{ id: "*", name: "ทุกบริษัท" }, ...data.companies]}
          />
        )}
        <Choice
          label="กรองสถานะ"
          value={filter}
          onChange={setFilter}
          options={[
            { id: "*", name: "ทุกสถานะ" },
            ...Object.entries(statusText)
              .filter(([id]) => !company || id !== "DRAFT")
              .map(([id, name]) => ({ id, name })),
          ]}
        />
        <Button onClick={() => setEditing(null)}>
          <Plus />
          เพิ่ม{label}
        </Button>
      </div>
      <Table>
        <TableHeader>
          <TableRow>
            {[
              "รหัส",
              "ชื่อ" + label,
              ...(company ? [] : ["บริษัท"]),
              company ? "โรงงาน" : "สมาชิก",
              "สถานะ",
              "แก้ไขล่าสุด",
              "จัดการ",
            ].map((s) => (
              <TableHead key={s}>{s}</TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((r) => (
            <TableRow key={r.id}>
              <TableCell>{r.code}</TableCell>
              <TableCell>
                <a
                  className="font-semibold text-primary hover:underline"
                  href={"/platform/" + group + "/" + r.id}
                >
                  {r.name}
                </a>
              </TableCell>
              {!company && (
                <TableCell>
                  {data.companies.find((c) => c.id === r.companyId)?.name}
                </TableCell>
              )}
              <TableCell>{r.count}</TableCell>
              <TableCell>
                <Status status={r.status} />
              </TableCell>
              <TableCell>{date(r.version)}</TableCell>
              <TableCell>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      aria-label={"จัดการ " + r.code}
                    >
                      <MoreHorizontal />
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end">
                    <DropdownMenuItem asChild>
                      <a href={"/platform/" + group + "/" + r.id}>
                        ดูรายละเอียด
                      </a>
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setEditing(r)}>
                      แก้ไขชื่อ
                    </DropdownMenuItem>
                    <DropdownMenuItem onSelect={() => setConfirm(r)}>
                      {r.status === "ACTIVE" ? "ปิดใช้งาน" : "เปิดใช้งาน"}
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {!rows.length && (
        <p role="status" className="py-8 text-center text-muted-foreground">
          ไม่พบรายการ
        </p>
      )}
      <Dialog
        open={editing !== undefined}
        onOpenChange={(v) => {
          if (!v) setEditing(undefined);
        }}
      >
        <DialogContent>
          <DialogTitle>
            {editing ? "แก้ไข" : "เพิ่ม"}
            {label}
          </DialogTitle>
          <DialogDescription>
            {editing
              ? "รหัสและบริษัทเจ้าของเปลี่ยนไม่ได้"
              : "สถานะเริ่มต้น " + (company ? "INACTIVE" : "DRAFT")}
          </DialogDescription>
          {editing !== undefined && (
            <EditEntry
              {...props}
              group={group}
              companies={data.companies}
              entry={editing}
              done={() => setEditing(undefined)}
            />
          )}
          {props.error && <ErrorBox message={props.error} />}
        </DialogContent>
      </Dialog>
      <AlertDialog
        open={!!confirm}
        onOpenChange={(v) => {
          if (!v) setConfirm(undefined);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>เปลี่ยนสถานะ {confirm?.name}</AlertDialogTitle>
          <AlertDialogDescription>
            การปิดทะเบียนจะหยุดการเข้าถึงพื้นที่ทำงานในการตรวจสิทธิ์ครั้งถัดไป
            ข้อมูลสมาชิกยังอยู่
          </AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>ยกเลิก</AlertDialogCancel>
            <AlertDialogAction
              disabled={props.saving}
              onClick={() => {
                if (confirm)
                  void props
                    .save(group + "/" + confirm.id, "PATCH", {
                      version: confirm.version,
                      name: confirm.name,
                      status:
                        confirm.status === "ACTIVE" ? "INACTIVE" : "ACTIVE",
                    })
                    .catch(() => {});
              }}
            >
              ยืนยัน
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}
function EditEntry({
  entry,
  companies,
  group,
  save,
  saving,
  done,
}: Props & {
  entry: Entry | null;
  companies: Entry[];
  group: string;
  done?: () => void;
}) {
  const [parent, setParent] = useState("");
  const [status, setStatus] = useState<string>(entry?.status ?? "");
  const company = group === "companies",
    label = company ? "บริษัท" : "โรงงาน";
  return (
    <form
      className="grid gap-4"
      onSubmit={(e) => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        const name = form.get("name");
        void save(
          entry ? group + "/" + entry.id : group,
          entry ? "PATCH" : "POST",
          entry
            ? { version: entry.version, name, status }
            : {
                code: form.get("code"),
                name,
                ...(company ? {} : { companyId: parent }),
              },
        )
          .then(done)
          .catch(() => {});
      }}
    >
      {!company && !entry && (
        <Choice
          label="เลือกบริษัท"
          value={parent}
          onChange={setParent}
          options={companies.map((c) => ({
            ...c,
            name: c.code + " · " + c.name,
          }))}
        />
      )}
      {!entry && (
        <Label className="grid">
          รหัส{label}
          <Input
            name="code"
            required
            maxLength={64}
            pattern="[A-Za-z0-9][A-Za-z0-9_\-]*"
          />
        </Label>
      )}
      <Label className="grid">
        ชื่อ{label}
        <Input
          required
          maxLength={160}
          name="name"
          defaultValue={entry?.name}
        />
      </Label>
      {entry && !done && (
        <Choice
          label="สถานะทะเบียน"
          value={status}
          onChange={setStatus}
          options={[
            entry.status,
            entry.status === "ACTIVE"
              ? ("INACTIVE" as const)
              : ("ACTIVE" as const),
          ].map((id) => ({ id, name: statusText[id] }))}
        />
      )}
      <Button disabled={saving || (!entry && !company && !parent)}>
        บันทึก
      </Button>
    </form>
  );
}
function Branding({
  current,
  path,
  save,
  saving,
}: Props & { current: Settings | null; path: string }) {
  const [timezone, setZone] = useState(current?.timezone ?? timezones[0]);
  const [color, setColor] = useState(current?.color ?? themePresets[0].color);
  return (
    <Card className="max-w-xl gap-4 p-6">
      <h2 className="font-bold">เขตเวลา</h2>
      <Choice
        label="เขตเวลา"
        value={timezone}
        onChange={setZone}
        options={timezones.map((id) => ({ id, name: id }))}
      />
      <Label className="grid">
        สีหลัก
        <Input
          value={color}
          onChange={(e) => setColor(e.target.value)}
          maxLength={7}
        />
      </Label>
      <div className="flex flex-wrap gap-2">
        {themePresets.map((p) => (
          <Button
            variant="outline"
            key={p.color}
            onClick={() => setColor(p.color)}
          >
            <span
              className="size-3 rounded-full"
              style={{ backgroundColor: p.color }}
            />
            {p.name}
          </Button>
        ))}
      </div>
      <Button
        disabled={saving || !/^#[0-9a-f]{6}$/i.test(color)}
        onClick={() =>
          void save(path + "/settings", "PATCH", {
            version: current?.version ?? null,
            timezone,
            color,
          }).catch(() => {})
        }
      >
        บันทึกการตั้งค่า
      </Button>
    </Card>
  );
}
function Members({
  people,
  path,
  save,
  saving,
  error,
}: Props & { people: Assignments; path: string }) {
  const [open, setOpen] = useState(false),
    [who, setWho] = useState(""),
    [search, setSearch] = useState("");
  const [roles, setRoles] = useState<string[]>([]),
    [active, setActive] = useState(false);
  const item = people.members.find((m) => m.id === who);
  function edit(m?: Member) {
    setWho(m?.id ?? "");
    setSearch("");
    setActive(m?.active ?? false);
    setRoles(
      m?.roles.filter((id) => people.roles.some((r) => r.id === id)) ?? [],
    );
    setOpen(true);
  }
  return (
    <Card className="gap-4 p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-bold">สมาชิก {people.members.length} คน</h2>
        <Button onClick={() => edit()}>
          <Plus />
          เพิ่มสมาชิก
        </Button>
      </div>
      {people.members.map((m) => (
        <div
          key={m.id}
          className="flex flex-wrap items-center gap-3 border-t pt-4"
        >
          <strong>
            {m.name} · #{m.id}
          </strong>
          <Status status={m.active ? "ACTIVE" : "INACTIVE"} />
          {m.roles.map((id) => (
            <Badge variant="outline" key={id}>
              {people.roles.find((r) => r.id === id)?.name ??
                "บทบาทเดิม #" + id}
            </Badge>
          ))}
          <Button variant="outline" className="ml-auto" onClick={() => edit(m)}>
            แก้ไขสิทธิ์
          </Button>
        </div>
      ))}
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogTitle>{item ? item.name : "เพิ่มสมาชิก"}</DialogTitle>
          <DialogDescription>
            {item?.roles.some((id) => !people.roles.some((r) => r.id === id))
              ? "รายการนี้มีบทบาทเดิมที่เลือกไม่ได้ การบันทึกจะแทนที่ด้วยบทบาทที่เลือกด้านล่าง"
              : item
                ? "เลือกบทบาทที่ต้องการคงไว้สำหรับโรงงานนี้"
                : "สมาชิกใหม่เริ่มปิดใช้งาน"}
          </DialogDescription>
          {!item && (
            <>
              <Input
                aria-label="ค้นหาผู้ใช้"
                placeholder="ค้นหาผู้ใช้"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setWho("");
                }}
              />
              <Choice
                label="เลือกผู้ใช้"
                value={who}
                onChange={setWho}
                options={people.users
                  .filter(
                    (u) =>
                      !people.members.some((m) => m.id === u.id) &&
                      u.name
                        .toLowerCase()
                        .includes(search.trim().toLowerCase()),
                  )
                  .map((u) => ({ ...u, name: u.name + " · #" + u.id }))}
              />
            </>
          )}
          {people.roles.map((r) => (
            <Label key={r.id}>
              <Checkbox
                checked={roles.includes(r.id)}
                onCheckedChange={(v) =>
                  setRoles(
                    v === true
                      ? [...roles, r.id]
                      : roles.filter((id) => id !== r.id),
                  )
                }
              />
              {r.name}
            </Label>
          ))}
          {item && (
            <Label className="border-t pt-3">
              <Checkbox
                checked={active}
                onCheckedChange={(v) => setActive(v === true)}
              />
              เปิดใช้งานสมาชิก
            </Label>
          )}
          {error && <ErrorBox message={error} />}
          <DialogFooter>
            <Button
              disabled={!roles.length || !who || saving}
              onClick={() =>
                void save(
                  path + "/members" + (item ? "/" + who : ""),
                  item ? "PATCH" : "POST",
                  item
                    ? { roles, active, version: item.version }
                    : { roles, userId: who },
                )
                  .then(() => setOpen(false))
                  .catch(() => {})
              }
            >
              บันทึกสมาชิก
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
const groupNames: Record<string, string> = {
  OVERVIEW: "ภาพรวม",
  PURCHASING: "จัดซื้อ",
  SYSTEM: "ระบบ",
  WAREHOUSE: "คลังสินค้า",
  PRODUCTION: "การผลิต",
  ORGANIC: "ชุดอินทรีย์",
  PACKING: "บรรจุสินค้า",
  LOGISTICS: "จ่ายและขนส่ง",
  "SALES DOCUMENTS": "เอกสารขาย",
  MAINTENANCE: "ซ่อมบำรุง",
  "MASTER DATA": "ข้อมูลหลัก",
};
function ModulePanel({
  config,
  path,
  save,
  saving,
}: {
  config: Configuration;
  path: string;
  save: Save;
  saving: boolean;
}) {
  const { modules, version } = config;
  const initial = () =>
    new Set(modules.filter((m) => m.enabled).map((m) => m.key));
  const [selected, setSelected] = useState(initial);
  const [query, search] = useState("");
  const [group, setGroup] = useState("*");
  const [status, setStatus] = useState("*");
  const [stage, setStage] = useState("*");
  const groups = Array.from(new Set(modules.map((m) => m.group))).map((id) => ({
    id,
    name: groupNames[id] ?? id,
  }));
  const visible = modules.filter(
    (m) =>
      (m.name + " " + m.key)
        .toLowerCase()
        .includes(query.trim().toLowerCase()) &&
      (group === "*" || m.group === group) &&
      (status === "*" || selected.has(m.key) === (status === "on")) &&
      (stage === "*" || stage === m.readiness),
  );
  const dirty = modules.some((m) => selected.has(m.key) !== m.enabled);
  const warning = dependencyWarning(modules, selected);
  return (
    <div className="grid min-w-0 gap-4">
      <Card className="gap-4 p-5">
        <div className="flex flex-wrap items-center gap-3">
          <h2 className="font-semibold">โมดูลทั้งหมด {modules.length}</h2>
          <Badge variant="secondary">เลือกเปิด {selected.size}</Badge>
          <Badge variant="outline">
            พร้อมใช้งานจริง{" "}
            {
              modules.filter(
                (m) => m.active && m.enabled && m.readiness === "READY",
              ).length
            }
          </Badge>
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            className="min-w-0 sm:w-56"
            aria-label="ค้นหาโมดูล"
            placeholder="ค้นหาชื่อหรือรหัสโมดูล"
            value={query}
            onChange={(e) => search(e.target.value)}
          />
          <Choice
            label="กลุ่มโมดูล"
            options={[{ id: "*", name: "ทุกกลุ่ม" }, ...groups]}
            value={group}
            onChange={setGroup}
          />
          <Choice
            label="สถานะการเลือก"
            options={[
              { id: "*", name: "ทุกสถานะ" },
              { id: "on", name: "เลือกเปิด" },
              { id: "off", name: "ปิด" },
            ]}
            value={status}
            onChange={setStatus}
          />
          <Choice
            label="ความพร้อม"
            options={[
              { id: "*", name: "ทุกระดับความพร้อม" },
              { id: "PENDING_ISOLATION", name: "รอ Data Isolation" },
              { id: "UNAVAILABLE", name: "ไม่รองรับ" },
            ]}
            value={stage}
            onChange={setStage}
          />
        </div>
      </Card>
      <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-xl border bg-card p-3 shadow-sm">
        <div role="status" className="mr-auto w-full text-sm sm:w-auto">
          {dirty
            ? "มีการเปลี่ยนแปลงที่ยังไม่บันทึก"
            : "การเลือกโมดูลยังไม่เปิดสิทธิ์ใช้งานจริง"}
          {warning && (
            <p role="alert" className="text-destructive">
              {warning}
            </p>
          )}
        </div>
        <Button
          variant="outline"
          disabled={!dirty || saving}
          onClick={() => setSelected(initial())}
        >
          ยกเลิก
        </Button>
        <Button
          disabled={!dirty || saving || !!warning}
          onClick={() =>
            void save(path + "/modules", "PATCH", {
              version,
              enabled: [...selected],
            }).catch(() => {})
          }
        >
          บันทึกโมดูล
        </Button>
      </div>
      {!visible.length && (
        <Card className="p-6 text-muted-foreground">ไม่พบโมดูล</Card>
      )}
      {groups.map((g) => {
        const items = visible.filter((m) => m.group === g.id);
        if (!items.length) return null;
        return (
          <Card key={g.id} className="gap-0 overflow-hidden py-0">
            <h3 className="bg-muted px-5 py-3 font-semibold">
              {g.name} · {items.length}
            </h3>
            {items.map((m) => {
              const on = selected.has(m.key);
              return (
                <div
                  key={m.key}
                  className="flex items-center gap-3 border-t p-4 sm:px-5"
                >
                  <div className="min-w-0 flex-1 space-y-1 text-sm [overflow-wrap:anywhere]">
                    <div className="flex flex-wrap items-center gap-2">
                      <strong>{m.name}</strong>
                      <Badge variant="outline">
                        {!m.active
                          ? "ส่วนกลางปิด"
                          : !m.eligible
                            ? "ไม่รองรับ"
                            : on
                              ? m.enabled
                                ? "เปิดการตั้งค่าแล้ว · รอ Data Isolation"
                                : "เลือกเปิด · รอ Data Isolation"
                              : "ปิด · รอ Data Isolation"}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">{m.description}</p>
                    <p className="text-xs text-muted-foreground">
                      {m.key}
                      {m.dependencies.length > 0 &&
                        " · ต้องเปิด " +
                          m.dependencies
                            .map(
                              (k) =>
                                modules.find((x) => x.key === k)?.name ?? k,
                            )
                            .join(", ")}
                    </p>
                  </div>
                  <Switch
                    aria-label={"ตั้งค่า " + m.key}
                    checked={on}
                    disabled={
                      saving || !m.eligible || (!m.active && !m.enabled)
                    }
                    onCheckedChange={(v) => {
                      const next = new Set(selected);
                      if (v) next.add(m.key);
                      else next.delete(m.key);
                      setSelected(next);
                    }}
                  />
                </div>
              );
            })}
          </Card>
        );
      })}
    </div>
  );
}
function AuditList({ rows }: { rows: Audit[] }) {
  return (
    <Card className="gap-4 p-5">
      {!rows.length && "ยังไม่มีประวัติ"}
      {rows.map((r, i) => (
        <article className="grid gap-2 border-b pb-4 text-sm" key={i}>
          <strong>
            {r.action === "create" ? "สร้าง" : "แก้ไข"}
            {r.after && typeof r.after === "object" && "modules" in r.after
              ? "โมดูลโรงงาน"
              : title[r.type as keyof typeof title]}{" "}
            · ผู้ดำเนินการ #{r.actor}
          </strong>
          <span className="break-all text-muted-foreground">
            {date(r.time)} · {r.target}
          </span>
          <div className="grid gap-3 md:grid-cols-2">
            {[r.before, r.after].map((v, j) => (
              <div key={j} className="min-w-0 rounded-lg bg-muted p-3">
                <strong>{j ? "หลัง" : "ก่อน"}</strong>
                {!v ? (
                  <p>—</p>
                ) : (
                  <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1">
                    {Object.entries(v)
                      .filter(
                        ([k]) => !["id", "companyId", "version"].includes(k),
                      )
                      .map(([k, value]) => {
                        const labels: Record<string, string> = {
                          modules: "โมดูลที่เลือก",
                          roles: "รหัสบทบาท",
                          active: "สมาชิก",
                          status: "สถานะ",
                          name: "ชื่อ",
                          code: "รหัส",
                          timezone: "เขตเวลา",
                          color: "สีหลัก",
                        };
                        return (
                          <div key={k} className="contents">
                            <dt className="text-muted-foreground">
                              {labels[k] ?? k}
                            </dt>
                            <dd className="break-all">
                              {typeof value === "boolean"
                                ? value
                                  ? "เปิดใช้งาน"
                                  : "ปิดใช้งาน"
                                : k === "status"
                                  ? statusText[value as Entry["status"]]
                                  : String(value)}
                            </dd>
                          </div>
                        );
                      })}
                  </dl>
                )}
              </div>
            ))}
          </div>
        </article>
      ))}
    </Card>
  );
}
