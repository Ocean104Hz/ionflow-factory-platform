
import {
  mkdir,
  readdir,
  readFile,
  writeFile,
} from "node:fs/promises";

import { createHash } from "node:crypto";
import path from "node:path";

const sourceDir = path.resolve("migrations");

const targetDir = path.join(
  sourceDir,
  "factory-template",
);

const files = (await readdir(sourceDir))
  .filter((file) => /^\d+_.+\.up\.sql$/.test(file))
  // 0042 closes the gap on pre-0041 Foliar only. Fresh schemas get the
  // same checks and index directly from 0041. The legacy ACL is Foliar-only.
  .filter((file) => file !== "0042_pending_packing_compatibility.up.sql")
  .sort();

if (files.length !== 46) {
  throw new Error(
    "Expected 46 source migrations. Review required.",
  );
}

const templates = [];
const manifest = [];

for (const file of files) {
  const original = await readFile(
    path.join(sourceDir, file),
    "utf8",
  );

  let template = original
    .replaceAll("\r\n", "\n")
    .replaceAll(
      "foliar_fertilizer_owner",
      "__FACTORY_OWNER__",
    )
    .replaceAll(
      "foliar_fertilizer_app",
      "__FACTORY_APP__",
    )
    .replace(
      /\bfoliar_fertilizer\b/g,
      "__FACTORY_SCHEMA__",
    );

  if (file === "0001_foliar_fertilizer_access.up.sql") {
    // Keep the module keys and routes used by existing clients.
    template = template.replaceAll(" Foliar Fertilizer'", "'");
  }

  if (file === "0007_material_issues.up.sql") {
    // The original predates the table names required by 0023 and the repository.
    template = template
      .replaceAll("__FACTORY_SCHEMA__.material_issues", "__FACTORY_SCHEMA__.m_material_issues")
      .replaceAll("__FACTORY_SCHEMA__.material_issue_items", "__FACTORY_SCHEMA__.r_material_issue_items")
      .replaceAll("__FACTORY_SCHEMA__.material_issue_history", "__FACTORY_SCHEMA__.r_material_issue_history")
      .replace(/COMMIT;\s*$/, `GRANT SELECT, INSERT, UPDATE ON __FACTORY_SCHEMA__.m_material_issues TO __FACTORY_APP__;
GRANT SELECT, INSERT, DELETE ON __FACTORY_SCHEMA__.r_material_issue_items TO __FACTORY_APP__;
GRANT SELECT, INSERT ON __FACTORY_SCHEMA__.r_material_issue_history TO __FACTORY_APP__;

COMMIT;
`);
  }

  if (file === "0034_qc_receiving_sheet_material_name.up.sql") {
    // A new factory must not already have this column.
    template = "BEGIN;\n" + template.trim().replace("ADD COLUMN IF NOT EXISTS", "ADD COLUMN") + "\nCOMMIT;\n";
  }

  if (file === "0036_finished_goods_movement_document_numbers.up.sql") {
    // 0035 just created this table in the same transaction. Do not run the
    // legacy backfill, create temp tables or take Foliar's allocation locks.
    const start = template.indexOf("INSERT INTO __FACTORY_SCHEMA__.document_number_settings");
    const end = template.indexOf("-- Reports saved before numbering");
    const constraints = template.indexOf("ALTER TABLE __FACTORY_SCHEMA__.finished_goods_movement_reports\n  ALTER COLUMN");
    if (!(start > 0 && end > start && constraints > end))
      throw new Error("Review 0036 numbering SQL");
    template = "BEGIN;\n" + template.slice(start, end) + template.slice(constraints);
  }

  // Only the new schema is in scope. Omit legacy database guards, global
  // allocation locks, and data backfills for tables created in this transaction.
  if (file === "0037_material_issue_item_flags.up.sql" || file === "0038_finished_goods_movement_group_code.up.sql") {
    const first = template.indexOf("ALTER TABLE __FACTORY_SCHEMA__.");
    if (first < 0) throw new Error("Missing schema change: " + file);
    template = "BEGIN;\n" + template.slice(first);
    if (file.startsWith("0037_")) {
      const start = template.indexOf("UPDATE __FACTORY_SCHEMA__.r_material_issue_items");
      const end = template.indexOf("ALTER TABLE", start);
      if (start < 0 || end <= start) throw new Error("Review 0037 flags");
      template = template.slice(0, start) + template.slice(end);
    }
  }
  if (file === "0039_warehouse_ledger_document_numbers.up.sql" || file === "0040_lab_sample_receiving_document_numbers.up.sql") {
    const seed = template.match(/INSERT INTO __FACTORY_SCHEMA__\.document_number_settings[^;]+;/);
    if (!seed) throw new Error("Missing document numbering: " + file);
    template = "BEGIN;\n" + seed[0] + "\nCOMMIT;\n";
  }
  if (file === "0041_production_pending_packing.up.sql") {
    const start = template.indexOf("CREATE TABLE __FACTORY_SCHEMA__.production_pending_packing_items");
    const end = template.lastIndexOf("TO __FACTORY_APP__;");
    if (start < 0 || end <= start) throw new Error("Review 0041 pending packing");
    template = "BEGIN;\n" + template.slice(start, end + "TO __FACTORY_APP__;".length) + "\nCOMMIT;\n";
  }

  const hash = createHash("sha256")
    .update(template)
    .digest("hex");

  templates.push({
    file,
    template,
  });

  manifest.push({
    file,
    sha256: hash,
    status: "REVIEW_REQUIRED",
  });
}

await mkdir(targetDir, {
  recursive: true,
});

for (const item of templates) {
  await writeFile(
    path.join(targetDir, item.file),
    item.template,
    {
      encoding: "utf8",
      flag: "wx",
    },
  );
}

await writeFile(
  path.join(targetDir, "manifest.json"),
  JSON.stringify(
    {
      version: 1,
      status: "REVIEW_REQUIRED",
      executable: false,
      migrations: manifest,
    },
    null,
    2,
  ),
  {
    encoding: "utf8",
    flag: "wx",
  },
);

console.log("\nFACTORY TEMPLATE PREPARED");
console.log("Total migrations:", templates.length);
console.log("Output:", targetDir);
console.log("Status: REVIEW_REQUIRED");
console.log("Executable: false");
console.log("Original migrations: unchanged");
console.log("Database connection: none");
console.log("Database changes: none");
