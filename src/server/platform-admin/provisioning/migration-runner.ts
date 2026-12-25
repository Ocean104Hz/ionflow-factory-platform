
import "server-only";

import { readFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import path from "node:path";

import {
  buildFactoryDatabaseNames,
} from "./factory-naming.ts";

type MigrationEntry = {
  file: string;
  sha256: string;
  status: string;
};

type MigrationManifest = {
  version: number;
  status: string;
  executable: boolean;
  migrations: MigrationEntry[];
};

export type PreparedMigration = {
  file: string;
  sql: string;
};

const templateDir = path.resolve(
  "migrations",
  "factory-template",
);

export async function prepareFactoryMigrations(
  factoryId: string,
): Promise<PreparedMigration[]> {
  const names = buildFactoryDatabaseNames(factoryId);

  const manifest = JSON.parse(
    await readFile(
      path.join(templateDir, "manifest.json"),
      "utf8",
    ),
  ) as MigrationManifest;

  if (
    manifest.version !== 1 ||
    manifest.executable !== true ||
    manifest.status !== "APPROVED"
  ) {
    throw new Error("FACTORY_TEMPLATE_NOT_APPROVED");
  }

  if (
    !Array.isArray(manifest.migrations) ||
    manifest.migrations.length !== 38
  ) {
    throw new Error("INVALID_MIGRATION_MANIFEST");
  }

  const prepared: PreparedMigration[] = [];
  const seen = new Set<string>();

  for (const entry of manifest.migrations) {
    if (
      !/^\d{4}_[a-z0-9_]+\.up\.sql$/.test(entry.file) ||
      seen.has(entry.file) ||
      entry.status !== "APPROVED"
    ) {
      throw new Error("INVALID_MIGRATION_ENTRY");
    }

    seen.add(entry.file);

    const template = await readFile(
      path.join(templateDir, entry.file),
      "utf8",
    );

    const actualHash = createHash("sha256")
      .update(template)
      .digest("hex");

    if (actualHash !== entry.sha256) {
      throw new Error(
        `MIGRATION_CHECKSUM_MISMATCH: ${entry.file}`,
      );
    }

    const sql = template
      .replaceAll(
        "__FACTORY_SCHEMA__",
        names.schemaName,
      )
      .replaceAll(
        "__FACTORY_OWNER__",
        names.ownerRole,
      )
      .replaceAll(
        "__FACTORY_APP__",
        names.appRole,
      );

    if (
      /\bfoliar_fertilizer(?:_owner|_app)?\b/i.test(sql) ||
      /__FACTORY_[A-Z_]+__/.test(sql)
    ) {
      throw new Error(
        `UNSAFE_MIGRATION_REFERENCE: ${entry.file}`,
      );
    }

    prepared.push({
      file: entry.file,
      sql,
    });
  }

  return prepared;
}
