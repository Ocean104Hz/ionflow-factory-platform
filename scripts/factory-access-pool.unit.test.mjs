import assert from "node:assert/strict";
import test from "node:test";

import {
  getFactoryDatabasePool,
} from "../src/server/auth/access-repository.ts";

const validEnv = {
  NODE_ENV: "development",
  FACTORY_DB_ENABLED: "true",
  FACTORY_DB_HOST: "127.0.0.1",
  FACTORY_DB_PORT: "5433",
  FACTORY_DB_NAME: "production",
  FACTORY_DB_SCHEMA: "foliar_fertilizer",
  FACTORY_DB_USER: "foliar_fertilizer_app",
  FACTORY_DB_PASSWORD: "unit-test-only",
  FACTORY_DB_POOL_MAX: "5",
  FACTORY_DB_CONNECT_TIMEOUT_MS: "5000",
  FACTORY_DB_IDLE_TIMEOUT_MS: "10000",
  FACTORY_DB_STATEMENT_TIMEOUT_MS: "5000",
};

async function resetPool() {
  const pool = globalThis.foliarAccessPool;

  delete globalThis.foliarAccessPool;
  delete globalThis.foliarAccessPoolConfig;

  if (pool) {
    await pool.end();
  }
}

async function withTestEnv(work) {
  const previous = {};

  for (const key of Object.keys(validEnv)) {
    previous[key] = process.env[key];
  }

  await resetPool();

  Object.assign(process.env, validEnv);

  try {
    await work();
  } finally {
    try {
      await resetPool();
    } finally {
      for (const key of Object.keys(validEnv)) {
        if (previous[key] === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = previous[key];
        }
      }
    }
  }
}

function assertUnavailable() {
  assert.throws(
    () => getFactoryDatabasePool(),
    (error) =>
      error.code === "AUTH_UNAVAILABLE" &&
      error.status === 503,
  );
}

test("reuses pool when configuration is unchanged", async () => {
  await withTestEnv(() => {
    const first = getFactoryDatabasePool();
    const second = getFactoryDatabasePool();

    assert.equal(first, second);
  });
});

test("rejects unauthorized schema before pool creation", async () => {
  await withTestEnv(() => {
    process.env.FACTORY_DB_SCHEMA = "another_factory";

    assertUnavailable();

    assert.equal(
      globalThis.foliarAccessPool,
      undefined,
    );
  });
});

test("rejects schema changes after pool creation", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    process.env.FACTORY_DB_SCHEMA = "another_factory";

    assertUnavailable();
  });
});

test("rejects unauthorized runtime role", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    process.env.FACTORY_DB_USER =
      "foliar_fertilizer_owner";

    assertUnavailable();
  });
});

test("rejects password changes after pool creation", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    process.env.FACTORY_DB_PASSWORD =
      "changed-test-password";

    assertUnavailable();
  });
});

test("rejects pool size changes after pool creation", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    process.env.FACTORY_DB_POOL_MAX = "6";

    assertUnavailable();
  });
});

test("rejects cached pool without verified configuration", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    delete globalThis.foliarAccessPoolConfig;

    assertUnavailable();
  });
});

test("rejects access when database is disabled", async () => {
  await withTestEnv(() => {
    getFactoryDatabasePool();

    process.env.FACTORY_DB_ENABLED = "false";

    assertUnavailable();
  });
});