"use client";
import { MasterEditor, MasterHistory } from "./master-editor";
import { Button } from "@/src/components/ui/button";
import { useState } from "react";
import { MapPin, Warehouse, Search } from "lucide-react";
import { Badge } from "@/src/components/ui/badge";
import { Card } from "@/src/components/ui/card";
import { Input } from "@/src/components/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/src/components/ui/select";
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from "@/src/components/ui/tabs";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
} from "@/src/components/ui/table";
import type { MasterResult } from "@/src/server/factories/master-pilot";

export function MasterDirectory({
  factory,
  rows: initial,
  factoryId,
  manage,
}: {
  factoryId: string;
  manage?: boolean;
  factory: string;
  rows: MasterResult[];
}) {
  const [rows, setRows] = useState(initial);
  const [editing, setEditing] = useState<MasterResult | null | undefined>();
  const [kind, setKind] = useState("sites");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const items = rows.filter((row) => row.kind === kind);
  const visible = items.filter(
    (row) =>
      (status === "all" || row.active === (status === "active")) &&
      (row.code + " " + row.name)
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  const warehouses = kind === "warehouses";
  return (
    <Card className="min-w-0 gap-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium text-muted-foreground [overflow-wrap:anywhere]">
          {factory}
        </p>
        {manage ? (
          <MasterHistory factoryId={factoryId} />
        ) : (
          <Badge variant="secondary">ดูข้อมูลเท่านั้น</Badge>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">ทะเบียนสถานที่และคลัง</h1>
        {manage && (
          <Button onClick={() => setEditing(null)}>
            {warehouses ? "เพิ่มคลังสินค้า" : "เพิ่มสถานที่"}
          </Button>
        )}
      </div>
      {manage && editing !== undefined && (
        <MasterEditor
          row={editing}
          factoryId={factoryId}
          warehouses={warehouses}
          sites={rows.filter((r) => r.kind === "sites")}
          close={() => setEditing(undefined)}
          saved={(next) => {
            setRows(next);
            setEditing(undefined);
            setQuery("");
            setStatus("all");
          }}
        />
      )}
      <Tabs
        value={kind}
        onValueChange={(value) => {
          setKind(value);
          setQuery("");
          setStatus("all");
        }}
        className="gap-4"
      >
        <TabsList className="w-full sm:w-fit">
          <TabsTrigger value="sites">
            <MapPin aria-hidden />
            สถานที่
          </TabsTrigger>
          <TabsTrigger value="warehouses">
            <Warehouse aria-hidden />
            คลังสินค้า
          </TabsTrigger>
        </TabsList>
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <Search
              aria-hidden
              className="absolute left-3 top-2.5 size-4 text-muted-foreground"
            />
            <Input
              type="search"
              className="pl-9"
              aria-label="ค้นหารหัสหรือชื่อ"
              placeholder="ค้นหารหัสหรือชื่อ"
              maxLength={100}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <Select value={status} onValueChange={setStatus}>
            <SelectTrigger aria-label="สถานะ" className="w-full sm:w-40">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">ทุกสถานะ</SelectItem>
              <SelectItem value="active">ใช้งาน</SelectItem>
              <SelectItem value="inactive">ปิดใช้งาน</SelectItem>
            </SelectContent>
          </Select>
        </div>
        {["sites", "warehouses"].map((key) => (
          <TabsContent value={key} key={key} className="min-w-0 space-y-3">
            <p role="status" className="text-sm text-muted-foreground">
              แสดง {visible.length} จาก {items.length} รายการ
            </p>
            {!visible.length ? (
              <p className="rounded-lg border border-dashed px-4 py-10 text-center text-muted-foreground">
                {items.length
                  ? "ไม่พบรายการที่ค้นหา"
                  : warehouses
                    ? "โรงงานนี้ยังไม่มีคลังสินค้า"
                    : "โรงงานนี้ยังไม่มีสถานที่"}
              </p>
            ) : (
              <div className="rounded-lg border">
                <Table className="table-fixed">
                  <TableHeader className="bg-muted">
                    <TableRow>
                      <TableHead>รหัส / ชื่อ</TableHead>
                      {warehouses && <TableHead>สถานที่</TableHead>}
                      <TableHead className="w-24 text-right">สถานะ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {visible.map((row) => (
                      <TableRow key={row.id}>
                        <TableCell className="whitespace-normal py-4 [overflow-wrap:anywhere]">
                          <strong>{row.name}</strong>
                          <div className="text-xs text-muted-foreground">
                            {row.code}
                          </div>
                          {manage && (
                            <Button
                              variant="outline"
                              size="sm"
                              className="mt-2"
                              aria-label={"แก้ไข " + row.code}
                              onClick={() => setEditing(row)}
                            >
                              แก้ไข
                            </Button>
                          )}
                        </TableCell>
                        {warehouses && (
                          <TableCell className="whitespace-normal [overflow-wrap:anywhere]">
                            {row.site?.name ?? "—"}
                            {row.site && !row.site.active && (
                              <p className="text-xs text-muted-foreground">
                                ปิดใช้งาน
                              </p>
                            )}
                          </TableCell>
                        )}
                        <TableCell className="text-right">
                          <Badge variant={row.active ? "default" : "secondary"}>
                            {row.active ? "ใช้งาน" : "ปิดใช้งาน"}
                          </Badge>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </TabsContent>
        ))}
      </Tabs>
    </Card>
  );
}
