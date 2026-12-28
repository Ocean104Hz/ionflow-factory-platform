import "server-only";

import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import type { FactoryDatabaseNames } from "./factory-naming.ts";

// PostgreSQL 18. Reproduce from scripts/factory-template.postgres.test.mjs
// on an empty disposable schema. Never learn the expected shape from a retry.
const expected = {
  relations: "789315ee67ee3dc5d89914dcbf96da416e7872634eefdb6ba395d0166c04734e",
  columns: "1b701cf01ff618c64075d648c9a99cf923ab4b1588b02de6b64f936df1b54eb7",
  constraints:
    "fc8c1d2b2f3bf5251857bc6dcd620dec05b95607205de175f38730aaf9d08b1c",
  indexes: "a614b7d726ad055a94cd6c31a0ca5960ebcdbe973e43961d9d6e77a1be087555",
  behavior: "5654cd57d8fe1de3e68e18ae3f621f28cf16a172a0578c3bd9a9078a063508b7",
  privileges:
    "badeea92e5d208868c18138b59751911f57f2d6a4b24925bc3dd4097d9f6a176",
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
    privileges: "53be50472c4134891d27aaae2e514776195338169fbf66229776754a438051cf",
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
  if (row.count !== 60) throw new Error("FACTORY_TABLE_COUNT_INVALID");
  return row.count;
}
