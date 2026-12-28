import "server-only";

import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { FactoryDatabaseNames } from "./factory-naming.ts";

// PostgreSQL 18. Reproduce from scripts/factory-template.postgres.test.mjs
// on an empty disposable schema. Never learn the expected shape from a retry.
const expected = {
  relations: "b80dc54fc0f1910c881a1c6fe8095dd14d296a666911bca668933a97204a1a86",
  columns: "f53cb9c464bc88603999ab0ed229a354022fdadd8e06ca9947dd226af7661d8f",
  constraints:
    "7fbd88ef100b180bda1bf33263ddff4d060f4d578f34094d77d5ee0ae28ac951",
  indexes: "99d40805ffc80b48c8509afb8dc79da55ed2238ee3d957a67f531562ecc3e0ee",
  behavior: "a5d845be4eb3021b3b47df053168f3de235f5cefbc62d244b763fd3ea7564bbf",
  privileges:
    "2cf7b0221264ba5b01f340178bb589ac80c35f239e535c46be7ed1eb0f6ecb57",
};

// Deparse with pg_catalog alone on the search path. Do not fingerprint OIDs,
// row counts, sequence values, or other state that changes during normal use.
const catalogSql = `
  WITH ns AS (SELECT * FROM pg_namespace WHERE nspname = $1),
  rel AS (SELECT c.* FROM pg_class c JOIN ns ON ns.oid = c.relnamespace),
  cols AS (SELECT c.relname, a.* FROM rel c JOIN pg_attribute a ON a.attrelid = c.oid
           WHERE a.attnum > 0 AND c.relkind IN ('r', 'p')),
  funcs AS (SELECT p.* FROM pg_proc p JOIN ns ON ns.oid = p.pronamespace)
  SELECT 'relations' AS section, jsonb_build_array(c.relname, c.relkind, c.relpersistence,
    c.relowner = $2::regrole, c.relrowsecurity, c.relforcerowsecurity, c.relispartition,
    c.relhasrules, s.seqstart, s.seqincrement, s.seqmax, s.seqmin, s.seqcache, s.seqcycle)::text AS item
    FROM rel c LEFT JOIN pg_sequence s ON s.seqrelid = c.oid
  UNION ALL
  SELECT 'columns', jsonb_build_array(a.relname, a.attnum, a.attname,
    format_type(a.atttypid, a.atttypmod), a.attnotnull, a.attidentity, a.attgenerated,
    a.attisdropped, a.attcollation::regcollation::text, pg_get_expr(d.adbin,d.adrelid))::text
    FROM cols a LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
  UNION ALL
  SELECT 'constraints', jsonb_build_array(c.relname, k.conname, k.contype, k.convalidated,
    k.conenforced, pg_get_constraintdef(k.oid))::text
    FROM rel c JOIN pg_constraint k ON k.conrelid = c.oid
  UNION ALL
  SELECT 'indexes', jsonb_build_array(i.indisvalid, i.indisready, i.indislive,
    pg_get_indexdef(i.indexrelid))::text FROM rel c JOIN pg_index i ON i.indrelid = c.oid
  UNION ALL
  SELECT 'behavior', jsonb_build_array(p.proowner = $2::regrole, pg_get_functiondef(p.oid))::text
    FROM funcs p
  UNION ALL
  SELECT 'behavior', jsonb_build_array(t.tgenabled, pg_get_triggerdef(t.oid))::text
    FROM rel c JOIN pg_trigger t ON t.tgrelid = c.oid WHERE NOT t.tgisinternal
  UNION ALL
  SELECT 'behavior', jsonb_build_array(c.relname, t.tgenabled, t.tgfoid::regproc::text)::text
    FROM rel c JOIN pg_trigger t ON t.tgrelid = c.oid WHERE t.tgisinternal
  UNION ALL
  SELECT 'behavior', jsonb_build_array(inhrelid::regclass::text, inhparent::regclass::text)::text
    FROM pg_inherits WHERE inhrelid IN (SELECT oid FROM rel) OR inhparent IN (SELECT oid FROM rel)
  UNION ALL
  SELECT 'privileges', jsonb_build_array('schema', nspacl::text)::text FROM ns
  UNION ALL
  SELECT 'privileges', jsonb_build_array(relname, relacl::text)::text FROM rel
  UNION ALL
  SELECT 'privileges', jsonb_build_array(relname, attname, attacl::text)::text FROM cols
    WHERE attacl IS NOT NULL
  UNION ALL
  SELECT 'privileges', jsonb_build_array(proname, proacl::text)::text FROM funcs
  UNION ALL
  SELECT 'privileges', jsonb_build_array('default', defaclnamespace = 0, defaclobjtype,
    defaclacl::text)::text FROM pg_default_acl WHERE defaclrole = $2::regrole
  UNION ALL
  SELECT 'privileges', jsonb_build_array(c.relname, p)::text
    FROM rel c CROSS JOIN unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','REFERENCES',
      'TRUNCATE','TRIGGER','MAINTAIN']) p
    WHERE c.relkind IN ('r','p') AND has_table_privilege($3::name,c.oid,p)
`;

async function readCatalogDigests(
  client: PoolClient,
  names: FactoryDatabaseNames,
) {
  await client.query("SET LOCAL search_path TO pg_catalog, pg_temp");
  const { rows } = await client.query<{
    section: keyof typeof expected;
    item: string;
  }>(catalogSql, [names.schemaName, names.ownerRole, names.appRole]);
  const sections = new Map<string, string[]>();
  for (const { section, item } of rows) {
    // A literal marker in the input must not alias a generated identifier.
    if (item.includes("@FACTORY@")) throw new Error("FACTORY_CATALOG_INVALID");
    const items = sections.get(section) ?? [];
    items.push(item.replaceAll(names.schemaName, "@FACTORY@"));
    sections.set(section, items);
  }
  return Object.fromEntries(
    [...sections].map(([key, items]) => [
      key,
      createHash("sha256").update(JSON.stringify(items.sort())).digest("hex"),
    ]),
  );
}

export async function verifyCatalog(
  client: PoolClient,
  names: FactoryDatabaseNames,
  stage: "template" | "runtime" = "template",
) {
  const actual = await readCatalogDigests(client, names);
  // Independent PG18 pin after createFresh grants business DML on five tables.
  const contract = stage === "template" ? expected : {
    ...expected,
    privileges: "e48fb2cd5adc8f7c2918896fb162e0285bf5e682c4f444d32a2bb0f252c4927d",
  };
  for (const [section, digest] of Object.entries(contract)) {
    if (actual[section] !== digest) {
      throw new Error(`FACTORY_CATALOG_MISMATCH: ${section}`);
    }
  }
  const {
    rows: [row],
  } = await client.query<{ count: number }>(
    `
    SELECT count(*)::integer FROM pg_class
    WHERE relnamespace = $1::regnamespace AND relkind IN ('r','p')
      AND relname <> '_platform_migrations'
  `,
    [names.schemaName],
  );
  if (row.count !== 62) throw new Error("FACTORY_TABLE_COUNT_INVALID");
  return row.count;
}
