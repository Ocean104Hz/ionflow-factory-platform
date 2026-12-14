import "server-only";
import { createHash } from "node:crypto";
import type { Client } from "pg";
import { FactoryAuthError } from "../auth/auth-service.ts";
import { createMembershipGuards } from "./membership.ts";
import { dependencyWarning } from "./management-types.ts";
import { requireFactoryActivation, type Readiness } from "./activation.ts";

// Only reviewed business keys may be configured. Names, groups and flags come from app_modules.
const descriptions: Record<string, string> = {
  dashboard: "ภาพรวมคำสั่งผลิตและการจัดส่งจากข้อมูลสาธิต",
  pr: "บันทึกและติดตามใบขอซื้อ",
  purchase_orders: "บันทึกรายการสั่งซื้อและอ้างอิงใบขอซื้อ",
  production_orders: "ติดตามคำสั่งผลิตจาก Sales Hub",
  qc_raw_material: "บันทึกการตรวจวัตถุดิบ",
  fertilizer_powder_mixing: "บันทึกการผสมปุ๋ยผง",
  production_quality: "บันทึกการตรวจคุณภาพระหว่างผลิต",
  packaging_report: "บันทึกรายงานการบรรจุ",
  qc_organic_fertilizer: "บันทึกผลตรวจปุ๋ยอินทรีย์",
  nc_reports: "บันทึกรายการไม่เป็นไปตามข้อกำหนด",
  sample_submissions: "จัดทำใบส่งตัวอย่าง",
  sample_submission_log: "ติดตามตัวอย่างและเอกสารแนบ",
  lab_sample_receiving: "บันทึกการรับตัวอย่างเข้าห้องปฏิบัติการ",
  qc_product_weight_check: "ตรวจน้ำหนักผลิตภัณฑ์",
  raw_material_receiving: "บันทึกใบรับวัตถุดิบและวัสดุ",
  material_receiving_inspection: "ตรวจรับวัสดุและอ้างอิงเอกสารจัดซื้อ",
  material_requisitions: "จัดทำใบเบิกวัสดุ",
  material_issues: "บันทึกรายการเบิกจ่ายวัสดุ",
  inventory: "ดูความเคลื่อนไหวจากข้อมูลสาธิต",
  stock_customer_materials: "ติดตามวัสดุของลูกค้า",
  stock_products: "ตรวจยอดสินค้า",
  stock_remaining_materials_ff: "ตรวจยอดวัสดุคงเหลือ",
  stock_wip_ff: "ตรวจยอดงานระหว่างผลิต",
  stock_rm_ff: "ติดตามยอดวัตถุดิบรายเดือน",
  stock_raw_material_codes: "จัดการรหัสและชื่อวัตถุดิบ",
  product_production_orders_v1: "จัดทำใบสั่งผลิตจากสูตรที่เปิดใช้งาน",
  finished_goods_orders: "จัดทำใบสั่งผลิตสินค้าสำเร็จรูป",
  bom: "จัดการสูตรและรายการวัตถุดิบ",
  production_reports: "บันทึกผลผลิตตามใบสั่งผลิต",
  production_receipts_v1: "บันทึกยอดรับตามใบสั่งผลิต",
  wip_receiving_issuing: "บันทึกรับจ่ายงานระหว่างผลิต",
  organic_raw_material_receiving: "ตรวจรับวัตถุดิบชุดอินทรีย์",
  organic_extraction_temperature: "บันทึกอุณหภูมิระหว่างการผลิต",
  organic_extraction_material_ledger: "รับจ่ายวัตถุดิบต้มสกัดและปรับยอด RM",
  effervescent_material_ledger: "รับจ่ายวัตถุดิบเม็ดฟู่และปรับยอด RM",
  packing_summary: "จัดทำใบแจ้งสั่งแพ็ค",
  delivery_orders: "จัดทำใบส่งสินค้าจากคำสั่งผลิตของ Sales Hub",
  invoices: "ออกใบแจ้งหนี้หลังจัดทำใบส่งสินค้า",
  repair_requests: "รับแจ้งซ่อมในระบบสาธิต",
  maintenance_work: "ติดตามงานช่างในระบบสาธิต",
  equipment: "ดูอุปกรณ์ในระบบสาธิต",
  maintenance_reports: "ดูรายงานซ่อมในระบบสาธิต",
  products: "ทะเบียนสินค้าและราคากลาง",
};
const dependencies: Record<string, string[]> = {
  product_production_orders_v1: ["bom"],
  production_reports: ["product_production_orders_v1"],
  production_receipts_v1: ["product_production_orders_v1"],
  delivery_orders: ["production_orders"],
  invoices: ["delivery_orders"],
  organic_extraction_material_ledger: [
    "stock_rm_ff",
    "stock_raw_material_codes",
  ],
  effervescent_material_ledger: ["stock_rm_ff"],
};
function validateGraph(key: string, path: string[]) {
  if (path.includes(key) || !Object.hasOwn(descriptions, key))
    throw Error("Invalid module dependency");
  for (const parent of dependencies[key] ?? [])
    validateGraph(parent, [...path, key]);
}
for (const key of Object.keys(dependencies)) validateGraph(key, []);

type Stage = "UNAVAILABLE" | "PENDING_ISOLATION" | "READY";
function readiness(eligible: boolean): Stage {
  return eligible ? "PENDING_ISOLATION" : "UNAVAILABLE";
}
type Row = {
  key: string;
  name: string;
  group: string;
  active: boolean;
  enabled: boolean;
  stamp: string | null;
};
type Source = Pick<Client, "query">;
export async function configuration(db: Source, id: string) {
  const { rows } = await db.query<Row>(
    `SELECT m.module_key AS key,m.title AS name,m.group_key AS "group",m.is_active AS active,
 coalesce(f.is_enabled,false) AS enabled,f.updated_at::text AS stamp
 FROM foliar_fertilizer.app_modules m LEFT JOIN foliar_fertilizer.factory_modules f
 ON f.module_key=m.module_key AND f.factory_id=$1::uuid
 ORDER BY m.sort_order,m.module_key`,
    [id],
  );
  const version = createHash("sha256")
    .update(JSON.stringify([id, rows]))
    .digest("hex");
  const modules = rows.map(({ key, name, group, active, enabled }) => {
    const eligible = Object.hasOwn(descriptions, key);
    return {
      key,
      name,
      group,
      active,
      enabled,
      eligible,
      description: eligible
        ? descriptions[key]
        : "อยู่นอกขอบเขตการตั้งค่ารายโรงงาน",
      dependencies: eligible ? (dependencies[key] ?? []) : [],
      readiness: readiness(eligible),
    };
  });
  return { version, modules };
}
export type Configuration = Awaited<ReturnType<typeof configuration>>;

export async function updateModules(
  db: Client,
  id: string,
  version: unknown,
  keys: unknown,
) {
  const current = await configuration(db, id);
  if (
    typeof version !== "string" ||
    !/^[0-9a-f]{64}$/.test(version) ||
    !Array.isArray(keys) ||
    keys.some((k) => typeof k !== "string") ||
    new Set(keys).size !== keys.length
  )
    return { status: 400, message: "ข้อมูลการตั้งค่าไม่ถูกต้อง" } as const;
  if (current.version !== version)
    return {
      status: 409,
      message: "การตั้งค่าเปลี่ยนแล้ว กรุณาโหลดใหม่",
    } as const;
  const selected = new Set<string>(keys);
  if (
    keys.some(
      (k) =>
        !current.modules.some(
          (m) => m.key === k && (m.active || m.enabled) && m.eligible,
        ),
    )
  )
    return {
      status: 400,
      message: "โมดูลไม่ถูกต้องหรือถูกปิดจากส่วนกลาง",
    } as const;
  const warning = dependencyWarning(current.modules, selected);
  if (warning) return { status: 400, message: warning } as const;
  const changes = current.modules.filter(
    (m) => m.enabled !== selected.has(m.key),
  );
  if (!changes.length) return { status: 200, data: current } as const;
  for (const m of changes)
    await db.query(
      `INSERT INTO foliar_fertilizer.factory_modules(factory_id,module_key,is_enabled)
 VALUES ($1,$2,$3) ON CONFLICT(factory_id,module_key) DO UPDATE SET is_enabled=excluded.is_enabled,
 updated_at=greatest(clock_timestamp(),factory_modules.updated_at+interval '1 microsecond')`,
      [id, m.key, selected.has(m.key)],
    );
  return {
    status: 200,
    data: await configuration(db, id),
    before: {
      modules: current.modules.filter((m) => m.enabled).map((m) => m.key),
    },
    after: { modules: [...selected].sort() },
  } as const;
}

// Only display candidates are returned. The registry never supplies a readiness or operation grant.
export async function workspaceModules(
  db: Source,
  session: Parameters<typeof createMembershipGuards>[0],
  factoryId: string,
) {
  const membership = await createMembershipGuards(
    session,
    db,
  ).requireFactoryAccess(factoryId);
  const { modules } = await configuration(db, membership.factoryId);
  const allowed = new Set(
    modules
      .filter((m) => m.active && m.eligible && m.enabled)
      .map((m) => m.key),
  );
  function configured(key: string): boolean {
    return allowed.has(key) && (dependencies[key] ?? []).every(configured);
  }
  return modules
    .filter((m) => configured(m.key) && membership.modules.includes(m.key))
    .map(({ key, name, group, readiness }) => ({
      key,
      name,
      group,
      readiness,
    }));
}

// There are no reviewed business operations in Phase 5. No caller-supplied readiness.
type Approval = {
  key: string;
  action: string;
  role: string;
  evidence: Readiness;
};
const reviewedOperations: readonly Approval[] = [];
export async function requireModuleOperation(
  db: Source,
  session: Parameters<typeof createMembershipGuards>[0],
  factoryId: string,
  key: string,
  action: string,
) {
  const user = await session();
  if (!user) throw new FactoryAuthError("INVALID_CREDENTIALS", 401);
  const visible = await workspaceModules(db, async () => user, factoryId);
  const approval = reviewedOperations.find(
    (a) => a.key === key && a.action === action,
  );
  if (
    !visible.some((m) => m.key === key && m.readiness === "READY") ||
    !approval
  )
    throw new FactoryAuthError("ACCESS_DENIED", 403);
  const grant = await db.query(
    `SELECT 1 FROM foliar_fertilizer.user_factory_roles fr
 JOIN foliar_fertilizer.app_roles r ON r.id=fr.role_id AND r.is_active
 JOIN foliar_fertilizer.app_role_modules rm ON rm.role_id=fr.role_id
 WHERE fr.factory_id=$1 AND fr.user_id=$2 AND r.code=$3 AND rm.module_key=$4`,
    [factoryId, user.id, approval.role, key],
  );
  if (grant.rowCount !== 1) throw new FactoryAuthError("ACCESS_DENIED", 403);
  requireFactoryActivation(approval.evidence);
}
