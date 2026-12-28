import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { isNavigationActive, navigation, navigationGroups } from "../src/lib/constants/navigation.ts";

const read = (path) =>
  readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
// Approved Foliar display order. Read the exported arrays, not commented-out routes.
const expected = {
  OVERVIEW: ["ภาพรวม", [
    ["แดชบอร์ด", "/dashboard"],
    ["ประวัติการแก้ไข", "/audit_log"],
    ["ตั้งค่าระบบ", "/settings"],
  ]],
  PURCHASING: ["จัดซื้อ", [
    ["PR", "/pr"],
    ["PO", "/purchase-orders"],
    ["คำสั่งการผลิต", "/production-orders"],
  ]],
  QC: ["QC", [
    ["ตรวจสอบวัตถุดิบ", "/qc_raw_material"],
    ["ใบ NC", "/nc-reports"],
    ["แบบบันทึกการนำเข้าส่งตัวอย่างวิเคราะห์", "/sample-submission-log"],
    ["i-Lab แบบบันทึกรับตัวอย่าง", "/lab_sample_receiving"],
    ["QC ตรวจเช็คน้ำหนักผลิตภัณฑ์", "/qc_product_weight_check"],
  ]],
  WAREHOUSE: ["คลัง", [
    ["รับวัตถุดิบและวัสดุ", "/raw-material-receiving"],
    ["ใบบันทึกการตรวจรับวัสดุ", "/material-receiving-inspection"],
    ["บันทึกการรับ-จ่าย WIP", "/wip-receiving-issuing"],
    ["ใบเบิกจ่ายวัสดุ", "/material-issues"],
    ["ใบรายงานรับ-จ่ายสินค้าสำเร็จรูป", "/finished-goods-movements"],
    ["ทะเบียนรหัสวัตถุดิบ RM", "/stock_raw_material_codes"],
    ["วัสดุคงเหลือลูกค้า", "/stock_customer_materials"],
    ["สต็อกสินค้า", "/stock_products"],
    ["สต็อกสินค้า BIO", "/stock_products_bio"],
    ["วัสดุคงเหลือ", "/stock_remaining_materials_ff"],
    ["สต็อก WIP", "/stock_wip_ff"],
    ["สต็อก RM", "/stock_rm_ff"],
  ]],
  PRODUCTION: ["การผลิต", [
    ["ใบสั่งผลิตสินค้า", "/product-production-orders-v1"],
    ["ใบสั่งผลิตสินค้าสำเร็จรูป", "/finished-goods-orders"],
    ["สินค้ารอบรรจุ", "/production_pending_packing"],
    ["สูตรผสมวัตถุดิบ", "/bom"],
  ]],
  ORGANIC: ["ชุดอินทรีย์", [
    ["บันทึกการรับ-จ่าย วัตถุดิบต้มสกัด", "/organic_extraction_material_ledger"],
    ["บันทึกการรับ-จ่ายวัตถุดิบเม็ดฟู่", "/effervescent_material_ledger"],
  ]],
  PACKING: ["บรรจุสินค้า", [["ใบแจ้งสั่งแพ็คสินค้า", "/packing-summary"]]],
  LOGISTICS: ["จ่ายและขนส่ง", [["ใบส่งสินค้า", "/delivery-orders"], ["ใบจ่ายสินค้า", undefined]]],
  "SALES DOCUMENTS": ["เอกสารขาย", [["ใบแจ้งหนี้", "/invoices"]]],
  MAINTENANCE: ["ซ่อมบำรุง", [
    ["ใบแจ้งซ่อม", "/repair-requests"],
    ["งานของช่าง", "/maintenance-work"],
    ["รายการอุปกรณ์", "/equipment"],
    ["รายงานซ่อมบำรุง", "/maintenance-reports"],
  ]],
  SYSTEM: ["ระบบ", []],
};

function catalog() {
  return {
    groups: navigationGroups,
    items: navigation.map((item) => ({
      ...item, title: item.title.trim(), icon: item.icon.displayName, alias: item.alias === true,
    })),
  };
}

test("sidebar has canonical items in the approved business groups", () => {
  const { items, groups } = catalog();
  const titles = items.map((item) => item.title);
  assert.equal(titles.length, new Set(titles).size);
  assert.deepEqual(
    groups,
    Object.entries(expected).map(([key, [title]]) => ({ key, title })),
  );
  for (const [key, [, entries]] of Object.entries(expected))
    assert.deepEqual(
      items.filter((item) => item.group === key).map((item) => [item.title, item.href]),
      entries,
      key,
    );
  for (const item of items)
    assert.ok(
      groups.some((group) => group.key === item.group),
      item.title,
    );
  for (const removed of [
    "ส่งสินค้า",
    "ตั้งราคาสินค้า",
    "ใบตรวจสอบวัตถุดิบ",
    "ใบตรวจวัตถุดิบ",
    "รับวัตถุดิบ (PO/QC/รับตรง)",
    "เบิกวัตถุดิบการผลิต",
    "ใบสั่งผลิต",
    "รายงานการผลิตปุ๋ยเม็ด (กาญ 1)",
    "รายงานการผลิตปุ๋ยเม็ด (กาญ 3)",
    "รายงานการผลิตปุ๋ยเม็ด",
    "ใบรายงานการผลิต",
  ])
    assert.ok(!titles.includes(removed), removed);
});

test("production report remains protected and accessible directly, outside the menu", () => {
  assert.ok(!navigation.some((item) => item.href === "/production-reports"));
  const page = read("app/(factory)/production-reports/page.tsx");
  assert.match(page, /requireAuthenticatedFactoryModule\("production_reports"\)/);
  assert.match(page, /<ProductionReportsWorkspace\s*\/>/);
});

test("Foliar has 32 visible destinations and four hidden maintenance links", () => {
  const { items } = catalog();
  const linked = items.filter((item) => item.href);
  assert.equal(linked.length, 36);
  assert.equal(new Set(linked.map((item) => item.href)).size, 36);
  assert.equal(linked.filter((item) => item.group === "MAINTENANCE").length, 4);
  assert.equal(linked.filter((item) => item.group !== "MAINTENANCE").length, 32);
  assert.deepEqual(items.filter((item) => !item.href).map((item) => item.title), ["ใบจ่ายสินค้า"]);
  for (const item of linked) {
    assert.equal(item.alias, false, item.title);
    assert.ok(existsSync(new URL(`../app/(factory)${item.href}/page.tsx`, import.meta.url)), item.href);
  }
});

test("receiving uses one warehouse entry for every intake mode", () => {
  const { items } = catalog();
  const receiving = items.filter((item) => item.title === "รับวัตถุดิบและวัสดุ");
  assert.equal(receiving.length, 1);
  assert.equal(receiving[0].href, "/raw-material-receiving");
  assert.equal(receiving[0].group, "WAREHOUSE");
  assert.equal(receiving[0].icon, "Package");
  assert.ok(!items.some((item) => item.title === "รับวัตถุดิบ (PO/QC/รับตรง)"));
});

test("hidden legacy pages stay available directly without adding sidebar links", () => {
  for (const href of [
    "/inventory", "/products", "/production-receipts-v1", "/organic_raw_material_receiving",
    "/organic_extraction_temperature", "/material-requisitions",
    "/fertilizer-powder-mixing", "/production-quality", "/packaging-report",
    "/qc-organic-fertilizer", "/sample-submissions",
  ]) {
    assert.ok(!navigation.some((item) => item.href === href), href);
    assert.ok(existsSync(new URL(`../app/(factory)${href}/page.tsx`, import.meta.url)), href);
  }
  assert.match(read("app/(factory)/inventory/page.tsx"), /<InventoryExplorer\s*\/>/);
  assert.ok(!navigation.some((item) => item.title === "สต็อกวัตถุดิบ"));
});

test("sidebar keeps shared shadcn navigation and filters unavailable modules", () => {
  const shell = read("src/components/factory/app-shell.tsx");
  for (const token of [
    "SidebarMenuButton",
    "SidebarGroupLabel",
    'navigationGroups.filter((group) => group.key !== "MAINTENANCE").map',
    "menu(group.key)",
    "currentUser.modules.includes(navigationModuleKey(item.href))",
    "!item.alias",
    "setOpenMobile(false)",
    "group-data-[collapsible=icon]:overflow-y-auto",
  ])
    assert.ok(shell.includes(token), token);
  assert.match(shell, /item.href \? \(/);
  assert.match(shell, /key=\{item.title\}/);
  assert.doesNotMatch(shell, /href="#"|window\.location|https:\/\//);
});

test("production V1 routes stay distinct from purchasing and replace hidden V2 routes", () => {
  const { items } = catalog();
  const incoming = items.find((r) => r.title === "คำสั่งการผลิต");
  const productV1 = items.find((r) => r.title === "ใบสั่งผลิตสินค้า");
  assert.equal(incoming.group, "PURCHASING");
  assert.equal(incoming.href, "/production-orders");
  assert.equal(productV1.group, "PRODUCTION");
  assert.equal(productV1.href, "/product-production-orders-v1");
  assert.ok(!items.some((r) => r.group === "PRODUCTION" && r.title.endsWith(" V2")));
  assert.ok(!items.some((r) => r.title === "ใบสั่งผลิต"));
  assert.match(read("app/(factory)/production-orders/page.tsx"), /<ProductionOrderList\s*\/>/);
  assert.match(read("app/(factory)/product-production-orders-v1/page.tsx"), /<ProductProductionOrdersV1Workspace\s*\/>/);
  assert.match(read("app/(factory)/bulk-production-orders/page.tsx"), /redirect\("\/product-production-orders-v1"\)/);
  assert.match(read("app/(factory)/production-receipts/page.tsx"), /redirect\("\/production-receipts-v1"\)/);
  for (const [pathname, expected] of [[incoming.href, incoming], [`${incoming.href}/existing-id`, incoming], [productV1.href, productV1]]) {
    assert.deepEqual(items.filter((r) => r.href && !r.alias && isNavigationActive(pathname,r.href)).map((r) => r.title), [expected.title]);
  }
  assert.equal(isNavigationActive("/production-orders-extra", incoming.href), false);
});
