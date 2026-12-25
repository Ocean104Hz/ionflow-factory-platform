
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

if (files.length !== 38) {
  throw new Error(
    "Expected 38 source migrations. Review required.",
  );
}

const templates = [];
const manifest = [];

for (const file of files) {
  const original = await readFile(
    path.join(sourceDir, file),
    "utf8",
  );

  const template = original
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
