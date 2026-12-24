
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  readDatabaseConfig,
} from "../src/server/database/config.ts";

import {
  FACTORY_DATABASE_TARGETS,
  findFactoryDatabaseTarget,
} from "../src/server/database/factory-targets.ts";

const validEnv = {
  NODE_ENV: "development",
  FACTORY_DB_ENABLED: "true",
  FACTORY_DB_HOST: "127.0.0.1",
  FACTORY_DB_PORT: "5433",
  FACTORY_DB_NAME: "production",
  FACTORY_DB_SCHEMA: "foliar_fertilizer",
  FACTORY_DB_USER: "foliar_fertilizer_app",
  FACTORY_DB_PASSWORD: "test-password",
  FACTORY_DB_INSTANCE_CONNECTION_NAME:
    "ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
};

test("accepts the approved Nan development target", () => {
  const config = readDatabaseConfig(validEnv);

  assert.equal(config.database, "production");
  assert.equal(config.schema, "foliar_fertilizer");
  assert.equal(config.user, "foliar_fertilizer_app");
  assert.equal(config.host, "127.0.0.1");
  assert.equal(config.port, 5433);
});

test("accepts the approved Nan production target", () => {
  const config = readDatabaseConfig({
    ...validEnv,
    NODE_ENV: "production",
  });

  assert.equal(
    config.host,
    "/cloudsql/ionflow-data-prod:asia-southeast3:ionflow-central-postgres",
  );

  assert.equal(config.port, 5432);
});

const invalidCases = [
  [
    "rejects an unauthorized database",
    { FACTORY_DB_NAME: "another_database" },
  ],
  [
    "rejects an unauthorized schema",
    { FACTORY_DB_SCHEMA: "another_factory" },
  ],
  [
    "rejects an invalid schema identifier",
    { FACTORY_DB_SCHEMA: 'invalid"; DROP TABLE test;' },
  ],
  [
    "rejects the owner role as runtime user",
    { FACTORY_DB_USER: "foliar_fertilizer_owner" },
  ],
  [
    "rejects an unauthorized host",
    { FACTORY_DB_HOST: "192.168.1.100" },
  ],
  [
    "rejects an unauthorized local port",
    { FACTORY_DB_PORT: "5432" },
  ],
  [
    "rejects an empty password",
    { FACTORY_DB_PASSWORD: "" },
  ],
  [
    "rejects a password containing a null character",
    { FACTORY_DB_PASSWORD: "invalid\0password" },
  ],
  [
    "rejects an unauthorized Cloud SQL instance",
    {
      NODE_ENV: "production",
      FACTORY_DB_INSTANCE_CONNECTION_NAME:
        "another-project:asia-southeast3:another-instance",
    },
  ],
];

for (const [name, overrides] of invalidCases) {
  test(name, () => {
    assert.throws(
      () =>
        readDatabaseConfig({
          ...validEnv,
          ...overrides,
        }),
      { code: "DB_CONFIG_INVALID" },
    );
  });
}

test("rejects a disabled database configuration", () => {
  assert.throws(
    () =>
      readDatabaseConfig({
        ...validEnv,
        FACTORY_DB_ENABLED: "false",
      }),
    { code: "DB_DISABLED" },
  );
});


test("factory target accepts a unique configuration", () => {
  const target = findFactoryDatabaseTarget(
    "production",
    "foliar_fertilizer",
  );

  assert.ok(target);
  assert.equal(target.appUser, "foliar_fertilizer_app");
});

test("factory target rejects an unknown configuration", () => {
  const target = findFactoryDatabaseTarget(
    "production",
    "unknown_factory",
  );

  assert.equal(target, undefined);
});

test("factory target rejects duplicate configurations", () => {
  const original = FACTORY_DATABASE_TARGETS[0];

  const duplicateTargets = [
    original,
    { ...original },
  ];

  const target = findFactoryDatabaseTarget(
    original.database,
    original.schema,
    duplicateTargets,
  );

  assert.equal(target, undefined);
});

test("factory target rejects conflicting duplicate configurations", () => {
  const original = FACTORY_DATABASE_TARGETS[0];

  const conflictingTargets = [
    original,
    {
      ...original,
      appUser: "another_factory_app",
    },
  ];

  const target = findFactoryDatabaseTarget(
    original.database,
    original.schema,
    conflictingTargets,
  );

  assert.equal(target, undefined);
});
