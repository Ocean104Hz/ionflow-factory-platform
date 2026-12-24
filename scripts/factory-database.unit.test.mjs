import test from "node:test";
import assert from "node:assert/strict";

import {
  createDevelopmentDatabase,
  getDevelopmentDatabase,
  closeDevelopmentDatabase,
} from "../src/server/database/database.ts";

const config = {
  host: "127.0.0.1",
  port: 5433,
  database: "production",
  schema: "foliar_fertilizer",
  user: "foliar_fertilizer_app",
  password: "unit-test-only",
  max: 5,
  connectionTimeoutMillis: 5000,
  idleTimeoutMillis: 10000,
  statementTimeoutMillis: 5000,
};

function setup(options = {}) {
  const calls = [];
  const releases = [];

  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });

      if (sql.includes("AS valid")) {
        return {
          rows: [{ valid: options.valid !== false }],
        };
      }

      if (sql === options.failSql) {
        throw new Error("Mock query failure");
      }

      if (sql === "ROLLBACK" && options.failRollback) {
        throw new Error("Mock rollback failure");
      }

      return { rows: [{ value: 1 }] };
    },

    release(destroy = false) {
      releases.push(destroy);
    },
  };

  const db = createDevelopmentDatabase(config, () => ({
    async connect() {
      if (options.failConnect) {
        throw new Error("Mock connection failure");
      }

      return client;
    },

    async end() { },

    on() { },
  }));

  return { db, calls, releases };
}

test("readOnly keeps the original transaction behavior", async () => {
  const { db, calls, releases } = setup();

  await db.query("SELECT 1");

  assert.equal(calls[0].sql, "BEGIN READ ONLY");
  assert.equal(calls.at(-1).sql, "COMMIT");
  assert.deepEqual(releases, [false]);
});

test("write verifies the database before executing queries", async () => {
  const { db, calls, releases } = setup();

  const result = await db.write(async (tx) => {
    return tx.query("SELECT $1 AS value", [1]);
  });

  assert.equal(calls[0].sql, "BEGIN READ WRITE");
  assert.ok(calls[2].sql.includes("AS valid"));
  assert.deepEqual(calls[2].values, [
    "production",
    "foliar_fertilizer_app",
    "foliar_fertilizer",
    "off",
  ]);

  assert.deepEqual(calls[3].values, [1]);
  assert.equal(calls.at(-1).sql, "COMMIT");
  assert.deepEqual(result, [{ value: 1 }]);
  assert.deepEqual(releases, [false]);
});

test("write rejects an invalid database or runtime role", async () => {
  const { db, calls } = setup({ valid: false });

  let executed = false;

  await assert.rejects(
    db.write(async () => {
      executed = true;
    }),
    { code: "DB_VERIFICATION_FAILED" },
  );

  assert.equal(executed, false);
  assert.equal(calls.at(-1).sql, "ROLLBACK");
});

test("write rolls back when the operation fails", async () => {
  const { db, calls, releases } = setup();

  await assert.rejects(
    db.write(async () => {
      throw new Error("Operation failed");
    }),
    /Operation failed/,
  );

  assert.equal(calls.at(-1).sql, "ROLLBACK");
  assert.deepEqual(releases, [false]);
});

test("write rolls back when a query fails", async () => {
  const { db, calls } = setup({
    failSql: "SELECT 1",
  });

  await assert.rejects(
    db.write((tx) => tx.query("SELECT 1")),
    /Mock query failure/,
  );

  assert.equal(calls.at(-1).sql, "ROLLBACK");
});

test("write destroys the connection if rollback fails", async () => {
  const { db, releases } = setup({
    failRollback: true,
  });

  await assert.rejects(
    db.write(async () => {
      throw new Error("Operation failed");
    }),
  );

  assert.deepEqual(releases, [true]);
});

test("write reports a failed commit", async () => {
  const { db, calls } = setup({
    failSql: "COMMIT",
  });

  await assert.rejects(
    db.write((tx) => tx.query("SELECT 1")),
    { code: "DB_TRANSACTION_FAILED" },
  );

  assert.equal(calls.at(-1).sql, "ROLLBACK");
});

test("write rejects queries after the transaction ends", async () => {
  const { db } = setup();

  const queries = await db.write(async (tx) => tx);

  await assert.rejects(
    queries.query("SELECT 1"),
    { code: "DB_QUERY_FAILED" },
  );
});

test("write handles connection failure", async () => {
  const { db } = setup({ failConnect: true });

  await assert.rejects(
    db.write(async () => undefined),
    { code: "DB_UNAVAILABLE" },
  );
});


test("readOnly uses the configured factory schema", async () => {
  const { db, calls } = setup();

  await db.query("SELECT 1");

  assert.equal(
    calls[2].sql,
    `SET LOCAL search_path TO pg_catalog, "${config.schema}"`,
  );
});

test("write keeps the restricted search path", async () => {
  const { db, calls } = setup();

  await db.write((tx) => tx.query("SELECT 1"));

  assert.equal(
    calls[1].sql,
    "SET LOCAL search_path TO pg_catalog",
  );
});

test("database rejects an unauthorized factory schema", () => {
  assert.throws(
    () =>
      createDevelopmentDatabase(
        {
          ...config,
          schema: "unauthorized_factory",
        },
        () => {
          assert.fail("Pool must not be created");
        },
      ),
    { code: "DB_CONFIG_INVALID" },
  );
});

test("database rejects an incorrect runtime role", () => {
  assert.throws(
    () =>
      createDevelopmentDatabase(
        {
          ...config,
          user: "foliar_fertilizer_owner",
        },
        () => {
          assert.fail("Pool must not be created");
        },
      ),
    { code: "DB_CONFIG_INVALID" },
  );
});


test("readOnly verifies the database before executing queries", async () => {
  const { db, calls, releases } = setup();

  const result = await db.query("SELECT $1 AS value", [1]);

  assert.equal(calls[0].sql, "BEGIN READ ONLY");
  assert.ok(calls[1].sql.includes("AS valid"));

  assert.deepEqual(calls[1].values, [
    "production",
    "foliar_fertilizer_app",
    "foliar_fertilizer",
    "on",
  ]);

  assert.equal(
    calls[2].sql,
    `SET LOCAL search_path TO pg_catalog, "${config.schema}"`,
  );

  assert.equal(calls[3].sql, "SELECT $1 AS value");
  assert.deepEqual(calls[3].values, [1]);
  assert.equal(calls.at(-1).sql, "COMMIT");
  assert.deepEqual(result, [{ value: 1 }]);
  assert.deepEqual(releases, [false]);
});

test("readOnly rejects an invalid database or runtime role", async () => {
  const { db, calls, releases } = setup({
    valid: false,
  });

  let executed = false;

  await assert.rejects(
    db.readOnly(async () => {
      executed = true;
    }),
    { code: "DB_VERIFICATION_FAILED" },
  );

  assert.equal(executed, false);
  assert.equal(calls.length, 3);
  assert.equal(calls.at(-1).sql, "ROLLBACK");
  assert.deepEqual(releases, [false]);
});

test("readOnly destroys the connection if rollback fails", async () => {
  const { db, releases } = setup({
    valid: false,
    failRollback: true,
  });

  await assert.rejects(
    db.query("SELECT 1"),
    { code: "DB_VERIFICATION_FAILED" },
  );

  assert.deepEqual(releases, [true]);
});

test("readOnly rejects queries after the transaction ends", async () => {
  const { db } = setup();

  const queries = await db.readOnly(async (tx) => tx);

  await assert.rejects(
    queries.query("SELECT 1"),
    { code: "DB_QUERY_FAILED" },
  );
});

test("readOnly handles connection failure", async () => {
  const { db } = setup({
    failConnect: true,
  });

  await assert.rejects(
    db.query("SELECT 1"),
    { code: "DB_UNAVAILABLE" },
  );
});


const poolTestEnv = {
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

async function withPoolTestEnv(work) {
  const previousEnv = Object.fromEntries(
    Object.keys(poolTestEnv).map((key) => [
      key,
      process.env[key],
    ]),
  );

  try {
    await closeDevelopmentDatabase();

    Object.assign(process.env, poolTestEnv);

    await work();
  } finally {
    try {
      await closeDevelopmentDatabase();
    } finally {
      for (const [key, value] of Object.entries(previousEnv)) {
        if (value === undefined) {
          delete process.env[key];
        } else {
          process.env[key] = value;
        }
      }
    }
  }
}

test("pool reuses the database for unchanged configuration", async () => {
  await withPoolTestEnv(async () => {
    const first = getDevelopmentDatabase();
    const second = getDevelopmentDatabase();

    assert.strictEqual(first, second);
  });
});

test("pool rejects an unauthorized schema", async () => {
  await withPoolTestEnv(async () => {
    getDevelopmentDatabase();

    process.env.FACTORY_DB_SCHEMA = "another_factory";

    assert.throws(
      () => getDevelopmentDatabase(),
      { code: "DB_CONFIG_INVALID" },
    );
  });
});

test("pool rejects an unauthorized runtime role", async () => {
  await withPoolTestEnv(async () => {
    getDevelopmentDatabase();

    process.env.FACTORY_DB_USER = "foliar_fertilizer_owner";

    assert.throws(
      () => getDevelopmentDatabase(),
      { code: "DB_CONFIG_INVALID" },
    );
  });
});

test("pool rejects changed database credentials", async () => {
  await withPoolTestEnv(async () => {
    const first = getDevelopmentDatabase();

    process.env.FACTORY_DB_PASSWORD = "changed-test-password";

    assert.throws(
      () => getDevelopmentDatabase(),
      { code: "DB_CONFIG_INVALID" },
    );

    process.env.FACTORY_DB_PASSWORD = poolTestEnv.FACTORY_DB_PASSWORD;

    assert.strictEqual(getDevelopmentDatabase(), first);
  });
});

test("pool rejects changed pool settings", async () => {
  await withPoolTestEnv(async () => {
    const first = getDevelopmentDatabase();

    process.env.FACTORY_DB_POOL_MAX = "6";

    assert.throws(
      () => getDevelopmentDatabase(),
      { code: "DB_CONFIG_INVALID" },
    );

    process.env.FACTORY_DB_POOL_MAX = "5";

    assert.strictEqual(getDevelopmentDatabase(), first);
  });
});

test("closing the database clears the cached pool and configuration", async () => {
  await withPoolTestEnv(async () => {
    const first = getDevelopmentDatabase();

    await closeDevelopmentDatabase();

    process.env.FACTORY_DB_POOL_MAX = "6";

    const second = getDevelopmentDatabase();

    assert.notStrictEqual(first, second);
    assert.strictEqual(getDevelopmentDatabase(), second);
  });
});

