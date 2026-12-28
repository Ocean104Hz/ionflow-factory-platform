import "server-only";
import type { PoolClient } from "pg";
import {
  deleteMaster,
  masterKinds,
  saveMaster,
  type MasterRow,
} from "../features/master-data/master-domain.ts";
import type {
  FactoryMasterReferenceGroup,
} from "./factory-master-references.ts";
import { getFactoryDatabasePool } from "./auth/access-repository.ts";
import {
  parseSettingsMaster,
  SettingsError,
  type SettingsSnapshot,
} from "./settings-postgres.ts";

export async function loadMasters(client: PoolClient): Promise<SettingsSnapshot> {
  const result = await client.query(
    "SELECT payload, version::text AS version FROM foliar_fertilizer.settings_masters ORDER BY kind, code",
  );
  return {
    rows: result.rows.map((row) => parseSettingsMaster(row.payload)),
    versions: Object.fromEntries(result.rows.map((row) => [row.payload.id, row.version])),
  };
}

export async function readFactoryMasters() {
  const client = await getFactoryDatabasePool().connect();
  try {
    return await loadMasters(client);
  } finally {
    client.release();
  }
}

export async function readFactoryPersonnel() {
  const result = await getFactoryDatabasePool().query(
    `SELECT u.id::text, u.display_name AS "displayName",
            EXISTS (SELECT 1 FROM foliar_fertilizer.app_user_roles ur
              JOIN foliar_fertilizer.app_roles r ON r.id=ur.role_id
              WHERE ur.user_id=u.id AND r.code='factory_admin' AND r.is_active) AS admin
       FROM foliar_fertilizer.app_users u WHERE u.is_active ORDER BY u.display_name, u.id`,
  );
  return result.rows.map((row) => ({
    id: String(row.id), displayName: String(row.displayName), email: "", department: "",
    role: row.admin ? "ผู้ดูแลโรงงาน" : "พนักงาน", active: true, modules: [],
  }));
}

export async function saveFactoryMaster(input: unknown, version: unknown, connect = () => getFactoryDatabasePool().connect()) {
  const row = parseSettingsMaster(input);
  if (version !== null && (typeof version !== "string" || !/^[1-9]\d*$/.test(version))) {
    throw new SettingsError(400, "เวอร์ชันข้อมูลไม่ถูกต้อง");
  }
  const client = await connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)");
    const current = await loadMasters(client);
    if ((current.versions[row.id] ?? null) !== version) {
      throw new SettingsError(409, "ข้อมูลถูกแก้ไขแล้ว กรุณาโหลดใหม่ก่อนบันทึก");
    }
    const existing = current.rows.find((item) => item.id === row.id);
    if (existing && existing.kind !== row.kind) throw new SettingsError(400, "เปลี่ยนหมวดของข้อมูลเดิมไม่ได้");
    let saved;
    try {
      const state = saveMaster({ rows: current.rows, personnel: [], used: [] }, row);
      saved = state.rows.find((item) => item.id === row.id)!;
    } catch (error) {
      throw new SettingsError(400, error instanceof Error ? error.message : "ข้อมูลหลักไม่ถูกต้อง");
    }
    await client.query(
      `INSERT INTO foliar_fertilizer.settings_masters (id, kind, code, payload)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (id) DO UPDATE SET code = EXCLUDED.code, payload = EXCLUDED.payload,
         version = settings_masters.version + 1, updated_at = now()`,
      [saved.id, saved.kind, saved.code, JSON.stringify(saved)],
    );
    const next = await loadMasters(client);
    await client.query("COMMIT");
    return next;
  } catch (error) {
    try { await client.query("ROLLBACK"); } catch { broken = true; }
    throw error;
  } finally {
    client.release(broken);
  }
}

export type FactoryMasterReferenceCheck =
  | { status: "clear" }
  | {
      status: "referenced";
      references?: readonly FactoryMasterReferenceGroup[];
      unavailableSources?: readonly string[];
    }
  | { status: "unverified" };
/**
 * Server-side verification only. Check all retained references applicable to the
 * master kind using the supplied transaction. A clear result is valid only if
 * coverage is complete and concurrent reference writers are coordinated with
 * deletion. Missing coverage, unavailable data, or uncertain locking must
 * return unverified or throw. Never construct this result from request data.
 */
export type CheckFactoryMasterReferences = (
  client: PoolClient,
  master: Readonly<MasterRow>,
) => Promise<FactoryMasterReferenceCheck>;

export class FactoryMasterDeleteBlockedError extends SettingsError {
  readonly code = "MASTER_REFERENCED";
  readonly itemName: string;
  readonly itemCode: string;
  readonly references: readonly FactoryMasterReferenceGroup[];
  readonly referencesIncomplete: boolean;

  constructor(
    master: Readonly<MasterRow>,
    references: readonly FactoryMasterReferenceGroup[],
    referencesIncomplete = false,
    message = "รายการนี้ถูกอ้างอิงแล้ว กรุณาปิดใช้งานแทนการลบ",
  ) {
    super(409, message);

    this.itemName = master.name;
    this.itemCode = master.code;
    this.references = references;
    this.referencesIncomplete = referencesIncomplete;
  }
}

const MASTER_REFERENCE_PREVIEW_LIMIT = 10;

function readMasterReferenceGroups(
  rows: readonly MasterRow[],
  id: string,
): FactoryMasterReferenceGroup[] {
  const groups = new Map<
    MasterRow["kind"],
    FactoryMasterReferenceGroup
  >();

  for (const row of rows) {
    if (row.parentId !== id && row.typeId !== id) {
      continue;
    }

    let group = groups.get(row.kind);

    if (!group) {
      group = {
        id: `settings_masters:${row.kind}`,
        pageName: `ตั้งค่าระบบ · ${masterKinds[row.kind]}`,
        count: 0,
        items: [],
      };

      groups.set(row.kind, group);
    }

    group.count += 1;

    if (group.items.length < MASTER_REFERENCE_PREVIEW_LIMIT) {
      group.items.push({
        id: row.id,
        name: row.name,
        code: row.code,
      });
    }
  }

  return [...groups.values()];
}

/**
 * A1 conditional hard delete. Do not expose an API until the reference checker
 * and concurrent writers have been verified. No permissive default checker.
 */
export async function deleteFactoryMaster(
  id: unknown,
  expectedVersion: unknown,
  checkReferences: CheckFactoryMasterReferences,
  connect = () => getFactoryDatabasePool().connect(),
): Promise<SettingsSnapshot> {
  if (
    typeof id !== "string" ||
    !/^[A-Za-z0-9_-]{1,100}$/.test(id)
  ) {
    throw new SettingsError(400, "รหัสข้อมูลหลักไม่ถูกต้อง");
  }

  if (
    typeof expectedVersion !== "string" ||
    !/^[1-9]\d{0,18}$/.test(expectedVersion)
  ) {
    throw new SettingsError(400, "เวอร์ชันข้อมูลไม่ถูกต้อง");
  }

  if (typeof checkReferences !== "function") {
    throw new SettingsError(
      503,
      "ยังไม่พร้อมตรวจสอบข้อมูลอ้างอิง จึงไม่สามารถลบได้",
    );
  }

  const client = await connect();
  let broken = false;

  try {
    await client.query("BEGIN");

    await client.query(
      "SELECT pg_catalog.pg_advisory_xact_lock(20261125, 1)",
    );

    const current = await loadMasters(client);
    const row = current.rows.find((item) => item.id === id);

    if (!row) {
      throw new SettingsError(
        404,
        "ไม่พบข้อมูลหลักที่ต้องการลบ",
      );
    }

    if (current.versions[id] !== expectedVersion) {
      throw new SettingsError(
        409,
        "ข้อมูลถูกแก้ไขแล้ว กรุณาโหลดใหม่ก่อนลบ",
      );
    }

    // Check master-to-master dependencies.
    let masterBlockMessage: string | null = null;
    let masterReferences: FactoryMasterReferenceGroup[] = [];

    try {
      deleteMaster(
        {
          rows: current.rows,
          personnel: [],
          used: [],
        },
        id,
      );
    } catch (error) {
      masterBlockMessage =
        error instanceof Error
          ? error.message
          : "ข้อมูลหลักถูกอ้างอิงอยู่";

      masterReferences = readMasterReferenceGroups(
        current.rows,
        id,
      );
    }

    // Check external document and stock references.
    let references: FactoryMasterReferenceCheck;

    try {
      references = await checkReferences(client, row);
    } catch {
      if (masterBlockMessage !== null) {
        throw new FactoryMasterDeleteBlockedError(
          row,
          masterReferences,
          true,
          masterBlockMessage,
        );
      }

      throw new SettingsError(
        503,
        "ตรวจสอบข้อมูลอ้างอิงไม่สำเร็จ จึงไม่สามารถลบได้",
      );
    }

    // Combine master and external references.
    if (
      masterBlockMessage !== null ||
      references.status === "referenced"
    ) {
      const documentReferences =
        references.status === "referenced"
          ? references.references ?? []
          : [];

      const referencesIncomplete =
        references.status === "unverified" ||
        (
          references.status === "referenced" &&
          (
            !references.references?.length ||
            (references.unavailableSources?.length ?? 0) > 0
          )
        ) ||
        (
          masterBlockMessage !== null &&
          masterReferences.length === 0
        );

      throw new FactoryMasterDeleteBlockedError(
        row,
        [
          ...masterReferences,
          ...documentReferences,
        ],
        referencesIncomplete,
        masterBlockMessage ??
          "รายการนี้ถูกอ้างอิงแล้ว กรุณาปิดใช้งานแทนการลบ",
      );
    }

    // Never delete when reference verification is uncertain.
    if (references.status !== "clear") {
      throw new SettingsError(
        503,
        "ยังตรวจสอบข้อมูลอ้างอิงไม่ครบ จึงไม่สามารถลบได้",
      );
    }

    const deleted = await client.query(
      `DELETE FROM foliar_fertilizer.settings_masters
       WHERE id = $1 AND version::text = $2
       RETURNING id`,
      [id, expectedVersion],
    );

    if (deleted.rowCount !== 1) {
      throw new SettingsError(
        409,
        "ข้อมูลถูกแก้ไขแล้ว กรุณาโหลดใหม่ก่อนลบ",
      );
    }

    const next = await loadMasters(client);

    await client.query("COMMIT");

    return next;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      broken = true;
    }

    if (
      error &&
      typeof error === "object" &&
      "code" in error &&
      error.code === "23503"
    ) {
      throw new SettingsError(
        409,
        "รายการนี้ถูกอ้างอิงแล้ว กรุณาปิดใช้งานแทนการลบ",
      );
    }

    throw error;
  } finally {
    client.release(broken);
  }
}
