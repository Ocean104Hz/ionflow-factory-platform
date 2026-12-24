
import assert from "node:assert/strict";
import { test } from "node:test";

import {
  getFactoryDbConfig,
  quoteIdentifier,
} from "./factory-db-config.mjs";

const validEnv = {
  NODE_ENV: "development",
  FACTORY_DB_HOST: "127.0.0.1",
  FACTORY_DB_PORT: "5433",
  FACTORY_DB_NAME: "production",
  FACTORY_DB_SCHEMA: "foliar_fertilizer",
  FACTORY_DB_USER: "foliar_fertilizer_app",
  FACTORY_DB_OWNER: "foliar_fertilizer_owner",
  FACTORY_DB_PASSWORD: "test-app-password",
  FACTORY_DB_OWNER_PASSWORD: "test-owner-password",
};

test("accepts the approved application role", () => {
  const config = getFactoryDbConfig({ env: validEnv });

  assert.equal(config.schema, "foliar_fertilizer");
  assert.equal(config.connection.user, "foliar_fertilizer_app");
  assert.equal(config.connection.database, "production");
  assert.equal(config.connection.port, 5433);
});

test("accepts the approved owner role", () => {
  const config = getFactoryDbConfig({
    owner: true,
    env: validEnv,
  });

  assert.equal(config.connection.user, "foliar_fertilizer_owner");
  assert.equal(config.connection.password, "test-owner-password");
});

const invalidCases = [
  ["unauthorized database", { FACTORY_DB_NAME: "other_database" }],
  ["unauthorized schema", { FACTORY_DB_SCHEMA: "other_factory" }],
  ["invalid schema", { FACTORY_DB_SCHEMA: 'invalid";' }],
  ["unauthorized application role", { FACTORY_DB_USER: "postgres" }],
  ["unauthorized host", { FACTORY_DB_HOST: "192.168.1.100" }],
  ["unauthorized port", { FACTORY_DB_PORT: "5432" }],
  ["empty password", { FACTORY_DB_PASSWORD: "" }],
  ["invalid password", { FACTORY_DB_PASSWORD: "invalid\0password" }],
  ["production execution", { NODE_ENV: "production" }],
];

for (const [name, overrides] of invalidCases) {
  test(`rejects ${name}`, () => {
    assert.throws(() =>
      getFactoryDbConfig({
        env: {
          ...validEnv,
          ...overrides,
        },
      }),
    );
  });
}

test("rejects an unauthorized owner role", () => {
  assert.throws(
    () =>
      getFactoryDbConfig({
        owner: true,
        env: {
          ...validEnv,
          FACTORY_DB_OWNER: "postgres",
        },
      }),
    /Unauthorized factory owner role/,
  );
});

test("preserves password whitespace", () => {
  const password = " test-password ";

  const config = getFactoryDbConfig({
    env: {
      ...validEnv,
      FACTORY_DB_PASSWORD: password,
    },
  });

  assert.equal(config.connection.password, password);
});

test("quotes a valid SQL identifier", () => {
  assert.equal(
    quoteIdentifier("foliar_fertilizer"),
    '"foliar_fertilizer"',
  );
});

test("rejects an invalid SQL identifier", () => {
  assert.throws(() => quoteIdentifier('invalid";'));
});
