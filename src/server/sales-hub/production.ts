import "server-only";
import { randomUUID } from "node:crypto";
import { withFactorySession } from "../factory-runtime/routing.ts";
import {
  platformOrigins,
  serviceEmail,
} from "../factory-runtime/service-identity.ts";
import { hubHash } from "./contract.ts";
import type { PoolClient } from "pg";
import type { ReadSource } from "../factory-runtime/read.ts";
import type { ProductionOrder } from "../../lib/mock-data/index.ts";
import type { ProductionSnapshot } from "../production-orders-postgres.ts";
import {
  appendOrderEvent,
  hubTransaction,
  type HubOrderRow,
} from "./repository.ts";
import { HubIntegrationError } from "./errors.ts";

const material = {
  รอตรวจสอบวัตถุดิบ: "PENDING",
  วัตถุดิบพร้อม: "READY",
  วัตถุดิบไม่พร้อม: "NOT_READY",
} as const;
const titles: Record<string, string> = {
  FACTORY_ORDER_RECEIVED: "รับคำสั่งจาก Sales Hub",
  MATERIAL_READY: "วัตถุดิบพร้อม",
  MATERIAL_NOT_READY: "วัตถุดิบไม่พร้อม",
  FACTORY_ORDER_APPROVED: "โรงงานอนุมัติ",
  FACTORY_ORDER_REJECTED: "โรงงานปฏิเสธ",
  PRODUCTION_STARTED: "เริ่มผลิต",
  DRIVER_INFORMATION_UPDATED: "อัปเดตข้อมูลคนขับจาก Sales Hub",
};

function maskNationalId(value: string | null | undefined): string {
  if (!value) return "ปกปิดข้อมูล";
  const digits = value.replace(/\D/g, "");
  if (digits.length === 13) {
    return `x-xxxx-xxxx${digits[9]}-${digits.slice(10, 12)}-${digits[12]}`;
  }
  if (digits.length >= 4) return `••••${digits.slice(-4)}`;
  return "ปกปิดข้อมูล";
}

function enrichHubOrder(
  row: Pick<HubOrderRow, "document" | "command">,
): ProductionOrder {
  const payload = row.command?.payload;
  const commandItems = Array.isArray(payload?.items) ? payload.items : [];
  const docItems = Array.isArray(row.document.items) ? row.document.items : [];
  return {
    ...row.document,
    companyCode: row.command?.sourceCompany?.code ?? null,
    customerPhone: payload?.customer?.phone ?? null,
    recipient: payload?.recipient
      ? {
          name: payload.recipient.name ?? null,
          phone: payload.recipient.phone ?? null,
          address: payload.recipient.address ?? null,
        }
      : null,
    driver: payload?.driver
      ? {
          name: payload.driver.name ?? null,
          phone: payload.driver.phone ?? null,
          nationalIdMasked: maskNationalId(payload.driver.nationalId),
          licensePlate: payload.driver.licensePlate ?? null,
        }
      : null,
    items: docItems.map((item, index) => {
      const cmdItem = commandItems[index];
      const matches =
        cmdItem &&
        cmdItem.productName === item.name &&
        (cmdItem.sku ?? "") === item.sku;
      return {
        ...item,
        hubProductId: matches ? (cmdItem.hubProductId ?? null) : null,
        productionDepartment: matches
          ? (cmdItem.productionDepartment ?? null)
          : null,
        lotNo: matches ? (cmdItem.lotNo ?? null) : null,
      };
    }),
  };
}


export type HubSnapshot = ProductionSnapshot & {
  delivery?: Record<string, "FAILED" | "PENDING" | "DELIVERED">;
};

export async function readHubOrders(db: ReadSource): Promise<HubSnapshot> {
  if (db.transactional && !db.factoryCode)
    throw new Error("MISSING_FACTORY_SCOPE");

  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(db.schema))
    throw new Error("INVALID_HUB_SCHEMA");

  const { rows } = await db.client.query<
    Pick<HubOrderRow, "id" | "document" | "command"> & {
      delivery: NonNullable<HubSnapshot["delivery"]>[string];
      events: ProductionSnapshot["history"][string];
    }
  >(
    `SELECT o.id, o.document, o.command,
      (SELECT CASE WHEN bool_or(e.state='FAILED') THEN 'FAILED'
                   WHEN bool_and(e.state='DELIVERED') THEN 'DELIVERED' ELSE 'PENDING' END
       FROM "${db.schema}".hub_events e WHERE e.order_id=o.id) AS delivery,
      (SELECT jsonb_agg(jsonb_build_object('title',e.envelope->>'event_type','at',e.envelope->>'occurred_at','description',coalesce(e.envelope#>>'{payload,reason}','')) ORDER BY e.sequence DESC) FROM "${db.schema}".hub_events e WHERE e.order_id=o.id) AS events FROM "${db.schema}".hub_orders o
      WHERE $1::text IS NULL OR (o.command#>>'{factory,code}'=$1 AND o.document->>'id'=o.id::text)
      ORDER BY o.updated_at DESC, o.id`,
    [db.transactional ? db.factoryCode : null],
  );

  return {
    ...(db.transactional
      ? {
          delivery: Object.fromEntries(
            rows.map((row) => [row.id, row.delivery]),
          ),
        }
      : {}),
    orders: rows.map(enrichHubOrder),
    versions: Object.fromEntries(
      rows.map((row) => [row.id, `hub:${row.document.updated}`]),
    ),
    history: Object.fromEntries(
      rows.map((row) => [
        row.id,
        (row.events ?? []).map((event) => ({
          ...event,
          title: titles[event.title] ?? event.title,
        })),
      ]),
    ),
  };
}


export async function changeHubProduction(
  input: unknown,
  actor: string,
  connect?: () => Promise<PoolClient>,
) {
  const invalid = (message: string): never => {
    throw new HubIntegrationError("INVALID_TRANSITION", message, 422);
  };
  if (!input || typeof input !== "object")
    return invalid("ข้อมูลการเปลี่ยนสถานะไม่ถูกต้อง");
  const {
    id,
    expectedVersion,
    status,
    reason: rawReason,
  } = input as Record<string, unknown>;
  if (
    typeof id !== "string" ||
    !/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(id)
  )
    return invalid("รหัสคำสั่งผลิตไม่ถูกต้อง");
  const reason =
    typeof rawReason === "string" ? rawReason.trim() || null : null;
  if (reason && reason.length > 1000)
    return invalid("เหตุผลต้องไม่เกิน 1,000 ตัวอักษร");
  return hubTransaction(async (client) => {
    const {
      rows: [row],
    } = await client.query<HubOrderRow>(
      "SELECT * FROM foliar_fertilizer.hub_orders WHERE id=$1 FOR UPDATE",
      [id],
    );
    if (!row)
      throw new HubIntegrationError("NOT_FOUND", "ไม่พบคำสั่งผลิต", 404);
    const { document, at, type, payload } = transition(
      row,
      expectedVersion,
      status,
      reason,
    );
    await client.query(
      "UPDATE foliar_fertilizer.hub_orders SET document=$2,updated_at=$3 WHERE id=$1",
      [id, JSON.stringify(document), at],
    );
    await appendOrderEvent(
      client,
      row.command,
      id,
      type,
      at,
      actor,
      "USER",
      payload,
    );
    return document;
  }, connect);
}

function transition(
  row: HubOrderRow,
  expectedVersion: unknown,
  status: unknown,
  reason: string | null,
) {
  const invalid = (message: string): never => {
    throw new HubIntegrationError("INVALID_TRANSITION", message, 422);
  };
  const document = row.document;
  if (expectedVersion !== `hub:${document.updated}`)
    throw new HubIntegrationError(
      "CONFLICT",
      "เอกสารเปลี่ยนแล้ว กรุณารีเฟรชก่อนบันทึก",
      409,
    );
  if (
    document.production !== "ยังไม่เริ่มผลิต" ||
    document.approval === "โรงงานปฏิเสธ"
  )
    return invalid("สถานะคำสั่งผลิตไม่อนุญาตให้ดำเนินการ");
  const at = new Date(
    Math.max(Date.now(), Date.parse(document.updated) + 1),
  ).toISOString();
  let type: string;
  let payload: object;
  if (status === "วัตถุดิบพร้อม" || status === "วัตถุดิบไม่พร้อม") {
    if (
      document.approval !== "รอการอนุมัติจากโรงงาน" ||
      document.material === status ||
      (status === "วัตถุดิบไม่พร้อม" && !reason)
    )
      return invalid("ตรวจสถานะวัตถุดิบและระบุเหตุผลเมื่อวัตถุดิบไม่พร้อม");
    type = status === "วัตถุดิบพร้อม" ? "MATERIAL_READY" : "MATERIAL_NOT_READY";
    payload = {
      previousMaterialStatus: material[document.material],
      materialStatus: material[status],
      reason,
      changedAt: at,
    };
    document.material = status;
  } else if (status === "โรงงานอนุมัติ" || status === "โรงงานปฏิเสธ") {
    if (
      document.approval !== "รอการอนุมัติจากโรงงาน" ||
      (status === "โรงงานอนุมัติ" && document.material !== "วัตถุดิบพร้อม") ||
      (status === "โรงงานปฏิเสธ" && !reason)
    )
      return invalid("ตรวจความพร้อมของวัตถุดิบหรือระบุเหตุผลการปฏิเสธ");
    type =
      status === "โรงงานอนุมัติ"
        ? "FACTORY_ORDER_APPROVED"
        : "FACTORY_ORDER_REJECTED";
    payload = {
      previousFactoryDecisionStatus: "PENDING_APPROVAL",
      factoryDecisionStatus:
        status === "โรงงานอนุมัติ" ? "APPROVED" : "REJECTED",
      reason,
      decidedAt: at,
    };
    document.approval = status;
  } else if (status === "กำลังผลิต") {
    if (
      document.approval !== "โรงงานอนุมัติ" ||
      document.material !== "วัตถุดิบพร้อม"
    )
      return invalid("ต้องอนุมัติและยืนยันวัตถุดิบพร้อมก่อนเริ่มผลิต");
    type = "PRODUCTION_STARTED";
    payload = {
      previousProductionStatus: "NOT_STARTED",
      productionStatus: "IN_PRODUCTION",
      decidedAt: at,
    };
    document.production = status;
  } else return invalid("เลือกสถานะการผลิตที่รองรับ");
  document.updated = at;
  return { document, at, type, payload };
}

const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/;

export async function changeFactoryOrder(
  session: string,
  factoryId: string,
  key: string | null,
  input: unknown,
) {
  return withFactorySession(
    session,
    factoryId,
    async ({ factory, user, client, schema }) => {
      platformOrigins();
      serviceEmail(factory.id, "fh");
      if (
        !key ||
        !uuid.test(key) ||
        !input ||
        typeof input !== "object" ||
        Array.isArray(input) ||
        Object.keys(input).some(
          (k) => !["id", "expectedVersion", "status", "reason"].includes(k),
        )
      ) {
        throw new HubIntegrationError(
          "INVALID_REQUEST",
          "ข้อมูลคำสั่งหรือรหัสคำขอไม่ถูกต้อง",
          400,
        );
      }
      const { id, expectedVersion, status, reason } = input as Record<
        string,
        unknown
      >;
      if (
        typeof id !== "string" ||
        !uuid.test(id) ||
        typeof expectedVersion !== "string" ||
        typeof status !== "string" ||
        (reason != null && (typeof reason !== "string" || reason.length > 500))
      ) {
        throw new HubIntegrationError(
          "INVALID_REQUEST",
          "ตรวจข้อมูลคำสั่งและเหตุผลไม่เกิน 500 ตัวอักษร",
          400,
        );
      }
      // Keep these receipts in a distinct hash namespace from dispatch commands.
      const keyHash = hubHash(["order-status", factory.id, key]);
      const requestHash = hubHash([user.firebaseUid, input]);
      const {
        rows: [prior],
      } = await client.query(
        `SELECT request_hash, acknowledgement FROM "${schema}".hub_commands WHERE key_hash=$1`,
        [keyHash],
      );
      if (prior) {
        if (
          prior.request_hash !== requestHash ||
          prior.acknowledgement.kind !== "order-status" ||
          prior.acknowledgement.id !== id
        )
          throw new HubIntegrationError(
            "CONFLICT",
            "รหัสคำขอนี้ใช้กับข้อมูลอื่นแล้ว",
            409,
          );
        return {
          id,
          eventId: prior.acknowledgement.eventId as string,
          replay: true,
        };
      }
      const {
        rows: [row],
      } = await client.query<HubOrderRow>(
        `SELECT * FROM "${schema}".hub_orders WHERE id=$1 AND command#>>'{factory,code}'=$2 FOR UPDATE`,
        [id, factory.code],
      );
      if (
        !row ||
        row.document.id !== id ||
        row.command.order.hubOrderId !== row.hub_order_id ||
        row.command.routeId !== row.route_id ||
        row.command.sourceCompany.id !== row.company_id
      )
        throw new HubIntegrationError("NOT_FOUND", "ไม่พบคำสั่งผลิต", 404);
      if (row.document.document === "ยกเลิกแล้ว" || row.document.cancellation)
        throw new HubIntegrationError(
          "INVALID_TRANSITION",
          "คำสั่งผลิตอยู่ระหว่างยกเลิกหรือถูกยกเลิกแล้ว",
          422,
        );
      const { document, at, type, payload } = transition(
        row,
        expectedVersion,
        status,
        typeof reason === "string" ? reason.trim() || null : null,
      );
      await client.query(
        `UPDATE "${schema}".hub_orders SET document=$2,updated_at=$3 WHERE id=$1`,
        [id, JSON.stringify(document), at],
      );
      const eventId = await appendOrderEvent(
        client,
        row.command,
        id,
        type,
        at,
        user.email,
        "USER",
        payload,
        key,
        factory.id,
      );
      await client.query(
        `INSERT INTO "${schema}".hub_commands(id,key_hash,request_hash,acknowledgement) VALUES ($1,$2,$3,$4)`,
        [
          randomUUID(),
          keyHash,
          requestHash,
          { kind: "order-status", id, eventId },
        ],
      );
      return { id, eventId, replay: false };
    },
    "order-write",
  );
}
