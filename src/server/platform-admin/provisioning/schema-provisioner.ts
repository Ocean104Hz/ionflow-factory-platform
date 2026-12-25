
import "server-only";

import {
  buildFactoryDatabaseNames,
  type FactoryDatabaseNames,
} from "./factory-naming.ts";

export type FactorySchemaPlan = {
  factoryId: string;
  names: FactoryDatabaseNames;
  statements: readonly string[];
};

function quoteIdentifier(value: string): string {
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(value)) {
    throw new Error("INVALID_DATABASE_IDENTIFIER");
  }

  return `"${value}"`;
}

export function buildFactorySchemaPlan(
  factoryId: string,
): FactorySchemaPlan {
  const names = buildFactoryDatabaseNames(factoryId);

  const schema = quoteIdentifier(names.schemaName);
  const owner = quoteIdentifier(names.ownerRole);
  const app = quoteIdentifier(names.appRole);

  const statements = [
    `
      CREATE ROLE ${owner}
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS
    `,
    `
      CREATE ROLE ${app}
      NOLOGIN
      NOSUPERUSER
      NOCREATEDB
      NOCREATEROLE
      NOINHERIT
      NOREPLICATION
      NOBYPASSRLS
    `,
    `
      CREATE SCHEMA ${schema}
      AUTHORIZATION ${owner}
    `,
    `
      REVOKE ALL ON SCHEMA ${schema}
      FROM PUBLIC
    `,
    `
      GRANT USAGE ON SCHEMA ${schema}
      TO ${app}
    `,
    `
      ALTER DEFAULT PRIVILEGES
      FOR ROLE ${owner}
      REVOKE EXECUTE ON FUNCTIONS
      FROM PUBLIC
    `,
  ];

  return {
    factoryId: factoryId.trim().toLowerCase(),
    names,
    statements: statements.map(
      (statement) => statement.trim(),
    ),
  };
}
