import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import {
  extractMigrationBody,
  prepareFactoryMigrations,
} from "../src/server/platform-admin/provisioning/migration-runner.ts";

const dir = "migrations/factory-template";
const manifest = JSON.parse(
  readFileSync(path.join(dir, "manifest.json"), "utf8"),
);
const sha256 = (data) => createHash("sha256").update(data).digest("hex");

test("all templates match their exact bytes, wrappers and ordered filenames", () => {
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort();
  assert.equal(files.length, 38);
  assert.deepEqual(
    manifest.migrations.map((m) => m.file),
    files,
  );
  for (const entry of manifest.migrations) {
    const bytes = readFileSync(path.join(dir, entry.file));
    assert.equal(sha256(bytes), entry.sha256, entry.file);
    assert.equal(entry.status, "REVIEW_REQUIRED");
    const body = extractMigrationBody(bytes.toString("utf8"));
    // Regression checks on this snapshot only, not a general SQL validator.
    assert.doesNotMatch(
      body,
      /foliar[ _]fertilizer|น่าน|FF-001|platform_admin\.|public\./i,
      entry.file,
    );
    assert.doesNotMatch(
      body,
      /^\s*(?:BEGIN\s*;|COMMIT\b|ROLLBACK\b|SET (?:LOCAL )?ROLE\b|RESET ROLE\b)/im,
      entry.file,
    );
  }
});

test("unapproved templates cannot be prepared by the worker", async () => {
  assert.equal(manifest.executable, false);
  assert.equal(manifest.status, "REVIEW_REQUIRED");
  await assert.rejects(
    prepareFactoryMigrations(randomUUID()),
    /FACTORY_TEMPLATE_NOT_APPROVED/,
  );
});

test("editing approval flags or replacing SQL and its hash cannot authorize a release", async (t) => {
  const root = mkdtempSync(path.join(tmpdir(), "factory-manifest-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const scratch = path.join(root, dir);
  cpSync(dir, scratch, { recursive: true });
  // The runner resolves the template directory once at module load.
  const cwd = process.cwd();
  let runner;
  try {
    process.chdir(root);
    runner = await import(
      "../src/server/platform-admin/provisioning/migration-runner.ts?scratch"
    );
  } finally {
    process.chdir(cwd);
  }
  const copy = structuredClone(manifest);
  copy.executable = true;
  copy.status = "APPROVED";
  for (const item of copy.migrations) item.status = "APPROVED";
  const check = async (expected) => {
    writeFileSync(path.join(scratch, "manifest.json"), JSON.stringify(copy));
    await assert.rejects(
      runner.prepareFactoryMigrations(randomUUID()),
      expected,
    );
  };
  await check(/FACTORY_TEMPLATE_RELEASE_NOT_TRUSTED/);
  const [first, second] = copy.migrations;
  copy.migrations[1] = first;
  await check(/INVALID_MIGRATION_ENTRY/);
  copy.migrations[1] = second;
  const target = path.join(scratch, first.file);
  const unsafe = "BEGIN; SELECT 1; COMMIT; BEGIN; SELECT 2; COMMIT;";
  writeFileSync(target, unsafe);
  await check(/MIGRATION_CHECKSUM_MISMATCH/);
  first.sha256 = sha256(unsafe);
  await check(/FACTORY_TEMPLATE_RELEASE_NOT_TRUSTED/);
});
