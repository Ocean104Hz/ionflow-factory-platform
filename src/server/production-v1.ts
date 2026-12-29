import "server-only";
import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import {
  requireFactoryModule,
  type AuthenticatedFactoryUser,
} from "./auth/auth-service.ts";
import {
  consumeNumber,
  DocumentNumberError,
} from "./document-number/service.ts";
import { loadMasters } from "./factory-masters.ts";
import {
  MaterialStockError,
  moveMaterialStock,
} from "./production-rm-stock.ts";

import {
  PendingPackingError,
  savePendingPackingMovement,
  cancelPendingPackingSource,
} from "./production-pending-packing.ts";

import {
  blankMaster,
  deleteFormula,
  deleteMaster,
  componentSources,
  isStockIngredientComponent,
  saveFormula,
  saveMaster,
  selectDefault,
  stockIngredientSources,
  stockMasterSources,
  type BOMState,
  type Formula,
  type Master,
  type StockIngredientOption,
  type StockIngredientSource,
  type StockMasterOption,
  type StockMasterSource,
} from "../features/bom/bom-domain.ts";
import { validDay } from "../features/purchase-orders/po-domain.ts";
import { isManualMaterial } from "../features/product-production-orders-v1/order-materials.ts";
import {
  outputUnitOf,
  plannedOutput,
} from "../features/product-production-orders-v1/order-unit.ts";
import type { ProductionOrderV1 } from "../features/product-production-orders-v1/types";
import {
  newProductionReport,
  saveProductionReport,
  type FormulaMaterialSnapshot,
  type ProductionFormulaSheet,
  type ProductionReport,
} from "../features/production-flow/production-flow-domain.ts";
import type { ReceiptDocumentV1 } from "../features/production-receipts-v1/production-receipt-v1-types";

export const productionModules = {
  bom: "bom",
  order: "product_production_orders_v1",
  report: "production_reports",
  receipt: "production_receipts_v1",
} as const;
export type ProductionArea = keyof typeof productionModules;

export class ProductionError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function invalid(message = "ข้อมูลการผลิตไม่ถูกต้อง"): never {
  throw new ProductionError(400, message);
}
function stale(): never {
  throw new ProductionError(409, "ข้อมูลถูกแก้ไขแล้ว กรุณาเปิดรายการใหม่");
}
function obj(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== "object" || Array.isArray(input)) invalid();
  return input as Record<string, unknown>;
}
function str(input: unknown, max = 1000): string {
  if (typeof input !== "string" || input.length > max) invalid();
  return input.trim();
}
function fields<K extends string>(
  input: Record<string, unknown>,
  keys: readonly K[],
): Record<K, string> {
  return Object.fromEntries(
    keys.map((key) => [key, str(input[key] ?? "")]),
  ) as Record<K, string>;
}

function stockIngredientHash(code: string, name: string): string {
  return createHash("sha256")
    .update(
      JSON.stringify([code.trim().toUpperCase(), name.trim().toUpperCase()]),
    )
    .digest("hex")
    .slice(0, 16);
}

const stockSourceOrder: Record<StockIngredientSource, number> = {
  raw_material_code: 0,
  customer_material: 1,
  remaining_material_ff: 2,
  pending_packing: 3,
};

/** Active products of /production_pending_packing. The item id stays the same when a code or name is corrected. */
async function loadPendingPackingOptions(client: PoolClient) {
  const { rows } = await client.query<{
    id: string;
    code: string;
    name: string;
    unit: string;
  }>(`
    SELECT
      id::text AS id,
      BTRIM(COALESCE(code_new, code_old)) AS code,
      BTRIM(name) AS name,
      BTRIM(unit) AS unit
    FROM foliar_fertilizer.production_pending_packing_items
    WHERE is_active
  `);
  return rows.map((row) => ({
    ...row,
    id: `pend-pack:${row.id}`,
    source: "pending_packing" as const,
    detail: [stockIngredientSources.pending_packing, row.unit]
      .filter(Boolean)
      .join(" · "),
  }));
}

async function loadStockIngredientOptions(
  client: PoolClient,
): Promise<StockIngredientOption[]> {
  const rawCodes = await client.query<{
    code: string;
    name: string;
    category_code: string;
    category_name: string;
  }>(`
    SELECT
      BTRIM(code) AS code,
      BTRIM(name) AS name,
      BTRIM(category_code) AS category_code,
      BTRIM(category_name) AS category_name
    FROM foliar_fertilizer.m_stock_raw_material_codes
    WHERE is_active = true
    ORDER BY category_code, code
  `);

  const customerMaterials = await client.query<{
    code: string;
    name: string;
    unit: string;
    category: string;
    customer: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(l.source_data->'item'->>'code', ''))),
      UPPER(BTRIM(COALESCE(l.source_data->'item'->>'description', '')))
    )
      BTRIM(COALESCE(l.source_data->'item'->>'code', '')) AS code,
      BTRIM(COALESCE(l.source_data->'item'->>'description', '')) AS name,
      BTRIM(COALESCE(l.source_data->'item'->>'unit', '')) AS unit,
      BTRIM(COALESCE(l.source_data->'item'->>'material_type', '')) AS category,
      BTRIM(COALESCE(l.source_data->'item'->>'sales_customer', '')) AS customer
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    WHERE d.document_type = 'SNAPSHOT'
      AND d.status = 'CONFIRMED'
      AND left(d.source_group_code, length('stock_customer_materials:')) = 'stock_customer_materials:'
      AND d.customer_id IS NULL
      AND l.item_id IS NULL
      AND l.owner_kind = 'UNKNOWN'
      AND l.owner_customer_id IS NULL
      AND json_typeof(l.source_data) = 'object'
      AND json_typeof(l.source_data->'item') = 'object'
      AND (
        BTRIM(COALESCE(l.source_data->'item'->>'code', '')) <> ''
        OR BTRIM(COALESCE(l.source_data->'item'->>'description', '')) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(l.source_data->'item'->>'code', ''))),
      UPPER(BTRIM(COALESCE(l.source_data->'item'->>'description', ''))),
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const remainingMaterials = await client.query<{
    code: string;
    name: string;
    unit: string;
    category: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(i.name))
    )
      BTRIM(COALESCE(i.item_code, '')) AS code,
      BTRIM(i.name) AS name,
      BTRIM(COALESCE(i.stock_unit, '')) AS unit,
      BTRIM(COALESCE(i.item_group, '')) AS category
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
    WHERE d.document_type = 'SNAPSHOT'
      AND d.status = 'CONFIRMED'
      AND (
        d.source_group_code = 'stock_remaining_materials_ff'
        OR left(d.source_group_code, length('stock_remaining_materials_ff:')) = 'stock_remaining_materials_ff:'
      )
      AND i.item_type = 'PACKAGING'
      AND i.is_active = true
      AND l.owner_kind = 'COMPANY'
      AND (
        BTRIM(COALESCE(i.item_code, '')) <> ''
        OR BTRIM(i.name) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(i.name)),
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const options: StockIngredientOption[] = [
    ...rawCodes.rows.map((row) => ({
      id: `rm-code:${row.code}`,
      source: "raw_material_code" as const,
      code: row.code,
      name: row.name,
      unit: "",
      detail: [
        stockIngredientSources.raw_material_code,
        row.category_code && row.category_name
          ? `${row.category_code} ${row.category_name}`
          : row.category_name || row.category_code,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...customerMaterials.rows.map((row) => ({
      id: `cust-mat:${stockIngredientHash(row.code, row.name)}`,
      source: "customer_material" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [
        stockIngredientSources.customer_material,
        row.category,
        row.customer,
        row.unit,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...remainingMaterials.rows.map((row) => ({
      id: `rem-mat:${stockIngredientHash(row.code, row.name)}`,
      source: "remaining_material_ff" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [
        stockIngredientSources.remaining_material_ff,
        row.category,
        row.unit,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...(await loadPendingPackingOptions(client)),
  ];

  return options.sort((left, right) => {
    const orderDiff =
      stockSourceOrder[left.source] - stockSourceOrder[right.source];
    if (orderDiff !== 0) return orderDiff;
    if (!!left.code !== !!right.code) return left.code ? -1 : 1;
    const codeDiff = left.code.localeCompare(right.code, "th");
    if (codeDiff !== 0) return codeDiff;
    return left.name.localeCompare(right.name, "th");
  });
}

const stockMasterSourceOrder: Record<StockMasterSource, number> = {
  stock_products: 0,
  stock_products_bio: 1,
  stock_wip_ff: 2,
  stock_rm_ff: 3,
  pending_packing: 4,
};

async function loadStockMasterOptions(
  client: PoolClient,
): Promise<StockMasterOption[]> {
  const products = await client.query<{
    code: string;
    name: string;
    unit: string;
    category: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(i.name))
    )
      BTRIM(COALESCE(i.item_code, '')) AS code,
      BTRIM(i.name) AS name,
      BTRIM(COALESCE(i.stock_unit, '')) AS unit,
      BTRIM(COALESCE(i.item_group, '')) AS category
    FROM foliar_fertilizer.m_stock_items i
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.item_id = i.id
    JOIN foliar_fertilizer.m_stock_documents d ON d.id = l.document_id
    WHERE i.item_type = 'FG'
      AND i.is_active = true
      AND l.owner_kind = 'COMPANY'
      AND d.document_type = 'SNAPSHOT'
      AND d.status = 'CONFIRMED'
      AND (
        BTRIM(COALESCE(i.item_code, '')) <> ''
        OR BTRIM(i.name) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(i.name)),
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const bioProducts = await client.query<{
    code: string;
    name: string;
    unit: string;
    category: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(l.source_data->'item'->'code'->>'text', ''))),
      UPPER(BTRIM(COALESCE(l.source_data->'item'->'name'->>'text', '')))
    )
      BTRIM(COALESCE(l.source_data->'item'->'code'->>'text', '')) AS code,
      BTRIM(COALESCE(l.source_data->'item'->'name'->>'text', '')) AS name,
      BTRIM(COALESCE(l.source_data->'item'->'unit'->>'text', '')) AS unit,
      BTRIM(COALESCE(l.source_data->'item'->'group'->>'text', '')) AS category
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    WHERE d.document_type = 'SNAPSHOT'
      AND d.status = 'CONFIRMED'
      AND left(d.source_group_code, length('stock_products_bio:stock:')) = 'stock_products_bio:stock:'
      AND d.customer_id IS NULL
      AND l.item_id IS NULL
      AND l.owner_kind = 'UNKNOWN'
      AND l.owner_customer_id IS NULL
      AND json_typeof(l.source_data) = 'object'
      AND l.source_data->>'kind' = 'stock'
      AND json_typeof(l.source_data->'item') = 'object'
      AND (
        BTRIM(COALESCE(l.source_data->'item'->'code'->>'text', '')) <> ''
        OR BTRIM(COALESCE(l.source_data->'item'->'name'->>'text', '')) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(l.source_data->'item'->'code'->>'text', ''))),
      UPPER(BTRIM(COALESCE(l.source_data->'item'->'name'->>'text', ''))),
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const wipItems = await client.query<{
    code: string;
    name: string;
    unit: string;
    code_old: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN NULLIF(BTRIM(l.source_data->>'item_name'), '')
        END,
        i.name
      )))
    )
      BTRIM(COALESCE(i.item_code, '')) AS code,
      BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN NULLIF(BTRIM(l.source_data->>'item_name'), '')
        END,
        i.name
      )) AS name,
      BTRIM(COALESCE(i.stock_unit, '')) AS unit,
      BTRIM(COALESCE(i.legacy_code, '')) AS code_old
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
    WHERE d.status = 'CONFIRMED'
      AND i.item_type = 'WIP'
      AND i.is_active = true
      AND l.owner_kind = 'COMPANY'
      AND (
        (d.document_type = 'SNAPSHOT' AND d.source_group_code IN ('stock_wip_ff_year', 'stock_wip_ff_month'))
        OR d.document_type = 'OPENING'
      )
      AND (
        BTRIM(COALESCE(i.item_code, '')) <> ''
        OR BTRIM(COALESCE(
          CASE WHEN json_typeof(l.source_data) = 'object'
            THEN NULLIF(BTRIM(l.source_data->>'item_name'), '')
          END,
          i.name
        )) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN NULLIF(BTRIM(l.source_data->>'item_name'), '')
        END,
        i.name
      ))),
      (BTRIM(COALESCE(i.stock_unit, '')) <> '') DESC,
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const rmItems = await client.query<{
    code: string;
    name: string;
    unit: string;
  }>(`
    SELECT DISTINCT ON (
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN l.source_data->>'item_name'
        END,
        ''
      )))
    )
      BTRIM(COALESCE(i.item_code, '')) AS code,
      BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN l.source_data->>'item_name'
        END,
        ''
      )) AS name,
      BTRIM(COALESCE(i.stock_unit, '')) AS unit
    FROM foliar_fertilizer.m_stock_documents d
    JOIN foliar_fertilizer.r_stock_document_lines l ON l.document_id = d.id
    JOIN foliar_fertilizer.m_stock_items i ON i.id = l.item_id
    WHERE d.document_type = 'SNAPSHOT'
      AND d.source_group_code IN ('stock_rm_ff_year', 'stock_rm_ff_month')
      AND d.status = 'CONFIRMED'
      AND i.item_type = 'RM'
      AND i.is_active = true
      AND l.owner_kind = 'COMPANY'
      AND (
        BTRIM(COALESCE(i.item_code, '')) <> ''
        OR BTRIM(COALESCE(
          CASE WHEN json_typeof(l.source_data) = 'object'
            THEN l.source_data->>'item_name'
          END,
          ''
        )) <> ''
      )
    ORDER BY
      UPPER(BTRIM(COALESCE(i.item_code, ''))),
      UPPER(BTRIM(COALESCE(
        CASE WHEN json_typeof(l.source_data) = 'object'
          THEN l.source_data->>'item_name'
        END,
        ''
      ))),
      d.document_date DESC NULLS LAST,
      l.updated_at DESC,
      l.id DESC
  `);

  const options: StockMasterOption[] = [
    ...products.rows.map((row) => ({
      id: `fg:${stockIngredientHash(row.code, row.name)}`,
      source: "stock_products" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [stockMasterSources.stock_products, row.category, row.unit]
        .filter(Boolean)
        .join(" · "),
    })),
    ...bioProducts.rows.map((row) => ({
      id: `bio:${stockIngredientHash(row.code, row.name)}`,
      source: "stock_products_bio" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [stockMasterSources.stock_products_bio, row.category, row.unit]
        .filter(Boolean)
        .join(" · "),
    })),
    ...wipItems.rows.map((row) => ({
      id: `wip:${stockIngredientHash(row.code, row.name)}`,
      source: "stock_wip_ff" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [
        stockMasterSources.stock_wip_ff,
        row.code_old ? `รหัสเดิม: ${row.code_old}` : "",
        row.unit,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...rmItems.rows.map((row) => ({
      id: `rm-ff:${stockIngredientHash(row.code, row.name)}`,
      source: "stock_rm_ff" as const,
      code: row.code,
      name: row.name,
      unit: row.unit,
      detail: [
        stockMasterSources.stock_rm_ff,
        !row.name ? "ไม่มีชื่อรายการในต้นฉบับ" : "",
        row.unit,
      ]
        .filter(Boolean)
        .join(" · "),
    })),
    ...(await loadPendingPackingOptions(client)),
  ];

  return options.sort((left, right) => {
    const orderDiff =
      stockMasterSourceOrder[left.source] -
      stockMasterSourceOrder[right.source];
    if (orderDiff !== 0) return orderDiff;
    if (!!left.code !== !!right.code) return left.code ? -1 : 1;
    const codeDiff = left.code.localeCompare(right.code, "th");
    if (codeDiff !== 0) return codeDiff;
    return left.name.localeCompare(right.name, "th");
  });
}

async function storedBOM(client: PoolClient): Promise<BOMState> {
  const result = await client.query(
    "SELECT payload FROM foliar_fertilizer.production_bom WHERE id",
  );
  return result.rows[0]?.payload ?? { masters: [], formulas: [] };
}

async function productionBOM(client: PoolClient) {
  const [state, { rows }] = await Promise.all([
    storedBOM(client),
    loadMasters(client),
  ]);
  const materials = rows
    .filter((row) => row.kind === "materials")
    .flatMap((row) => {
      const unit = rows.find(
        (item) => item.kind === "units" && item.id === row.typeId,
      );
      return unit
        ? [
            {
              ...blankMaster(),
              id: "settings-" + row.id,
              code: row.code,
              name: row.name,
              type: "RAW_MATERIAL" as const,
              unit: unit.name,
              usageType:
                row.active && unit.active ? "ทะเบียนวัตถุดิบ" : "ปิดใช้งาน",
            },
          ]
        : [];
    });
  return {
    masters: [...state.masters, ...materials],
    formulas: state.formulas,
  };
}

export async function withProduction<T>(
  write: boolean,
  work: (client: PoolClient) => Promise<T>,
  connect = () => getFactoryDatabasePool().connect(),
) {
  const client = await connect();
  let broken = false;
  try {
    await client.query(write ? "BEGIN" : "BEGIN READ ONLY");
    if (write)
      await client.query(
        "SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)",
      );
    const result = await work(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }
    throw error;
  } finally {
    client.release(broken);
  }
}

function ensureEditorTimestamp(
  old: { updatedAt: string } | undefined,
  incoming: unknown,
) {
  if (old && old.updatedAt !== incoming) stale();
}

async function updateBOM(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  command: Record<string, unknown>,
  includeStockOptions = true,
): Promise<{
  state: BOMState;
  savedId?: string;
  ingredientOptions?: StockIngredientOption[];
}> {
  if (command.action === "import-batch") {
    const commands = command.commands;
    if (
      !Array.isArray(commands) ||
      commands.length < 1 ||
      commands.length > 100
    )
      invalid("นำเข้าได้ 1–100 รายการต่อครั้ง");
    let result:
      | {
          state: BOMState;
          savedId?: string;
          ingredientOptions?: StockIngredientOption[];
        }
      | undefined;
    for (const value of commands) {
      const item = obj(value);
      if (item.action !== "master" && item.action !== "formula")
        invalid("ประเภทการนำเข้าไม่ถูกต้อง");
      const row = obj(item.row);
      if (row.id !== "") invalid("นำเข้าสร้างรายการใหม่เท่านั้น");
      if (item.action === "formula" && item.default !== false)
        invalid("กำหนดสูตรเริ่มต้นผ่านหน้าจัดการสูตร");
      result = await updateBOM(client, user, item, false);
    }
    if (!result) invalid();
    return includeStockOptions
      ? {
          ...result,
          ingredientOptions: await loadStockIngredientOptions(client),
        }
      : result;
  }
  const state = await productionBOM(client);
  let stockOptions: StockIngredientOption[] | undefined;
  const at = new Date().toISOString();
  const id = crypto.randomUUID();
  let next: BOMState;
  let savedId: string | undefined;
  const action = str(command.action);
  try {
    if (action === "master") {
      const raw = obj(command.row);
      const input = fields(raw, [
        "id",
        "code",
        "name",
        "type",
        "unit",
        "usageType",
        "notes",
        "company",
        "process",
        "category",
        "brand",
        "department",
      ]);
      if (input.id.startsWith("settings-") || input.type === "RAW_MATERIAL")
        invalid("จัดการวัตถุดิบในตั้งค่าระบบ");
      const old = state.masters.find((row) => row.id === input.id);
      ensureEditorTimestamp(old, raw.updatedAt);
      savedId = input.id || id;
      next = saveMaster(
        state,
        {
          ...blankMaster(),
          ...input,
          type: input.type as Master["type"],
          defaultFormulaId: old?.defaultFormulaId ?? null,
        },
        savedId,
        at,
      );
    } else if (action === "formula") {
      const raw = obj(command.row);
      const input = fields(raw, [
        "id",
        "masterId",
        "code",
        "name",
        "version",
        "status",
        "unit",
        "effectiveDate",
        "notes",
      ]);
      const old = state.formulas.find((row) => row.id === input.id);
      ensureEditorTimestamp(old, raw.updatedAt);
      stockOptions = await loadStockIngredientOptions(client);
      const stockById = new Map(stockOptions.map((item) => [item.id, item]));
      function components(value: unknown, group: "ingredients" | "packaging") {
        if (!Array.isArray(value) || value.length > 200) invalid();
        return value.map((entry) => {
          const row = obj(entry);
          const data = fields(row, ["materialId", "unit", "remarks"]);
          if (typeof row.quantity !== "number") invalid();
          const material = state.masters.find(
            (item) => item.id === data.materialId,
          );
          if (material) {
            if (
              material.usageType === "ปิดใช้งาน" &&
              ![...(old?.ingredients ?? []), ...(old?.packaging ?? [])].some(
                (item) => item.materialId === material.id,
              )
            )
              invalid("เลือกวัตถุดิบที่เปิดใช้งาน");
            return { ...data, quantity: row.quantity };
          }
          const live = stockById.get(data.materialId);
          if (live && componentSources[group].includes(live.source)) {
            return {
              ...data,
              quantity: row.quantity,
              materialCode: live.code,
              materialName: live.name,
              materialSource: live.source,
            };
          }
          const previous = old?.[group].find(
            (item) => item.materialId === data.materialId,
          );
          if (previous && isStockIngredientComponent(previous)) {
            return {
              ...data,
              quantity: row.quantity,
              materialCode: previous.materialCode,
              materialName: previous.materialName,
              materialSource: previous.materialSource,
            };
          }
          const label = group === "packaging" ? "บรรจุภัณฑ์" : "วัตถุดิบ";
          invalid(`ไม่พบ${label}ที่เลือก หรือ${label}ถูกปิดใช้งาน`);
        });
      }
      if (typeof raw.batchSize !== "number") invalid();
      savedId = input.id || id;
      next = saveFormula(
        state,
        {
          ...input,
          status: input.status as Formula["status"],
          batchSize: raw.batchSize,
          createdAt: "",
          updatedAt: "",
          history: [],
          ingredients: components(raw.ingredients, "ingredients"),
          packaging: components(raw.packaging, "packaging"),
        },
        command.default === true,
        savedId,
        at,
      );
    } else if (action === "default") {
      next = selectDefault(
        state,
        str(command.masterId),
        command.formulaId === null ? null : str(command.formulaId),
        at,
      );
    } else if (action === "delete-master") {
      const masterId = str(command.id);
      if (masterId.startsWith("settings-"))
        invalid("จัดการวัตถุดิบในตั้งค่าระบบ");
      next = deleteMaster(state, masterId);
    } else if (action === "delete-formula") {
      next = deleteFormula(state, str(command.id), at);
    } else invalid();
  } catch (error) {
    if (error instanceof ProductionError) throw error;
    invalid(error instanceof Error ? error.message : "แก้ไขสูตรไม่สำเร็จ");
  }
  const stored = {
    masters: next.masters
      .filter((row) => !row.id.startsWith("settings-"))
      .map((row) =>
        row.updatedAt === at ? { ...row, updatedBy: user.displayName } : row,
      ),
    formulas: next.formulas.map((row) => ({
      ...row,
      history: row.history.map((event) =>
        event.at === at ? { ...event, actor: user.displayName } : event,
      ),
    })),
  };
  await client.query(
    "INSERT INTO foliar_fertilizer.production_bom (id,payload) VALUES (true,$1) ON CONFLICT (id) DO UPDATE SET payload=EXCLUDED.payload",
    [JSON.stringify(stored)],
  );
  return {
    state: {
      ...stored,
      masters: [
        ...stored.masters,
        ...next.masters.filter((row) => row.id.startsWith("settings-")),
      ],
    },
    savedId,
    ...(includeStockOptions
      ? {
          ingredientOptions:
            stockOptions ?? (await loadStockIngredientOptions(client)),
        }
      : {}),
  };
}

async function listDocuments<T>(
  client: PoolClient,
  kind: Exclude<ProductionArea, "bom">,
): Promise<T[]> {
  const result = await client.query(
    "SELECT payload FROM foliar_fertilizer.production_v1_documents WHERE kind=$1 AND (kind <> 'order' OR NOT (payload ? 'deletedAt')) ORDER BY document_date DESC, document_no DESC",
    [kind],
  );
  return result.rows.map((row) => row.payload as T);
}

async function numberFor(
  client: PoolClient,
  kind: Exclude<ProductionArea, "bom">,
  prefix: string,
  date: string,
) {
  const monthly = `${prefix}-${date.slice(2, 4)}${date.slice(5, 7)}`;
  const result = await client.query<{ next: number }>(
    `SELECT greatest(
       coalesce((SELECT max(substring(document_no from $3::int)::int) FROM foliar_fertilizer.production_v1_documents WHERE kind=$1 AND document_no LIKE $2),0),
       coalesce((SELECT max(sequence) FROM foliar_fertilizer.document_number_reservations WHERE document_type=$4 AND document_no LIKE $2 AND status='reserved' AND expires_at>clock_timestamp()),0)
     )+1 AS next`,
    [kind, monthly + "%", monthly.length + 1, productionModules[kind]],
  );
  return monthly + String(result.rows[0].next).padStart(3, "0");
}

async function writeDocument(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  kind: Exclude<ProductionArea, "bom">,
  id: string,
  number: string,
  date: string,
  orderId: string | null,
  payload: object,
) {
  await client.query(
    `INSERT INTO foliar_fertilizer.production_v1_documents (id,kind,document_no,document_date,order_id,payload,actor_id)
      VALUES ($1,$2,$3,$4,$5,$6,$7)
      ON CONFLICT (id) DO UPDATE SET document_date=EXCLUDED.document_date,payload=EXCLUDED.payload,
        actor_id=EXCLUDED.actor_id,saved_at=now() WHERE production_v1_documents.kind=EXCLUDED.kind`,
    [id, kind, number, date, orderId, JSON.stringify(payload), user.id],
  );
}

// PRD number allocation. All writes run under withProduction's transaction lock.
async function nextPrdCandidate(client: PoolClient, date: string) {
  const yy = date.slice(2, 4),
    mm = date.slice(5, 7);
  const prefix = `PRD-${yy}${mm}`;
  const result = await client.query<{ seq: string; reused: boolean }>(
    `
    WITH reusable AS (
      SELECT r.seq FROM foliar_fertilizer.production_order_doc_no_reservations r
      WHERE r.prefix='PRD' AND r.yy=$1 AND r.mm=$2
        AND r.status='reserved' AND r.expires_at <= now()
        AND NOT EXISTS (SELECT 1 FROM foliar_fertilizer.production_v1_documents d WHERE d.kind='order' AND d.document_no=r.doc_no)
        AND NOT EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations shared
          WHERE shared.document_type='product_production_orders_v1' AND (shared.document_no=r.doc_no OR
            (shared.period_key='20'||r.yy||r.mm AND shared.sequence=r.seq)))
      ORDER BY r.seq LIMIT 1
    ), highest AS (
      SELECT greatest(
        coalesce((SELECT last_seq FROM foliar_fertilizer.production_order_doc_no_counters WHERE prefix='PRD' AND yy=$1 AND mm=$2),0),
        coalesce((SELECT max(seq) FROM foliar_fertilizer.production_order_doc_no_reservations WHERE prefix='PRD' AND yy=$1 AND mm=$2),0),
        coalesce((SELECT max(sequence) FROM foliar_fertilizer.document_number_reservations WHERE document_type='product_production_orders_v1' AND period_key='20'||$1||$2),0),
        coalesce((SELECT max(substring(document_no from 9)::integer) FROM foliar_fertilizer.production_v1_documents
          WHERE kind='order' AND document_no ~ '^PRD-[0-9]{2}(0[1-9]|1[0-2])[0-9]{3,}$' AND left(document_no,8)=$3),0)
      ) AS seq
    )
    SELECT seq::text, true AS reused FROM reusable
    UNION ALL SELECT (seq+1)::text, false FROM highest WHERE NOT EXISTS (SELECT 1 FROM reusable)
  `,
    [yy, mm, prefix],
  );
  const seq = Number(result.rows[0]?.seq);
  if (!Number.isSafeInteger(seq) || seq < 1 || seq > 2147483647)
    invalid("ไม่สามารถสร้างลำดับ PRD ได้");
  return { docNo: prefix + String(seq).padStart(3, "0"), yy, mm, seq };
}

async function reservePrdNumber(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  date: string,
  expected: string,
) {
  const candidate = await nextPrdCandidate(client, date);
  if (candidate.docNo !== expected)
    return { reserved: false as const, candidate };
  await client.query(
    `INSERT INTO foliar_fertilizer.production_order_doc_no_counters (prefix,yy,mm,last_seq)
    VALUES ('PRD',$1,$2,$3) ON CONFLICT (prefix,yy,mm) DO UPDATE
    SET last_seq=greatest(production_order_doc_no_counters.last_seq,EXCLUDED.last_seq), updated_at=now()`,
    [candidate.yy, candidate.mm, candidate.seq],
  );
  const id = crypto.randomUUID();
  const result = await client.query<{ expires_at: Date }>(
    `INSERT INTO foliar_fertilizer.production_order_doc_no_reservations
    (id,doc_no,prefix,yy,mm,seq,reserved_by,reserved_at,expires_at)
    VALUES ($1,$2,'PRD',$3,$4,$5,$6,now(),now()+interval '24 hours')
    ON CONFLICT (doc_no) DO UPDATE SET id=EXCLUDED.id,reserved_by=EXCLUDED.reserved_by,
      reserved_at=EXCLUDED.reserved_at,expires_at=EXCLUDED.expires_at,updated_at=now()
    WHERE production_order_doc_no_reservations.status='reserved' AND production_order_doc_no_reservations.expires_at<=now()
    RETURNING expires_at`,
    [id, candidate.docNo, candidate.yy, candidate.mm, candidate.seq, user.id],
  );
  if (!result.rows[0])
    throw new ProductionError(409, "เลข PRD ถูกจองแล้ว กรุณาลองใหม่");
  return {
    reserved: true as const,
    reservation: {
      ...candidate,
      reservationId: id,
      expiresAt: result.rows[0].expires_at.toISOString(),
    },
  };
}

async function requirePrdReservation(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  date: string,
  reservationId: string,
) {
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
      reservationId,
    )
  )
    invalid("กรุณาจองเลข PRD ก่อนบันทึก");
  const result = await client.query<{ doc_no: string }>(
    `SELECT r.doc_no FROM foliar_fertilizer.production_order_doc_no_reservations r
    WHERE r.id=$1 AND r.reserved_by=$2 AND r.yy=$3 AND r.mm=$4 AND r.status='reserved' AND r.expires_at>now()
    AND NOT EXISTS (SELECT 1 FROM foliar_fertilizer.production_v1_documents d WHERE d.kind='order' AND d.document_no=r.doc_no)
    AND NOT EXISTS (SELECT 1 FROM foliar_fertilizer.document_number_reservations shared
      WHERE shared.document_type='product_production_orders_v1' AND (shared.document_no=r.doc_no OR
        (shared.period_key='20'||r.yy||r.mm AND shared.sequence=r.seq)))
    FOR UPDATE`,
    [reservationId, user.id, date.slice(2, 4), date.slice(5, 7)],
  );
  if (!result.rows[0])
    throw new ProductionError(
      409,
      "เลข PRD ไม่สามารถใช้ได้ กรุณาล้างเลขและสร้างใหม่",
    );
  return result.rows[0].doc_no;
}

function decimal(value: string) {
  if (!/^\d{1,9}(?:\.\d{1,3})?$/.test(value))
    invalid("จำนวนต้องเป็นตัวเลขและมีทศนิยมไม่เกิน 3 ตำแหน่ง");
  return Number(value);
}

type ManagedProductionOrder = ProductionOrderV1 & { revision?: string };

const PENDING_PACKING_ORDER_SOURCE = "PRODUCTION_ORDER";

async function syncOrderPendingPacking(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  order: ManagedProductionOrder,
  previous?: ManagedProductionOrder,
): Promise<void> {
  try {
    // เอกสารเก่าที่ไม่เคยเชื่อมระบบจะไม่ถูกนำเข้าย้อนหลัง
    if (previous) {
      const existing = await client.query<{
        linked: boolean;
      }>(
        `
          SELECT EXISTS (
            SELECT 1
            FROM
              foliar_fertilizer.production_pending_packing_movements
            WHERE source_type = $1
              AND source_document_id = $2
              AND movement_type = 'RECEIVED'
              AND status = 'CONFIRMED'
          ) AS linked
        `,
        [PENDING_PACKING_ORDER_SOURCE, previous.id],
      );

      if (!existing.rows[0]?.linked) {
        return;
      }
    }

    // โครงสร้างใบสั่งผลิตปัจจุบันรองรับสินค้าหนึ่งรายการ
    if (order.sheet.lines.length !== 1) {
      invalid("โครงสร้างใบสั่งผลิตไม่รองรับการเชื่อมสินค้ารอบรรจุ");
    }

    const line = order.sheet.lines[0];

    if (!Number.isFinite(line.plannedQuantity) || line.plannedQuantity <= 0) {
      invalid("จำนวนสินค้ารอบรรจุต้องมากกว่า 0");
    }

    await savePendingPackingMovement(client, {
      item: {
        codeNew: null,
        codeOld: line.productCode,
        name: line.productName,
        unit: line.plannedUnit,
      },

      movementDate: order.date,

      movementType: "RECEIVED",

      quantity: String(line.plannedQuantity),

      sourceType: PENDING_PACKING_ORDER_SOURCE,

      sourceDocumentId: order.id,

      sourceDocumentNo: order.documentNumber,

      sourceLineId: order.id,

      remark: `รับเข้าจากใบสั่งผลิต ${order.documentNumber}`,

      actorId: user.id,
    });
  } catch (error) {
    if (error instanceof PendingPackingError) {
      throw new ProductionError(error.status, error.message);
    }

    throw error;
  }
}

async function cancelOrderPendingPacking(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  order: ManagedProductionOrder,
): Promise<void> {
  try {
    await cancelPendingPackingSource(client, {
      sourceType: PENDING_PACKING_ORDER_SOURCE,

      sourceDocumentId: order.id,

      actorId: user.id,
    });
    // In the same transaction, before marking the order deleted, fail closed
    // if any confirmed receipt is left (including rows from older writers).
    const remaining = await client.query<{ linked: boolean }>(
      `SELECT EXISTS (SELECT FROM foliar_fertilizer.production_pending_packing_movements
        WHERE source_type=$1 AND source_document_id=$2 AND status='CONFIRMED') AS linked`,
      [PENDING_PACKING_ORDER_SOURCE, order.id],
    );
    if (remaining.rows[0]?.linked !== false) {
      throw new ProductionError(409, "ยังมียอดสินค้ารอบรรจุค้างอยู่");
    }
  } catch (error) {
    if (error instanceof PendingPackingError) {
      throw new ProductionError(error.status, error.message);
    }

    throw error;
  }
}

async function manageableOrder(
  client: PoolClient,
  command: Record<string, unknown>,
) {
  const id = str(command.id, 36);
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
  )
    invalid("รหัสใบสั่งผลิตไม่ถูกต้อง");
  const result = await client.query<{ payload: ManagedProductionOrder }>(
    `
    SELECT payload FROM foliar_fertilizer.production_v1_documents
    WHERE id=$1 AND kind='order' AND NOT (payload ? 'deletedAt') FOR UPDATE`,
    [id],
  );
  const order = result.rows[0]?.payload;
  if (!order)
    throw new ProductionError(404, "ไม่พบใบสั่งผลิตหรือเอกสารถูกลบแล้ว");
  if (order.id !== id || (order.revision ?? order.createdAt) !== command.expectedRevision) stale();
  const linked = await client.query<{ linked: boolean }>(
    `
    SELECT EXISTS (SELECT 1 FROM foliar_fertilizer.production_v1_documents
      WHERE order_id=$1 AND kind IN ('report','receipt')) AS linked`,
    [id],
  );
  if (linked.rows[0]?.linked)
    throw new ProductionError(
      409,
      "ไม่สามารถแก้ไขหรือลบใบสั่งผลิตที่มีรายงานการผลิตหรือใบรับยอดผลิตอ้างอิงแล้ว",
    );
  return order;
}

async function updateStoredOrder(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  order: ManagedProductionOrder & { deletedAt?: string; deletedBy?: string },
) {
  const result = await client.query(
    `UPDATE foliar_fertilizer.production_v1_documents
    SET document_date=$2, payload=$3, actor_id=$4, saved_at=now()
    WHERE id=$1 AND kind='order' AND NOT (payload ? 'deletedAt')`,
    [order.id, order.date, JSON.stringify(order), user.id],
  );
  if (result.rowCount !== 1) stale();
}

async function deleteOrder(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  command: Record<string, unknown>,
) {
  const order = await manageableOrder(client, command);

  const stock = await orderStock(client, order.date, [], order);

  // ยกเลิกยอดรับเข้าสินค้ารอบรรจุ
  await cancelOrderPendingPacking(client, user, order);

  // รักษาเลขเอกสารและประวัติเดิม
  await updateStoredOrder(client, user, {
    ...order,
    ...stock,
    revision: crypto.randomUUID(),
    deletedAt: new Date().toISOString(),
    deletedBy: user.id,
  });

  return {
    id: order.id,
    documentNumber: order.documentNumber,
  };
}

/** Only the raw materials of an order leave stock; its packaging does not. */
async function orderStock(
  client: PoolClient,
  date: string,
  materials: FormulaMaterialSnapshot[],
  previous?: ManagedProductionOrder,
) {
  try {
    return await moveMaterialStock(
      client,
      date,
      materials,
      previous?.stockPostings,
    );
  } catch (error) {
    if (error instanceof MaterialStockError)
      throw new ProductionError(409, error.message);
    throw error;
  }
}

/** The form may change the formula's materials for one order. The BOM itself is never changed here. */
async function orderMaterials(
  client: PoolClient,
  input: unknown,
  base: FormulaMaterialSnapshot[],
): Promise<FormulaMaterialSnapshot[]> {
  if (input === undefined) return base;
  if (!Array.isArray(input) || input.length < 1 || input.length > 100)
    invalid("ใบสั่งผลิตต้องมีวัตถุดิบ 1–100 รายการ");
  const rows = input.map((entry) => {
    const raw = obj(entry);
    const row = fields(raw, ["materialId", "code", "name", "unit"]);
    const quantity = raw.quantity;
    if (
      typeof quantity !== "number" ||
      !Number.isFinite(quantity) ||
      quantity <= 0 ||
      quantity > 1e12
    )
      invalid("ปริมาณวัตถุดิบต้องเป็นตัวเลขที่มากกว่า 0");
    if (!row.materialId || !row.unit)
      invalid("กรุณาระบุวัตถุดิบและหน่วยให้ครบ");
    return { ...row, quantity };
  });
  if (new Set(rows.map((row) => row.materialId)).size !== rows.length)
    invalid("วัตถุดิบในใบสั่งผลิตซ้ำ");
  const known = new Map(base.map((item) => [item.materialId, item]));
  const needsStock = rows.some(
    (row) => !known.has(row.materialId) && !isManualMaterial(row.materialId),
  );
  const stock = new Map(
    needsStock
      ? (await loadStockIngredientOptions(client)).map((item) => [
          item.id,
          item,
        ])
      : [],
  );
  return rows.map(({ materialId, code, name, unit, quantity }) => {
    // Codes and names of known materials come from the server, not from the browser.
    const source = known.get(materialId);
    if (source) return { ...source, unit, quantity };
    const option = stock.get(materialId);
    if (option)
      return {
        materialId,
        code: option.code,
        name: option.name,
        unit,
        quantity,
        remarks: "",
      };
    if (!isManualMaterial(materialId) || materialId.length > 60)
      invalid("ไม่พบวัตถุดิบที่เลือก กรุณาเลือกใหม่");
    if (!name) invalid("กรุณาระบุชื่อวัตถุดิบ");
    return { materialId, code, name, unit, quantity, remarks: "" };
  });
}

async function createOrder(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  input: unknown,
  previous?: ManagedProductionOrder,
): Promise<ManagedProductionOrder> {
  const raw = obj(input);
  const head = fields(raw, [
    "date",
    "location",
    "formulaId",
    "amount",
    "note",
    "mixingReference",
  ]);
  if (!validDay(head.date) || !head.location)
    invalid("กรุณาระบุวันที่และสถานที่ผลิต");
  if (previous && head.date.slice(0, 7) !== previous.date.slice(0, 7))
    invalid("แก้ไขวันที่ข้ามเดือนหรือปีของเลข PRD เดิมไม่ได้");
  const amount = decimal(head.amount);
  if (amount <= 0) invalid("จำนวนที่สั่งผลิตต้องมากกว่า 0");
  const signers = fields(obj(raw.signers), [
    "preparedBy",
    "qaOfficer",
    "productionOfficer",
    "manager",
  ]);
  if (!Array.isArray(raw.rows) || raw.rows.length > 100) invalid();
  const rows = raw.rows.map((item) => {
    const row = fields(obj(item), [
      "id",
      "date",
      "lineT1Qty",
      "lineT1Lot",
      "lineT2Qty",
      "lineT2Lot",
      "lineT4Qty",
      "lineT4Lot",
      "shift",
      "producer",
    ]);
    if (!row.id || (row.date && !validDay(row.date)))
      invalid("วันที่หรือรหัสแถวผลิตไม่ถูกต้อง");
    for (const value of [row.lineT1Qty, row.lineT2Qty, row.lineT4Qty])
      if (value) decimal(value);
    return row;
  });
  if (new Set(rows.map((row) => row.id)).size !== rows.length)
    invalid("รหัสแถวผลิตซ้ำ");
  if (previous && previous.formulaId === head.formulaId) {
    if (previous.sheet.lines.length !== 1)
      invalid("โครงสร้างใบสูตรเดิมไม่รองรับการแก้ไข");
    const oldAmount = decimal(previous.amount);
    if (oldAmount <= 0) invalid("จำนวนเดิมของใบสั่งผลิตไม่ถูกต้อง");
    const ratio = amount / oldAmount;
    const scale = (value: number) => {
      const next = value * ratio;
      if (!Number.isFinite(next))
        invalid("ปริมาณวัตถุดิบตามสูตรสูงเกินขอบเขตที่รองรับ");
      return next;
    };
    const sheet: ProductionFormulaSheet = {
      ...previous.sheet,
      orderDate: head.date,
      lines:
        ratio === 1
          ? previous.sheet.lines
          : previous.sheet.lines.map((line) => ({
              ...line,
              plannedQuantity: plannedOutput(ratio, line.plannedQuantity),
              batchCount: scale(line.batchCount),
              ingredients: line.ingredients.map((item) => ({
                ...item,
                quantity: scale(item.quantity),
              })),
              packaging: line.packaging.map((item) => ({
                ...item,
                quantity: scale(item.quantity),
              })),
            })),
    };
    sheet.lines = [
      {
        ...sheet.lines[0],
        ingredients: await orderMaterials(
          client,
          raw.materials,
          sheet.lines[0].ingredients,
        ),
      },
    ];
    const stock = await orderStock(
      client,
      head.date,
      sheet.lines[0].ingredients,
      previous,
    );

    const order = {
      ...previous,
      ...head,
      ...stock,
      sheet,
      rows,
      signers,
      revision: crypto.randomUUID(),
    };

    await syncOrderPendingPacking(client, user, order, previous);

    await updateStoredOrder(client, user, order);

    return order;
  }
  const bom = await productionBOM(client);
  const formula = bom.formulas.find(
    (item) => item.id === head.formulaId && item.status === "ACTIVE",
  );
  const product = bom.masters.find((item) => item.id === formula?.masterId);
  if (!formula || !product) invalid("กรุณาเลือกสูตร BOM ที่เปิดใช้งาน");
  const plannedUnit = outputUnitOf(formula.unit);
  if (!plannedUnit) invalid("สูตร BOM ยังไม่ได้ระบุหน่วย");
  // The amount multiplies the formula; reports are checked against the output it stands for.
  const batchCount = amount;
  const plannedQuantity = plannedOutput(amount, formula.batchSize);
  if (!Number.isFinite(plannedQuantity))
    invalid("ปริมาณการผลิตสูงเกินขอบเขตที่รองรับ");
  const needsStock = [...formula.ingredients, ...formula.packaging].some(
    (item) => isStockIngredientComponent(item),
  );
  const stockById = needsStock
    ? new Map(
        (await loadStockIngredientOptions(client)).map((item) => [
          item.id,
          item,
        ]),
      )
    : new Map<string, StockIngredientOption>();
  const snapshot = (items: Formula["ingredients"]) =>
    items.map((item) => {
      const material = bom.masters.find((row) => row.id === item.materialId);
      if (material) {
        if (material.usageType === "ปิดใช้งาน")
          invalid("สูตรมีวัตถุดิบที่ยังไม่เปิดใช้งาน");
        const quantity = item.quantity * batchCount;
        if (!Number.isFinite(quantity))
          invalid("ปริมาณวัตถุดิบตามสูตรสูงเกินขอบเขตที่รองรับ");
        return { ...item, code: material.code, name: material.name, quantity };
      }
      if (isStockIngredientComponent(item)) {
        const live = stockById.get(item.materialId);
        const quantity = item.quantity * batchCount;
        if (!Number.isFinite(quantity))
          invalid("ปริมาณวัตถุดิบตามสูตรสูงเกินขอบเขตที่รองรับ");
        return {
          ...item,
          code: live?.code ?? item.materialCode ?? "",
          name: live?.name ?? item.materialName ?? "",
          quantity,
        };
      }
      invalid("สูตรมีวัตถุดิบที่ยังไม่เปิดใช้งาน");
    });
  const id = previous?.id ?? crypto.randomUUID();
  const reservationId = previous
    ? ""
    : typeof raw.numberReservationId === "string"
      ? str(raw.numberReservationId, 36)
      : str(raw.reservationId, 36);
  const centralReservationId =
    typeof raw.numberReservationId === "string"
      ? str(raw.numberReservationId, 36)
      : "";
  const number =
    previous?.documentNumber ??
    (centralReservationId
      ? str(raw.documentNumber, 100)
      : await requirePrdReservation(client, user, head.date, reservationId));
  const at = new Date().toISOString();
  const sheet: ProductionFormulaSheet = {
    id,
    orderId: id,
    orderNumber: number,
    orderDate: head.date,
    issuedAt: at,
    issuedBy: user.displayName,
    lines: [
      {
        orderLineId: id,
        inventoryItemId: "",
        productCode: product.code,
        productName: product.name,
        lot: "",
        plannedQuantity,
        plannedUnit,
        formulaId: formula.id,
        formulaCode: formula.code,
        formulaName: formula.name,
        formulaVersion: formula.version,
        batchSize: formula.batchSize,
        batchUnit: formula.unit,
        batchCount,
        ingredients: await orderMaterials(
          client,
          raw.materials,
          snapshot(formula.ingredients),
        ),
        packaging: snapshot(formula.packaging),
      },
    ],
  };
  const stock = await orderStock(
    client,
    head.date,
    sheet.lines[0].ingredients,
    previous,
  );

  const order = {
    ...head,
    ...stock,
    id,
    documentNumber: number,
    sheet,
    rows,
    signers,
    createdAt: previous?.createdAt ?? at,
    revision: crypto.randomUUID(),
  };

  // เชื่อมยอดรับเข้าสินค้ารอบรรจุ
  await syncOrderPendingPacking(client, user, order, previous);

  if (previous) {
    await updateStoredOrder(client, user, order);
    return order;
  }

  if (centralReservationId)
    await consumeNumber(client, user, "product_production_orders_v1", {
      reservationId: centralReservationId,
      documentNo: number,
      date: head.date,
      documentId: id,
    });
  await writeDocument(
    client,
    user,
    "order",
    id,
    number,
    head.date,
    null,
    order,
  );
  const used = centralReservationId
    ? null
    : await client.query(
        `UPDATE foliar_fertilizer.production_order_doc_no_reservations
    SET status='used',used_at=now(),production_order_id=$2,updated_at=now()
    WHERE id=$1 AND reserved_by=$3 AND status='reserved'`,
        [reservationId, id, user.id],
      );
  if (used && used.rowCount !== 1)
    throw new ProductionError(409, "ไม่สามารถยืนยันการใช้เลข PRD ได้");
  return order;
}

type SavedReceipt = ReceiptDocumentV1 & {
  id: string;
  orderId: string;
  createdAt: string;
};
type OrderOption = Pick<
  ProductionOrderV1,
  "id" | "documentNumber" | "location"
>;

async function createReceipt(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  input: unknown,
): Promise<SavedReceipt> {
  const raw = obj(input);
  const header = fields(raw, [
    "location",
    "documentDate",
    "productionOrderNumber",
    "warehouseOfficer",
    "inspector",
    "note",
  ]);
  if (!header.location || !validDay(header.documentDate))
    invalid("กรุณาระบุสถานที่และวันที่ใบรับยอดผลิต");
  const orders = await listDocuments<ProductionOrderV1>(client, "order");
  const order = orders.find((row) => row.id === raw.orderId);
  if (!order) invalid("กรุณาเลือกใบสั่งผลิต V1");
  const { rows } = await loadMasters(client);
  const units = new Set(
    rows
      .filter((row) => row.kind === "units" && row.active)
      .map((row) => row.name),
  );
  function items(key: string) {
    const entries = raw[key];
    if (!Array.isArray(entries) || entries.length > 100) invalid();
    return entries
      .map((entry) =>
        fields(obj(entry), [
          "id",
          "name",
          "sizeKg",
          "quantity",
          "unit",
          "lot",
          "note",
        ]),
      )
      .filter(
        (row) => row.name || row.sizeKg || row.quantity || row.lot || row.note,
      )
      .map((row) => {
        if (
          !row.id ||
          !row.name ||
          !units.has(row.unit) ||
          decimal(row.quantity) <= 0
        )
          invalid("กรุณาระบุชื่อ จำนวน และหน่วยนับที่เปิดใช้งานในใบรับยอดผลิต");
        if (row.sizeKg && decimal(row.sizeKg) <= 0)
          invalid("ขนาดต้องมากกว่า 0");
        return row;
      });
  }
  const p1Items = items("p1Items"),
    p2Items = items("p2Items"),
    moldingItems = items("moldingItems");
  const all = [...p1Items, ...p2Items, ...moldingItems];
  if (!all.length || new Set(all.map((row) => row.id)).size !== all.length)
    invalid("กรุณาเพิ่มรายการรับยอดผลิตอย่างน้อย 1 รายการ");
  const documentNumber =
    typeof raw.documentNumber === "string"
      ? str(raw.documentNumber, 100)
      : await numberFor(client, "receipt", "PRV", header.documentDate);
  const reservationId =
    typeof raw.reservationId === "string" ? raw.reservationId : "";
  const doc = {
    ...header,
    id: crypto.randomUUID(),
    orderId: order.id,
    productionOrderNumber: order.documentNumber,
    documentNumber,
    p1Items,
    p2Items,
    moldingItems,
    createdAt: new Date().toISOString(),
  };
  if (reservationId)
    await consumeNumber(client, user, "production_receipts_v1", {
      reservationId,
      documentNo: documentNumber,
      date: header.documentDate,
      documentId: doc.id,
    });
  await writeDocument(
    client,
    user,
    "receipt",
    doc.id,
    documentNumber,
    doc.documentDate,
    order.id,
    doc,
  );
  return doc;
}

async function updateReport(
  client: PoolClient,
  user: AuthenticatedFactoryUser,
  input: unknown,
) {
  const raw = obj(input);
  const fieldsToSave = fields(raw, [
    "id",
    "orderId",
    "documentNumber",
    "reportDate",
    "shift",
    "productionLine",
    "startTime",
    "endTime",
    "operator",
    "note",
  ]);
  const orders = await listDocuments<ProductionOrderV1>(client, "order");
  const order = orders.find((row) => row.id === fieldsToSave.orderId);
  if (!order) invalid("ไม่พบใบสั่งผลิต V1 ที่อ้างอิง");
  const reports = await listDocuments<ProductionReport>(client, "report");
  const previous = reports.find((row) => row.id === fieldsToSave.id);
  if (fieldsToSave.id && (!previous || previous.orderId !== order.id))
    invalid("เปลี่ยนใบสั่งผลิตต้นทางของรายงานเดิมไม่ได้");
  ensureEditorTimestamp(previous, raw.updatedAt);
  if (
    previous?.status === "RECORDED" &&
    (await listDocuments<SavedReceipt>(client, "receipt")).some(
      (row) => row.orderId === order.id,
    )
  )
    invalid("แก้รายงานไม่ได้ เนื่องจากมีใบรับยอดผลิตแล้ว");
  const status = raw.status;
  if (status !== "DRAFT" && status !== "RECORDED") invalid();
  if (previous?.status === "RECORDED" && status === "DRAFT")
    invalid("รายงานที่บันทึกแล้วกลับเป็นฉบับร่างไม่ได้");
  if (fieldsToSave.reportDate && !validDay(fieldsToSave.reportDate))
    invalid("วันที่รายงานไม่ถูกต้อง");
  if (
    !(raw.goodQuantity === null || typeof raw.goodQuantity === "number") ||
    !(raw.wasteQuantity === null || typeof raw.wasteQuantity === "number") ||
    !Array.isArray(raw.materials)
  )
    invalid();
  const submitted = raw.materials.map(obj);
  const day = fieldsToSave.reportDate || order.date;
  const number =
    previous?.documentNumber ?? str(fieldsToSave.documentNumber, 100);
  if (!previous) {
    if (typeof raw.reservationId !== "string")
      throw new DocumentNumberError(409, "กรุณาจองเลขรายงานก่อนบันทึก");
  }
  const report = newProductionReport(order.sheet, order.id, number);
  if (submitted.length !== report.materials.length)
    invalid("รายการวัตถุดิบไม่ตรงกับสูตร");
  const materials = report.materials.map((row) => {
    const amount = submitted.find(
      (item) => item.materialId === row.materialId,
    )?.actualQuantity;
    if (!(amount === null || typeof amount === "number"))
      invalid("รายการวัตถุดิบไม่ตรงกับสูตร");
    return { ...row, actualQuantity: amount };
  });
  const result = saveProductionReport(
    reports,
    [],
    {
      ...report,
      ...fieldsToSave,
      documentNumber: number,
      materials,
      status,
      goodQuantity: raw.goodQuantity,
      wasteQuantity: raw.wasteQuantity,
    },
    [order.sheet],
    crypto.randomUUID(),
    new Date().toISOString(),
  );
  if (result.saved) {
    if (!previous)
      await consumeNumber(client, user, "production_reports", {
        reservationId: raw.reservationId,
        documentNo: number,
        date: day,
        documentId: result.saved.id,
      });
    await writeDocument(
      client,
      user,
      "report",
      result.saved.id,
      number,
      day,
      order.id,
      result.saved,
    );
  }
  return result;
}

export function readProduction(
  user: AuthenticatedFactoryUser,
  area: ProductionArea,
  connect?: () => Promise<PoolClient>,
) {
  if (area !== "bom" || !user.modules.includes(productionModules.order))
    requireFactoryModule(user, productionModules[area]);
  return withProduction(
    false,
    async (client) => {
      if (area === "bom") {
        const state = await productionBOM(client);
        if (!user.modules.includes(productionModules.bom)) {
          const formulas = state.formulas.filter(
            (row) => row.status === "ACTIVE",
          );
          return {
            state: {
              formulas,
              masters: state.masters.filter((row) =>
                formulas.some(
                  (formula) =>
                    formula.masterId === row.id ||
                    [...formula.ingredients, ...formula.packaging].some(
                      (item) => item.materialId === row.id,
                    ),
                ),
              ),
            },
            ingredientOptions: [] as StockIngredientOption[],
            masterOptions: [] as StockMasterOption[],
          };
        }
        const ingredientOptions = await loadStockIngredientOptions(client);
        const masterOptions = await loadStockMasterOptions(client);
        return { state, ingredientOptions, masterOptions };
      }
      const orders = await listDocuments<ProductionOrderV1>(client, "order");
      if (area === "report") {
        const lockedOrderIds = (
          await listDocuments<SavedReceipt>(client, "receipt")
        ).map((row) => row.orderId);
        return {
          documents: await listDocuments<ProductionReport>(client, "report"),
          sheets: orders.map((row) => row.sheet),
          lockedOrderIds,
        };
      }
      if (area === "receipt") {
        const orderOptions: OrderOption[] = orders.map(
          ({ id, documentNumber, location }) => ({
            id,
            documentNumber,
            location,
          }),
        );
        return {
          documents: await listDocuments<SavedReceipt>(client, "receipt"),
          orders: orderOptions,
        };
      }
      const produced = Object.fromEntries(
        (await listDocuments<ProductionReport>(client, "report"))
          .filter((row) => row.status === "RECORDED")
          .map((row) => [row.orderId, row.goodQuantity ?? 0]),
      );
      return { documents: orders, produced };
    },
    connect,
  );
}

export function saveProduction(
  user: AuthenticatedFactoryUser,
  area: ProductionArea,
  input: unknown,
  connect?: () => Promise<PoolClient>,
) {
  requireFactoryModule(user, productionModules[area]);
  const command = obj(input);
  if (
    area === "order" &&
    (command.action === "preview_doc_no" || command.action === "reserve_doc_no")
  ) {
    const date = str(command.date, 10);
    if (!validDay(date)) invalid("กรุณาระบุวันที่เอกสารให้ถูกต้อง");
    if (command.action === "preview_doc_no")
      return withProduction(
        false,
        async (client) => nextPrdCandidate(client, date),
        connect,
      );
    const expected = str(command.expectedDocNo, 32);
    if (!/^PRD-[0-9]{7,}$/.test(expected)) invalid("หมายเลข PRD ไม่ถูกต้อง");
    return withProduction(
      true,
      async (client) => reservePrdNumber(client, user, date, expected),
      connect,
    );
  }
  return withProduction(
    true,
    async (client) => {
      if (area === "bom") return updateBOM(client, user, command);
      if (area === "order" && command.action === "edit") {
        const previous = await manageableOrder(client, command);
        return createOrder(client, user, command.row, previous);
      }
      if (area === "order" && command.action === "delete")
        return deleteOrder(client, user, command);
      if (command.action !== "save") invalid();
      if (area === "order") return createOrder(client, user, command.row);
      if (area === "report") return updateReport(client, user, command.row);
      return createReceipt(client, user, command.row);
    },
    connect,
  );
}
