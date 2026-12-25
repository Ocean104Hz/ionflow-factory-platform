
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";

const migrationDir = path.resolve("migrations");

const files = (await readdir(migrationDir))
  .filter((file) => /^\d+_.+\.up\.sql$/.test(file))
  .sort();

const patterns = {
  factorySchema: /\bfoliar_fertilizer\b/i,
  factoryRole: /\bfoliar_fertilizer_(owner|app)\b/i,
  sharedSchema: /\bshared\s*\./i,
  salesHub: /\bionflow_sales_hub\b/i,
  platformAdmin: /\bplatform_admin\b/i,
  createSchema: /\bCREATE\s+SCHEMA\b/i,
  createRole: /\bCREATE\s+(ROLE|USER)\b/i,
  roleChange: /\bSET\s+(LOCAL\s+)?ROLE\b/i,
  permissions: /\b(GRANT|REVOKE)\b/i,
  insertData: /\bINSERT\s+INTO\b/i,
  updateData: /\bUPDATE\b/i,
  deleteData: /\bDELETE\s+FROM\b/i,
  dropObject: /\bDROP\s+(TABLE|SCHEMA|ROLE|COLUMN|TYPE|FUNCTION)\b/i,
  transaction: /\b(BEGIN|COMMIT|ROLLBACK)\s*;/i,
  searchPath: /\bsearch_path\b/i,
};

const results = [];

for (const file of files) {
  const sql = await readFile(
    path.join(migrationDir, file),
    "utf8",
  );

  const flags = Object.entries(patterns)
    .filter(([, pattern]) => pattern.test(sql))
    .map(([name]) => name);

  results.push({
    file,
    flags: flags.join(", ") || "-",
  });
}

console.log("\nFACTORY MIGRATION INSPECTION\n");

console.table(results);

console.log("\nDUPLICATE MIGRATION NUMBERS\n");

const groups = new Map();

for (const file of files) {
  const number = file.split("_")[0];

  const group = groups.get(number) ?? [];

  group.push(file);
  groups.set(number, group);
}

for (const [number, group] of groups) {
  if (group.length > 1) {
    console.log(number, group);
  }
}

console.log("\nSUMMARY");
console.log("Total UP migrations:", files.length);
console.log("Platform migrations: excluded");
console.log("DOWN migrations: excluded");
console.log("Database connection: none");
console.log("Database changes: none");
