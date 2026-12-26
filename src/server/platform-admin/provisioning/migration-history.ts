import "server-only";

import { createHash } from "node:crypto";
import type { PoolClient } from "pg";
import { buildFactoryDatabaseNames } from "./factory-naming.ts";

function historyTable(factoryId: string): string {
  const { schemaName } = buildFactoryDatabaseNames(factoryId);

  return `"${schemaName}"."_platform_migrations"`;
}

export function migrationChecksum(sql: string): string {
  return createHash("sha256").update(sql, "utf8").digest("hex");
}

export async function createMigrationHistory(
  client: PoolClient,
  factoryId: string,
): Promise<void> {
  const table = historyTable(factoryId);
  const { appRole } = buildFactoryDatabaseNames(factoryId);

  await client.query(`
    CREATE TABLE ${table} (
      filename text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);
  await client.query(`REVOKE ALL ON TABLE ${table} FROM PUBLIC, "${appRole}"`);
}

export async function isMigrationApplied(
  client: PoolClient,
  factoryId: string,
  filename: string,
  checksum: string,
): Promise<boolean> {
  const table = historyTable(factoryId);

  const { rows } = await client.query<{
    checksum: string;
  }>(
    `SELECT checksum
     FROM ${table}
     WHERE filename = $1`,
    [filename],
  );

  if (rows.length === 0) {
    return false;
  }

  if (rows[0].checksum !== checksum) {
    throw new Error(`APPLIED_MIGRATION_CHECKSUM_MISMATCH: ${filename}`);
  }

  return true;
}

export async function recordAppliedMigration(
  client: PoolClient,
  factoryId: string,
  filename: string,
  checksum: string,
): Promise<void> {
  const table = historyTable(factoryId);

  await client.query(
    `INSERT INTO ${table} (
      filename,
      checksum
    ) VALUES ($1, $2)`,
    [filename, checksum],
  );
}
