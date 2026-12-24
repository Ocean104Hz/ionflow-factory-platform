import "server-only";
import type { PoolClient } from "pg";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import { FactoryAuthError, requireFactoryModule, requireFactoryRole, type AuthenticatedFactoryUser } from "./auth/auth-service.ts";
import { loadMasters } from "./factory-masters.ts";
import { consumeNumber, DocumentNumberError, reserveNumberForPRCopy } from "./document-number/service.ts";
import { purchasingReservationDocumentId } from "../lib/document-number/contract.ts";
import { actionRules, copyPR, createPRRecord, deletePREvent, eventFor, newPR, savePRRecord, transitionPR, type PR, type PRAction, type PRCatalogItem, type PREvent } from "../features/purchase-requisitions/pr-domain.ts";
import { allowedActions, blankItem, blankPo, savePo, transitionPo, type PoAction, type PurchaseOrder } from "../features/purchase-orders/po-domain.ts";
import type { MasterRow, MasterSnapshot } from "../features/master-data/master-domain.ts";

type Kind = "pr" | "po";
type Stored = { id: string; kind: Kind; deleted: boolean; payload: PR | PurchaseOrder };
const prModule = "pr";
const poModule = "purchase_orders";
const admin = "factory_admin";

export class PurchasingError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

function invalid(message = "ข้อมูลเอกสารไม่ถูกต้อง"): never { throw new PurchasingError(400, message); }
function conflict(message: string): never { throw new PurchasingError(409, message); }

function record(value: unknown): Record<string, unknown> {
  if (value === null || typeof value !== "object" || Array.isArray(value)) invalid();
  return value as Record<string, unknown>;
}

function optionalId(value: unknown): string {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return "";
  const id = (value as Record<string, unknown>).id;
  return typeof id === "string" ? id : "";
}

function strings<T extends Record<string, string>>(template: T, input: Record<string, unknown>): T {
  return Object.fromEntries(Object.keys(template).map((key) => {
    const value = input[key];
    if (typeof value !== "string" || value.length > 2000) invalid();
    return [key, value];
  })) as T;
}

function text(value: unknown, max = 250): string {
  if (typeof value !== "string" || value.length > max) invalid();
  return value.trim();
}

function master(rows: MasterRow[], kind: MasterRow["kind"], value: string, key: "id" | "code" | "name" = "code") {
  const row = rows.find((item) => item.active && item.kind === kind && item[key] === value);
  if (!row) invalid("ไม่พบข้อมูลหลักที่เปิดใช้งาน กรุณาเลือกข้อมูลจากการตั้งค่า");
  return row;
}

function resolveUnit(rows: MasterRow[], rawUnit: string, unitRefId: string): MasterRow | null {
  if (!rawUnit) return null;
  const matchesValue = (item: MasterRow) =>
    item.name === rawUnit || item.code === rawUnit || item.aliases.includes(rawUnit);
  if (unitRefId) {
    const byId = rows.find((item) => item.active && item.kind === "units" && item.id === unitRefId);
    if (byId && matchesValue(byId)) return byId;
  }
  const byValue = rows.find((item) => item.active && item.kind === "units" && matchesValue(item));
  if (!byValue) invalid("ไม่พบหน่วยนับที่เปิดใช้งาน กรุณาเลือกข้อมูลจากการตั้งค่า");
  return byValue;
}

function ref(row: MasterRow, value: string): MasterSnapshot {
  return { id: row.id, kind: row.kind, code: row.code, name: row.name, value };
}

async function readPurchasingItemCatalog(client: PoolClient): Promise<PRCatalogItem[]> {
  const rawMaterialResult = await client.query<{
    code: string;
    name: string;
    category_code: string;
    category_name: string;
  }>(
    `SELECT code, name, category_code, category_name
     FROM foliar_fertilizer.m_stock_raw_material_codes
     WHERE is_active = true
     ORDER BY category_code, code`,
  );

  const productResult = await client.query<{
    id: string;
    code: string;
    name: string;
    item_group: string | null;
    unit: string | null;
    unit_ref_id: string | null;
  }>(
    `WITH latest_period AS (
       SELECT MAX(d.document_date) AS document_date
       FROM foliar_fertilizer.m_stock_documents d
       JOIN foliar_fertilizer.r_stock_document_lines l
         ON l.document_id = d.id
       JOIN foliar_fertilizer.m_stock_items i
         ON i.id = l.item_id
       WHERE d.document_type = 'SNAPSHOT'
         AND d.status = 'CONFIRMED'
         AND d.document_date IS NOT NULL
         AND i.item_type = 'FG'
         AND i.is_active = true
         AND l.owner_kind = 'COMPANY'
     )
     SELECT
       i.id::text AS id,
       btrim(i.item_code) AS code,
       btrim(i.name) AS name,
       NULLIF(btrim(COALESCE(i.item_group, '')), '') AS item_group,
       NULLIF(btrim(COALESCE(i.stock_unit, '')), '') AS unit,
       NULLIF(btrim(COALESCE(l.source_data->'unit_ref'->>'id', '')), '') AS unit_ref_id
     FROM latest_period p
     JOIN foliar_fertilizer.m_stock_documents d
       ON d.document_type = 'SNAPSHOT'
      AND d.status = 'CONFIRMED'
      AND d.document_date = p.document_date
     JOIN foliar_fertilizer.r_stock_document_lines l
       ON l.document_id = d.id
      AND l.owner_kind = 'COMPANY'
     JOIN foliar_fertilizer.m_stock_items i
       ON i.id = l.item_id
      AND i.item_type = 'FG'
      AND i.is_active = true
     WHERE NULLIF(btrim(COALESCE(i.item_code, '')), '') IS NOT NULL
       AND NULLIF(btrim(COALESCE(i.name, '')), '') IS NOT NULL
     ORDER BY btrim(i.item_code), i.id, l.id`,
  );

  const rawMaterials: PRCatalogItem[] = rawMaterialResult.rows
    .map((row) => ({
      code: row.code.trim(),
      name: row.name.trim(),
      categoryCode: row.category_code.trim(),
      categoryName: row.category_name.trim(),
    }))
    .filter((row) => row.code && row.name)
    .map((row) => ({
      id: `stock-rm:${row.code}`,
      source: "stock_raw_material_codes" as const,
      code: row.code,
      name: row.name,
      categoryOrGroup: `${row.categoryCode} - ${row.categoryName}`,
    }));

  const seenProducts = new Set<string>();
  const products: PRCatalogItem[] = [];
  for (const row of productResult.rows) {
    if (seenProducts.has(row.id)) continue;
    seenProducts.add(row.id);
    products.push({
      id: `stock-product:${row.id}`,
      source: "stock_products",
      code: row.code,
      name: row.name,
      categoryOrGroup: row.item_group ?? "ไม่ระบุหมวด",
      ...(row.unit ? { unit: row.unit } : {}),
      ...(row.unit_ref_id ? { unitRefId: row.unit_ref_id } : {}),
    });
  }

  return [...rawMaterials, ...products];
}

async function readRows(client: PoolClient): Promise<Stored[]> {
  return (await client.query("SELECT id, kind, deleted, payload FROM foliar_fertilizer.purchasing_documents ORDER BY document_no DESC")).rows as Stored[];
}

async function saveRow(client: PoolClient, kind: Kind, document: PR | PurchaseOrder, deleted = false) {
  const number = "number" in document ? document.number : document.po_no;
  await client.query(
    `INSERT INTO foliar_fertilizer.purchasing_documents (id, kind, document_no, payload, deleted)
     VALUES ($1,$2,$3,$4,$5)
     ON CONFLICT (id) DO UPDATE SET document_no=EXCLUDED.document_no, payload=EXCLUDED.payload, deleted=EXCLUDED.deleted
     WHERE purchasing_documents.kind=EXCLUDED.kind`,
    [document.id, kind, number, JSON.stringify(document), deleted],
  );
}

async function audit(client: PoolClient, user: AuthenticatedFactoryUser, documentId: string, module: string, number: string, event: { id?: string; action: string; note: string; changes: PREvent["changes"] }) {
  const id = event.id ?? crypto.randomUUID();
  await client.query(
    "INSERT INTO foliar_fertilizer.purchasing_history (id,document_id,actor_id,payload) VALUES ($1,$2,$3,$4)",
    [id, documentId, user.id, JSON.stringify({
      id, occurredAt: new Date().toISOString(), user: user.displayName, email: user.email, module, reference: number,
      action: event.action === "delete" ? "DELETE" : event.action === "create" ? "CREATE" : "UPDATE",
      summary: event.note || event.action, changes: event.changes, ipAddress: "—",
    })],
  );
}

function activePR(data: Stored[]) {
  return data.filter((row) => row.kind === "pr" && !row.deleted).map((row) => row.payload as PR);
}
function activePO(data: Stored[]) {
  return data.filter((row) => row.kind === "po" && !row.deleted).map((row) => row.payload as PurchaseOrder);
}

async function snapshot(client: PoolClient, user: AuthenticatedFactoryUser) {
  const data = await readRows(client);
  const prs = activePR(data);
  const allowPR = user.modules.includes(prModule);
  const allowPO = user.modules.includes(poModule);
  const catalog = allowPR || allowPO ? await readPurchasingItemCatalog(client) : [];
  const auditRows = user.modules.includes("audit_log")
    ? (await client.query("SELECT payload FROM foliar_fertilizer.purchasing_history ORDER BY occurred_at DESC LIMIT 500")).rows
    : [];
  return {
    prs: allowPR ? prs : [],
    pos: allowPO ? activePO(data) : [],
    references: allowPO ? prs.filter((pr) => ["approved", "partial_po_created", "fully_po_created"].includes(pr.status))
      .map(({ id, number, warehouseCode, neededDate, items, masterRefs }) => ({ id, number, warehouseCode, neededDate, items, masterRefs })) : [],
    catalog,
    audit: auditRows.map((row) => row.payload),
    canApprove: user.roles.includes(admin),
  };
}

export async function readApprovedReceivingPOs(user: AuthenticatedFactoryUser) {
  requireFactoryModule(user, "raw_material_receiving");
  const client = await getFactoryDatabasePool().connect();
  try {
    return activePO(await readRows(client)).filter(po => po.status === "approved").map(po => ({
      id: po.id, po_no: po.po_no, po_date: po.po_date,
      supplier_code_snapshot: po.supplier_code_snapshot, supplier_name_snapshot: po.supplier_name_snapshot,
      request_ref_no: po.request_ref_no, warehouse_code: po.warehouse_code, status: po.status,
      items: po.items.map(line => ({ id: line.id, material_code_snapshot: line.material_code_snapshot,
        material_name_snapshot: line.material_name_snapshot, ordered_qty: line.ordered_qty,
        unit: line.unit, unit_price: line.unit_price })),
    }));
  } finally { client.release(); }
}

export async function readPurchasing(user: AuthenticatedFactoryUser) {
  if (![prModule, poModule, "audit_log"].some((module) => user.modules.includes(module)))
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  const client = await getFactoryDatabasePool().connect();
  try { return await snapshot(client, user); } finally { client.release(); }
}

async function parsePR(
  input: unknown,
  rows: MasterRow[],
  catalog: PRCatalogItem[],
  user: AuthenticatedFactoryUser,
  client: PoolClient,
): Promise<PR> {
  const raw = record(input);
  const basic = strings({
    id: "", date: "", requester: "", department: "", warehouseCode: "", category: "",
    transactionType: "", referenceNo: "", priority: "", neededDate: "", purpose: "", remarks: "", approver: "",
  }, raw);
  const rawRefs = record(raw.masterRefs ?? {});
  const approverId = optionalId(rawRefs.approver);
  const masterRefs: NonNullable<PR["masterRefs"]> = {
    requester: { kind: "personnel", id: user.id, code: user.id, name: user.displayName, value: user.displayName },
  };
  let approver = "";
  if (approverId && /^[1-9]\d{0,17}$/.test(approverId)) {
    const response = await client.query(
      `SELECT u.display_name FROM foliar_fertilizer.app_users u
        JOIN foliar_fertilizer.app_user_roles ur ON ur.user_id=u.id
        JOIN foliar_fertilizer.app_roles r ON r.id=ur.role_id
        WHERE u.id=$1 AND u.is_active AND r.is_active AND r.code='factory_admin'`, [approverId]);
    if (!response.rowCount) invalid("กรุณาเลือกผู้อนุมัติที่เป็นแอดมินโรงงาน");
    approver = response.rows[0].display_name;
    masterRefs.approver = { kind: "personnel", id: approverId, code: approverId, name: approver, value: approver };
  }
  const warehouse = basic.warehouseCode ? master(rows, "warehouses", basic.warehouseCode) : undefined;
  if (warehouse) masterRefs.warehouse = ref(warehouse, warehouse.code);
  if (basic.department) master(rows, "departments", basic.department, "name");
  if (!Array.isArray(raw.items) || raw.items.length > 100) invalid();
  const items = raw.items.map((entry) => {
    const item = record(entry);
    const fields = strings({ id: "", code: "", supplierCode: "", specification: "", remarks: "", unit: "" }, item);
    const materialRefId = optionalId(rawRefs[`material:${fields.id}`]);
    const unitRefId = optionalId(rawRefs[`unit:${fields.id}`]);
    const catalogItem = fields.code
      ? (catalog.find((row) => row.id === materialRefId && row.code === fields.code) ??
         catalog.find((row) => row.code === fields.code) ??
         null)
      : null;
    const legacyMaterial = !catalogItem && fields.code
      ? (rows.find((row) => row.active && row.kind === "materials" && row.code === fields.code) ?? null)
      : null;
    if (fields.code && !catalogItem && !legacyMaterial) {
      invalid("ไม่พบสินค้าหรือวัตถุดิบที่เปิดใช้งาน กรุณาเลือกข้อมูลจากทะเบียนวัตถุดิบ RM หรือสต็อกสินค้า");
    }
    const unit = resolveUnit(rows, fields.unit.trim(), unitRefId);
    const supplier = fields.supplierCode ? master(rows, "suppliers", fields.supplierCode) : null;
    if (catalogItem) {
      masterRefs[`material:${fields.id}`] = {
        id: catalogItem.id,
        kind: "materials",
        code: catalogItem.code,
        name: catalogItem.name,
        value: catalogItem.code,
      };
    } else if (legacyMaterial) {
      masterRefs[`material:${fields.id}`] = ref(legacyMaterial, legacyMaterial.code);
    }
    if (unit) masterRefs[`unit:${fields.id}`] = ref(unit, unit.name);
    if (supplier) masterRefs[`supplier:${fields.id}`] = ref(supplier, supplier.code);
    if (typeof item.quantity !== "number" || !(item.price === null || typeof item.price === "number")) invalid();
    return {
      ...fields,
      name: catalogItem?.name ?? legacyMaterial?.name ?? "",
      unit: unit?.name ?? "",
      supplierName: supplier?.name ?? "",
      quantity: item.quantity,
      price: item.price,
      orderedQuantity: 0,
    };
  });
  return { ...newPR(), ...basic, requester: user.displayName, approver, warehouseName: warehouse?.name ?? "", items, masterRefs,
    revision: typeof raw.revision === "number" ? raw.revision : 0, transactionType: basic.transactionType as PR["transactionType"], priority: basic.priority as PR["priority"] };
}

function parsePO(
  input: unknown,
  rows: MasterRow[],
  catalog: PRCatalogItem[],
  prior: PurchaseOrder | undefined,
): PurchaseOrder {
  const raw = record(input);
  const fields = strings({ id: "", po_no: "", po_date: "", supplier_id: "", warehouse_code: "", currency_code: "", vat_type: "", payment_term: "",
    credit_days: "", expected_delivery_date: "", request_ref_id: "", remarks: "" }, raw);
  const supplier = master(rows, "suppliers", fields.supplier_id, "id");
  const warehouse = master(rows, "warehouses", fields.warehouse_code);
  if (!["NON_VAT", "VAT_EXCLUDED", "VAT_INCLUDED"].includes(fields.vat_type) || !/^[A-Z]{3}$/.test(fields.currency_code)) invalid();
  if (!Array.isArray(raw.items) || raw.items.length > 100) invalid();
  return {
    ...blankPo(), ...fields, vat_type: fields.vat_type as PurchaseOrder["vat_type"],
    supplier_code_snapshot: supplier.code, supplier_name_snapshot: supplier.name, warehouse_name: warehouse.name,
    items: raw.items.map((entry) => {
      const item = record(entry);
      const line = strings({
        id: "",
        raw_material_id: "",
        material_code_snapshot: "",
        ordered_qty: "",
        unit_price: "",
        discount_amount: "",
        tax_amount: "",
        specification: "",
        expected_delivery_date: "",
        remarks: "",
        unit: "",
      }, item);
      const code = line.material_code_snapshot.trim();
      const materialId = line.raw_material_id.trim();
      const catalogItem =
        (materialId
          ? catalog.find((row) => row.id === materialId && (!code || row.code === code))
          : undefined) ??
        (code ? catalog.find((row) => row.code === code) : undefined) ??
        null;
      const legacyMaterial = !catalogItem
        ? ((materialId
            ? rows.find((row) => row.active && row.kind === "materials" && row.id === materialId && (!code || row.code === code))
            : undefined) ??
          (code
            ? rows.find((row) => row.active && row.kind === "materials" && row.code === code)
            : undefined) ??
          null)
        : null;
      if (!catalogItem && !legacyMaterial) {
        invalid("ไม่พบสินค้าหรือวัตถุดิบที่เปิดใช้งาน กรุณาเลือกข้อมูลจากทะเบียนวัตถุดิบ RM หรือสต็อกสินค้า");
      }
      const unit = resolveUnit(rows, line.unit.trim(), "");
      if (!unit) invalid("กรุณาระบุหน่วยนับที่เปิดใช้งานจากการตั้งค่าระบบ");
      return {
        ...blankItem(line.id),
        ...line,
        raw_material_id: catalogItem?.id ?? legacyMaterial!.id,
        material_code_snapshot: catalogItem?.code ?? legacyMaterial!.code,
        material_name_snapshot: catalogItem?.name ?? legacyMaterial!.name,
        unit: unit.name,
        request_ref_item_id: text(item.request_ref_item_id ?? ""),
        received_qty: prior?.items.find((previous) => previous.id === line.id)?.received_qty ?? "0",
      };
    }),
  };
}

function allocations(pr: PR, documents: PurchaseOrder[]): PR {
  const linked = documents.filter((doc) => doc.request_ref_id === pr.id && doc.status !== "cancelled");
  const items = pr.items.map((item) => {
    let ordered = 0;
    for (const doc of linked) {
      for (const line of doc.items.filter((row) => row.request_ref_item_id === item.id)) {
        if (line.material_code_snapshot !== item.code || line.unit !== item.unit ||
            (item.supplierCode && doc.supplier_code_snapshot !== item.supplierCode)) invalid("สินค้า หน่วย หรือผู้ขายใน PO ไม่ตรงกับ PR");
        ordered += Math.round(Number(line.ordered_qty) * 10_000);
      }
    }
    if (ordered > Math.round(item.quantity * 10_000)) conflict("จำนวนใน PO เกินยอดคงเหลือของ PR");
    return { ...item, orderedQuantity: ordered / 10_000 };
  });
  const status = pr.status === "cancelled" || pr.status === "closed" ? pr.status
    : items.every((line) => line.orderedQuantity === line.quantity) ? "fully_po_created"
    : items.some((line) => line.orderedQuantity > 0) ? "partial_po_created" : "approved";
  return { ...pr, items, status, revision: pr.revision + 1, purchaseOrders: linked.map((doc) => ({
    id: doc.id, number: doc.po_no, at: doc.created_at, actor: doc.created_by ?? "—", lines: doc.items.map((line) => ({ itemId: line.request_ref_item_id!, quantity: Number(line.ordered_qty) })),
  })) };
}

export async function mutatePurchasing(user: AuthenticatedFactoryUser, raw: unknown, connect = () => getFactoryDatabasePool().connect()) {
  const command = record(raw);
  const kind = command.kind;
  if (kind !== "pr" && kind !== "po") invalid();
  requireFactoryModule(user, kind === "pr" ? prModule : poModule);
  const action = text(command.action);
  if (["approve", "reject", "return_draft"].includes(action)) requireFactoryRole(user, admin);
  const actor = user.displayName;
  const client = await connect();
  let broken = false;
  let createdId: string | undefined;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const data = await readRows(client);
    const prs = activePR(data);
    const pos = activePO(data);
    const now = new Date().toISOString();
    const ids = command.ids === undefined ? [] : Array.isArray(command.ids) && command.ids.length <= 100
      ? [...new Set(command.ids.map((id) => text(id)))] : invalid();
    if (kind === "pr") {
      const draftId = command.draft ? text(record(command.draft).id) : "";
      const old = prs.find((row) => row.id === draftId || row.id === ids[0]);
      if (["create", "save", "copy"].includes(action)) {
        if (action !== "create" && !old) invalid("ไม่พบใบขอซื้อ");
        const rows = (await loadMasters(client)).rows;
        const catalog = await readPurchasingItemCatalog(client);
        const draft = await parsePR(action === "copy" ? copyPR(old!) : command.draft, rows, catalog, user, client);
        if (action === "save" && old) {
          draft.requester = old.requester;
          if (old.masterRefs?.requester) draft.masterRefs!.requester = old.masterRefs.requester;
        }
        const all = data.filter((row) => row.kind === "pr").map((row) => row.payload as PR);
        const copiedReservation = action === "copy" ? await reserveNumberForPRCopy(client, user, draft.date, draft.warehouseCode) : null;
        const requestedNumber = action === "save" ? old!.number : copiedReservation?.documentNo ?? text(record(command.draft).number);
        const next = action === "save" ? savePRRecord(old!, draft, actor, command.submit === true)
          : createPRRecord(draft, all, actor, command.submit === true, false, requestedNumber);
        if (action !== "save") await consumeNumber(client, user, "pr", {
          reservationId: copiedReservation?.id ?? command.reservationId, documentNo: next.number,
          date: next.date, warehouseCode: next.warehouseCode,
          documentId: purchasingReservationDocumentId("pr", next.id),
        });
        await saveRow(client, kind, next);
        for (const event of next.history.slice(action === "save" ? old!.history.length : 0))
          await audit(client, user, next.id, "ใบขอซื้อ (PR)", next.number, event);
        createdId = next.id;
      } else {
        if (!ids.length || (action !== "delete" && !Object.hasOwn(actionRules, action))) invalid();
        for (const id of ids) {
          const pr = prs.find((row) => row.id === id);
          if (!pr) invalid("ไม่พบใบขอซื้อ");
          if (action === "delete") {
            const event = deletePREvent(pr, actor);
            await saveRow(client, kind, pr, true);
            await audit(client, user, id, "ใบขอซื้อ (PR)", pr.number, event);
          } else {
            const next = transitionPR(pr, action as PRAction, actor, text(command.note ?? "", 1000), user.roles.includes(admin));
            await saveRow(client, kind, next);
            await audit(client, user, id, "ใบขอซื้อ (PR)", pr.number, next.history.at(-1)!);
          }
        }
      }
    } else {
      let updates: PurchaseOrder[];
      if (action === "save") {
        const rawDraft = record(command.draft);
        const old = pos.find((row) => row.id === rawDraft.id);
        if (old && old.updated_at !== rawDraft.updated_at) conflict("ใบสั่งซื้อถูกแก้ไขแล้ว กรุณาเปิดใหม่");
        const rows = (await loadMasters(client)).rows;
        const catalog = await readPurchasingItemCatalog(client);
        const draft = parsePO(rawDraft, rows, catalog, old);
        if (old && old.po_no !== draft.po_no) conflict("ไม่สามารถเปลี่ยนเลขที่ PO ที่บันทึกแล้วได้");
        draft.created_by = old?.created_by ?? actor;
        if (old && old.request_ref_id !== draft.request_ref_id) invalid("เปลี่ยน PR ของใบสั่งซื้อที่บันทึกแล้วไม่ได้");
        if (draft.request_ref_id) {
          const pr = prs.find((row) => row.id === draft.request_ref_id);
          if (!pr || !["approved", "partial_po_created", "fully_po_created"].includes(pr.status)) invalid("PR ยังไม่พร้อมสร้างใบสั่งซื้อ");
          if (draft.warehouse_code !== pr.warehouseCode || draft.items.some((line) => !pr.items.some((item) => item.id === line.request_ref_item_id))) invalid("คลังหรือรายการ PO ไม่ตรงกับใบขอซื้อ");
          draft.request_ref_no = pr.number;
        } else if (draft.items.some((line) => line.request_ref_item_id)) invalid("รายการ PO ต้องอ้างอิง PR ที่เลือก");
        const result = savePo(pos, draft, crypto.randomUUID(), now, command.submit === true);
        if (!result.saved) invalid(Object.values(result.errors)[0]);
        if (!old) await consumeNumber(client, user, "purchase_orders", {
          reservationId: command.reservationId, documentNo: result.saved.po_no,
          date: result.saved.po_date, warehouseCode: result.saved.warehouse_code,
          documentId: purchasingReservationDocumentId("purchase_orders", result.saved.id),
        });
        updates = [result.saved];
      } else {
        const selected = pos.filter((row) => ids.includes(row.id));
        if (!ids.length || selected.length !== ids.length || selected.some((row) => !allowedActions(row.status).includes(action as PoAction))) invalid("สถานะใบสั่งซื้อไม่รองรับคำสั่งนี้");
        updates = action === "delete" ? selected : transitionPo(pos, ids, action as PoAction, now).filter((row) => ids.includes(row.id));
      }
      const nextPOs = [...pos.filter((row) => !updates.some((next) => next.id === row.id)), ...(action === "delete" ? [] : updates)];
      for (const next of updates) {
        await saveRow(client, kind, next, action === "delete");
        await audit(client, user, next.id, "ใบสั่งซื้อ (PO)", next.po_no, {
          action: pos.some((row) => row.id === next.id) ? action : "create",
          note: next.status === "pending_approval" ? "ส่งอนุมัติใบสั่งซื้อ" : "",
          changes: [{ field: "สถานะ", before: pos.find((row) => row.id === next.id)?.status ?? "—", after: next.status }],
        });
      }
      for (const prId of new Set(updates.map((row) => row.request_ref_id).filter(Boolean))) {
        const old = prs.find((row) => row.id === prId)!;
        const updated = allocations(old, nextPOs);
        if (updated.status === old.status && JSON.stringify(updated.purchaseOrders) === JSON.stringify(old.purchaseOrders)) continue;
        const event = eventFor(updated, "purchase_order", actor, "ปรับยอดสั่งซื้อจากใบ PO");
        await saveRow(client, "pr", { ...updated, history: [...old.history, event] });
        await audit(client, user, updated.id, "ใบขอซื้อ (PR)", updated.number, event);
      }
    }
    const result = await snapshot(client, user);
    await client.query("COMMIT");
    return { ...result, createdId };
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { broken = true; }
    if (error instanceof DocumentNumberError) throw new PurchasingError(error.status, error.message);
    if (error instanceof FactoryAuthError || error instanceof PurchasingError) throw error;
    if (typeof error === "object" && error && "code" in error) {
      if (error.code === "23505") conflict("เลขเอกสารซ้ำ กรุณาใช้เลขใหม่");
      throw new PurchasingError(503, "บันทึกข้อมูลจัดซื้อไม่สำเร็จ กรุณาตรวจการเชื่อมต่อฐานข้อมูล");
    }
    invalid(error instanceof Error ? error.message : "บันทึกเอกสารไม่สำเร็จ");
  } finally { client.release(broken); }
}