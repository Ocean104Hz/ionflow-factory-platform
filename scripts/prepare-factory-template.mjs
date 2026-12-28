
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
  .sort();

if (files.length !== 41) {
  throw new Error(
    "Expected 41 source migrations. Review required.",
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
