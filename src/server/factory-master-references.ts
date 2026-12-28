import "server-only";
import { businessContext } from "./factory-runtime/business-context.ts";
import type { PoolClient } from "pg";
import type { MasterRow } from "../features/master-data/master-domain.ts";
import type { CheckFactoryMasterReferences } from "./factory-masters.ts";

// This is an initial, conservative inventory, not a complete coverage proof.
// Never take a table name or column name from a client request.
type ReferenceSource = Readonly<{
  table: string;
  columns: readonly string[];
}>;

const sources: readonly ReferenceSource[] = [
  { table: "purchasing_documents", columns: ["payload"] },
  { table: "purchasing_history", columns: ["payload"] },
  { table: "production_bom", columns: ["payload"] },
  { table: "production_v1_documents", columns: ["payload"] },
  { table: "finished_goods_orders", columns: ["payload"] },
  {
    table: "m_stock_items",
    columns: ["item_code", "legacy_code", "name", "item_group", "stock_unit"],
  },
  {
    table: "m_stock_locations",
    columns: ["location_code", "name"],
  },
  {
    table: "m_stock_raw_material_codes",
    columns: ["code", "name", "category_code", "category_name"],
  },
  {
    table: "r_stock_document_lines",
    columns: ["unit", "source_data"],
  },
  {
    table: "m_fertilizer_powder_mixing",
    columns: [
      "fertilizer_snapshot",
      "shift",
      "location_snapshot",
      "loader_no",
      "master_refs",
    ],
  },
  {
    table: "r_fertilizer_powder_mixing_materials",
    columns: [
      "material_code_snapshot",
      "material_name_snapshot",
      "unit_snapshot",
    ],
  },
  {
    table: "r_fertilizer_powder_mixing_rounds",
    columns: ["shift"],
  },
  {
    table: "r_fertilizer_powder_mixing_history",
    columns: ["changes"],
  },
  {
    table: "m_qc_raw_material",
    columns: [
      "location_snapshot",
      "sender_snapshot",
      "material_snapshot",
      "master_refs",
    ],
  },
  {
    table: "r_qc_raw_material_history",
    columns: ["changes"],
  },
  {
    table: "r_qc_receiving_sheet_lines",
    columns: ["material_code", "supplier_code", "unit"],
  },
  {
    table: "r_qc_receiving_sheet_history",
    columns: ["changes"],
  },
  {
    table: "m_material_issues",
    columns: [
      "location_snapshot",
      "product_name_snapshot",
      "department_snapshot",
    ],
  },
  {
    table: "r_material_issue_items",
    columns: [
      "material_code_snapshot",
      "material_name_snapshot",
      "unit_snapshot",
    ],
  },
  {
    table: "r_material_issue_history",
    columns: ["changes"],
  },
  {
    table: "m_production_quality",
    columns: ["production_site", "production_line"],
  },
  {
    table: "r_production_quality_formulas",
    columns: ["formula_name"],
  },
  {
    table: "r_production_quality_history",
    columns: ["changes"],
  },
  { table: "warehouse_receipts", columns: ["payload"] },
  { table: "warehouse_requisitions", columns: ["payload"] },
  { table: "qc_documents", columns: ["payload"] },
  { table: "qc_audit", columns: ["payload"] },
  { table: "organic_documents", columns: ["payload"] },
  { table: "packaging_reports", columns: ["payload"] },
  { table: "packing_summaries", columns: ["payload"] },
  {
    table: "document_number_reservations",
    columns: ["warehouse_code"],
  },
];

const masterSchema = () => businessContext()?.schema ?? "foliar_fertilizer";

type CatalogColumn = {
  table_name: string;
  column_name: string;
};

export type FactoryMasterReferenceItem = {
  id: string;
  name: string;
  code?: string;
  documentNumber?: string;
};

export type FactoryMasterReferenceGroup = {
  id: string;
  pageName: string;
  count: number;
  items: FactoryMasterReferenceItem[];
};

type ReferenceMatch = {
  group_key: string;
  item_name: string | null;
  item_code: string | null;
  document_number: string | null;
  document_date: string | null;
  total_count: string;
};

export type FactoryMasterReferenceInspection =
  | {
      status: "referenced";
      source: string;
      references: FactoryMasterReferenceGroup[];
      checkedSources: number;
      unavailableSources: readonly string[];
    }
  | { status: "clear" }
  | {
      status: "unverified";
      checkedSources: number;
      unavailableSources: readonly string[];
    };

const REFERENCE_PREVIEW_LIMIT = 10;

function normalize(value: string): string {
  return value.trim().toLocaleLowerCase("th");
}

function referenceTokens(master: Readonly<MasterRow>): {
  values: string[];
  keys: string[];
} {
  const ids = [master.id];
  if (master.kind === "materials") {
    // production-v1 projects material IDs into BOM as settings-<id>.
    ids.push(`settings-${master.id}`);
  }
  return {
    values: [
      ...new Set(
        [...ids, master.code, master.name, ...master.aliases]
          .map(normalize)
          .filter(Boolean),
      ),
    ],
    keys: [...new Set(ids.filter(Boolean))],
  };
}

function quoteIdentifier(value: string): string {
  return `"${value.replaceAll('"', '""')}"`;
}

async function readAvailableColumns(client: PoolClient) {
  const result = await client.query<CatalogColumn>(
    `SELECT c.relname AS table_name, a.attname AS column_name
       FROM pg_catalog.pg_class c
       JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
       JOIN pg_catalog.pg_attribute a ON a.attrelid = c.oid
      WHERE n.nspname = $1
        AND c.relname = ANY($2::text[])
        AND c.relkind IN ('r', 'p')
        AND a.attnum > 0 AND NOT a.attisdropped
        AND pg_catalog.has_schema_privilege(n.oid, 'USAGE')
        AND pg_catalog.has_column_privilege(c.oid, a.attnum, 'SELECT')`,
    [masterSchema(), sources.map((source) => source.table)],
  );
  const available = new Map<string, Set<string>>();
  for (const row of result.rows) {
    const columns = available.get(row.table_name) ?? new Set<string>();
    columns.add(row.column_name);
    available.set(row.table_name, columns);
  }
  return available;
}

const sourcePageNames: Readonly<Record<string, string>> = {
  purchasing_documents: "เอกสารจัดซื้อ",
  purchasing_history: "ประวัติเอกสารจัดซื้อ",
  production_bom: "สูตรผสมวัตถุดิบ",
  r_qc_receiving_sheet_lines: "รายการตรวจรับวัตถุดิบ",
  r_qc_receiving_sheet_history: "ประวัติการตรวจรับวัตถุดิบ",
  production_v1_documents: "เอกสารการผลิต",
  finished_goods_orders: "ใบสั่งผลิตสินค้าสำเร็จรูป",

  m_stock_items: "ทะเบียนสินค้าและวัตถุดิบ",
  m_stock_locations: "ทะเบียนสถานที่จัดเก็บสินค้า",
  m_stock_raw_material_codes: "ทะเบียนรหัสวัตถุดิบ RM",
  r_stock_document_lines: "รายการเคลื่อนไหวสต๊อก",

  m_fertilizer_powder_mixing: "รายงานผสมปุ๋ยผง",
  r_fertilizer_powder_mixing_materials: "รายการวัตถุดิบผสมปุ๋ยผง",
  r_fertilizer_powder_mixing_rounds: "รอบการผสมปุ๋ยผง",
  r_fertilizer_powder_mixing_history: "ประวัติรายงานผสมปุ๋ยผง",

  m_qc_raw_material: "ตรวจสอบวัตถุดิบ",
  r_qc_raw_material_history: "ประวัติการตรวจสอบวัตถุดิบ",

  m_material_issues: "ใบเบิกจ่ายวัสดุ",
  r_material_issue_items: "รายการเบิกจ่ายวัสดุ",
  r_material_issue_history: "ประวัติใบเบิกจ่ายวัสดุ",

  m_production_quality: "ตรวจสอบคุณภาพการผลิต",
  r_production_quality_formulas: "สูตรตรวจสอบคุณภาพการผลิต",
  r_production_quality_history: "ประวัติการตรวจสอบคุณภาพการผลิต",

  warehouse_receipts: "รับวัตถุดิบและวัสดุ",
  warehouse_requisitions: "ใบเบิกจ่ายวัตถุดิบ",

  qc_documents: "เอกสาร QC",
  qc_audit: "ประวัติเอกสาร QC",

  organic_documents: "เอกสารอินทรีย์",

  packaging_reports: "รายงานการบรรจุ",
  packing_summaries: "ใบแจ้งสั่งแพ็คสินค้า",

  document_number_reservations: "การจองเลขที่เอกสาร",
};

const documentKindPageNames: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  purchasing_documents: {
    pr: "PR",
    po: "PO",
  },

  production_v1_documents: {
    order: "ใบสั่งผลิตสินค้า",
    report: "รายงานการผลิต",
    receipt: "ใบรับยอดผลิต",
  },

  organic_documents: {
    wip_receiving_issuing: "บันทึกการรับ-จ่าย WIP",
    organic_raw_material_receiving: "ใบตรวจรับวัตถุดิบ/รับเข้าวัตถุดิบ",
    organic_extraction_temperature: "ใบบันทึกการใช้วัตถุสกัด/อุณหภูมิในการผลิต",
    organic_extraction_material_ledger: "บันทึกการรับ-จ่าย วัตถุดิบต้มสกัด",
    effervescent_material_ledger: "บันทึกการรับ-จ่ายวัตถุดิบเม็ดฟู่",
  },

  qc_documents: {
    qc_organic_fertilizer: "ตรวจคุณภาพปุ๋ยอินทรีย์เคมี",
    nc_reports: "ใบ NC",
    sample_submissions: "ใบส่งตัวอย่าง",
    sample_submission_log: "แบบบันทึกการนำเข้าส่งตัวอย่างวิเคราะห์",
    lab_sample_receiving: "i-Lab แบบบันทึกรับตัวอย่าง",
    qc_product_weight_check: "QC ตรวจเช็คน้ำหนักผลิตภัณฑ์",
    material_receiving_inspection: "ใบบันทึกการตรวจรับวัสดุ",
  },
};

function getReferencePageName(table: string, kind: string): string {
  return (
    documentKindPageNames[table]?.[normalize(kind)] ??
    sourcePageNames[table] ??
    "เอกสารระบบ"
  );
}

async function readMatchingReferences(
  client: PoolClient,
  source: ReferenceSource,
  columns: readonly string[],
  availableColumns: ReadonlySet<string>,
  tokens: ReturnType<typeof referenceTokens>,
): Promise<FactoryMasterReferenceGroup[]> {
  const table = `${quoteIdentifier(masterSchema())}.${quoteIdentifier(source.table)}`;

  const fields = columns
    .map((column) => `d.${quoteIdentifier(column)}`)
    .join(", ");

  // Optional display fields must exist and be readable.
  function columnText(column: string): string {
    return availableColumns.has(column)
      ? `d.${quoteIdentifier(column)}::text`
      : "NULL::text";
  }

  // These paths are defined by the server, never by a client request.
  function payloadText(path: readonly string[]): string {
    if (!columns.includes("payload")) {
      return "NULL::text";
    }

    return `d."payload"::jsonb #>> '{${path.join(",")}}'`;
  }

  function firstText(expressions: readonly string[]): string {
    const values = expressions.map(
      (expression) => `NULLIF(btrim(${expression}), '')`,
    );

    return `COALESCE(${values.join(", ")}, NULL::text)`;
  }

  const groupKey = documentKindPageNames[source.table]
    ? `COALESCE(${columnText("kind")}, '')`
    : "''::text";

  const itemName = firstText([
    columnText("name"),
    columnText("material_name_snapshot"),
    columnText("formula_name"),
  ]);

  const itemCode = firstText([
    columnText("item_code"),
    columnText("location_code"),
    columnText("material_code_snapshot"),
    columnText("material_code"),
    columnText("code"),
    columnText("warehouse_code"),
    columnText("supplier_code"),
  ]);

  const documentNumber = firstText([
    columnText("document_no"),
    columnText("document_number"),
    payloadText(["doc_no"]),
    payloadText(["documentNo"]),
    payloadText(["documentNumber"]),
    payloadText(["header", "documentNo"]),
  ]);

  const documentDate = firstText([
    columnText("document_date"),
    columnText("record_date"),
    columnText("receive_date"),
    payloadText(["document_date"]),
    payloadText(["record_date"]),
    payloadText(["documentDate"]),
    payloadText(["date"]),
    payloadText(["header", "receiveDate"]),
  ]);

  const result = await client.query<ReferenceMatch>(
    `WITH matched AS (
       SELECT
         ${groupKey} AS group_key,
         ${itemName} AS item_name,
         ${itemCode} AS item_code,
         ${documentNumber} AS document_number,
         ${documentDate} AS document_date
       FROM ${table} AS d
       CROSS JOIN LATERAL (
         SELECT pg_catalog.jsonb_build_array(${fields}) AS document
       ) AS stored

       WHERE EXISTS (
         SELECT 1
         FROM pg_catalog.jsonb_path_query(
           stored.document,
           'strict $.** ? (@.type() == "string" || @.type() == "number")'::jsonpath
         ) AS scalar(value)
         WHERE pg_catalog.lower(
           pg_catalog.btrim(scalar.value #>> '{}')
         ) = ANY($1::text[])
       )

       OR EXISTS (
         SELECT 1
         FROM pg_catalog.jsonb_path_query(
           stored.document,
           'strict $.** ? (@.type() == "object")'::jsonpath
         ) AS object_node(value)
         CROSS JOIN LATERAL
           pg_catalog.jsonb_object_keys(object_node.value) AS field(key)
         WHERE field.key = ANY($2::text[])
       )
     ),
     ranked AS (
       SELECT
         *,
         (COUNT(*) OVER (
           PARTITION BY group_key
         ))::text AS total_count,

         ROW_NUMBER() OVER (
           PARTITION BY group_key
           ORDER BY
             document_date DESC NULLS LAST,
             document_number NULLS LAST,
             item_code NULLS LAST,
             item_name NULLS LAST
         ) AS sample_no
       FROM matched
     )
     SELECT
       group_key,
       item_name,
       item_code,
       document_number,
       document_date,
       total_count
     FROM ranked
     WHERE sample_no <= $3
     ORDER BY group_key, sample_no`,
    [tokens.values, tokens.keys, REFERENCE_PREVIEW_LIMIT],
  );

  const groups = new Map<string, FactoryMasterReferenceGroup>();

  for (const row of result.rows) {
    const count = Number(row.total_count);

    if (!Number.isSafeInteger(count) || count < 1) {
      throw new Error("Invalid master reference count");
    }

    const groupId = `${source.table}:${row.group_key}`;

    let group = groups.get(groupId);

    if (!group) {
      group = {
        id: groupId,
        pageName: getReferencePageName(source.table, row.group_key),
        count,
        items: [],
      };

      groups.set(groupId, group);
    }

    const name =
      row.item_name ??
      (row.document_date
        ? `${group.pageName} วันที่ ${row.document_date}`
        : group.pageName);

    group.items.push({
      id: `${groupId}:${group.items.length + 1}`,
      name,
      ...(row.item_code ? { code: row.item_code } : {}),
      ...(row.document_number ? { documentNumber: row.document_number } : {}),
    });
  }

  return [...groups.values()];
}

/**
 * A1 initial read-only inspection. It includes retained archived/deleted rows
 * and history (no active/deleted filter). Matches are conservative: a code or
 * name in another JSON field can also block deletion. This inventory still
 * needs complete source/field and concurrent-writer verification.
 *
 * A negative scan MUST NOT be treated as clear until those gates are complete.
 * Do not attach this draft to a production delete endpoint yet.
 */
export async function inspectFactoryMasterReferences(
  client: PoolClient,
  master: Readonly<MasterRow>,
): Promise<FactoryMasterReferenceInspection> {
  const tokens = referenceTokens(master);
  const available = await readAvailableColumns(client);

  const unavailableSources: string[] = [];
  const references: FactoryMasterReferenceGroup[] = [];

  let checkedSources = 0;
  let firstSource: string | undefined;

  for (const source of sources) {
    const availableColumns = available.get(source.table) ?? new Set<string>();

    const columns = source.columns.filter((column) =>
      availableColumns.has(column),
    );

    if (columns.length !== source.columns.length) {
      unavailableSources.push(source.table);
    }

    if (columns.length === 0) {
      continue;
    }

    const matches = await readMatchingReferences(
      client,
      source,
      columns,
      availableColumns,
      tokens,
    );

    if (matches.length > 0) {
      firstSource ??= source.table;
      references.push(...matches);
    }

    checkedSources += 1;
  }

  if (firstSource !== undefined) {
    return {
      status: "referenced",
      source: firstSource,
      references,
      checkedSources,
      unavailableSources,
    };
  }

  if (unavailableSources.length > 0 || checkedSources !== sources.length) {
    return {
      status: "unverified",
      checkedSources,
      unavailableSources,
    };
  }

  return { status: "clear" };
}

export const checkFactoryMasterReferences: CheckFactoryMasterReferences =
  async (client, master) => {
    return inspectFactoryMasterReferences(client, master);
  };
