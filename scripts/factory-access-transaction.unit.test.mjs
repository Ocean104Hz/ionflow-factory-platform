import assert from "node:assert/strict";
import test from "node:test";

import {
  findFactoryUserByUid,
  listAccessAdministration,
  findAccessUserUid,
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

const userRow = {
  id: "user-1",
  firebase_uid: "firebase-1",
  email: "test@example.com",
  display_name: "Test User",
  is_active: true,
  roles: ["factory_admin"],
  modules: ["dashboard"],
};

async function withMockPool(options, work) {
  const previousEnv = {};

  for (const key of Object.keys(validEnv)) {
    previousEnv[key] = process.env[key];
  }

  const previousPool = globalThis.foliarAccessPool;
  const previousConfig =
    globalThis.foliarAccessPoolConfig;

  Object.assign(process.env, validEnv);

  const calls = [];
  const releases = [];

  const client = {
    async query(sql, values = []) {
      calls.push({ sql, values });

      if (sql === "ROLLBACK" && options.failRollback) {
        throw new Error("Mock rollback failure");
      }

      if (sql === "COMMIT" && options.failCommit) {
        throw new Error("Mock commit failure");
      }

      if (sql.includes("AS valid")) {
        return {
          rows: [{ valid: options.valid !== false }],
          rowCount: 1,
        };
      }

      if (
        options.failQuery &&
        sql.includes("FROM foliar_fertilizer.app_users")
      ) {
        throw new Error("Mock query failure");
      }

      if (sql.includes("WHERE u.firebase_uid=$1")) {
        return {
          rows: [
            {
              ...userRow,
              is_active: options.active !== false,
            },
          ],
          rowCount: 1,
        };
      }

      if (sql.startsWith("SELECT firebase_uid")) {
        return {
          rows: [{ firebase_uid: "firebase-1" }],
          rowCount: 1,
        };
      }

      return {
        rows: [],
        rowCount: 0,
      };
    },

    release(destroy = false) {
      releases.push(destroy);
    },
  };

  const pool = {
    async connect() {
      if (options.failConnect) {
        throw new Error("Mock connection failure");
      }

      return client;
    },
  };

  try {
    const { readDatabaseConfig } = await import(
      "../src/server/database/config.ts"
    );

    globalThis.foliarAccessPool = pool;

    globalThis.foliarAccessPoolConfig =
      readDatabaseConfig();

    await work({ calls, releases });
  } finally {
    if (previousPool === undefined) {
      delete globalThis.foliarAccessPool;
    } else {
      globalThis.foliarAccessPool = previousPool;
    }

    if (previousConfig === undefined) {
      delete globalThis.foliarAccessPoolConfig;
    } else {
      globalThis.foliarAccessPoolConfig =
        previousConfig;
    }

    for (const key of Object.keys(validEnv)) {
      if (previousEnv[key] === undefined) {
        delete process.env[key];
      } else {
        process.env[key] = previousEnv[key];
      }
    }
  }
}

function isUnavailable(error) {
  return (
    error.code === "AUTH_UNAVAILABLE" &&
    error.status === 503
  );
}

test("find user uses a verified read-only transaction", async () => {
  await withMockPool({}, async ({ calls, releases }) => {
    const result =
      await findFactoryUserByUid("firebase-1");

    assert.equal(result.firebaseUid, "firebase-1");

    assert.equal(calls[0].sql, "BEGIN READ ONLY");

    assert.equal(
      calls[1].sql,
      "SET LOCAL search_path TO pg_catalog",
    );

    assert.match(calls[2].sql, /AS valid/);

    assert.deepEqual(calls[2].values, [
      "production",
      "foliar_fertilizer_app",
      "foliar_fertilizer",
      "on",
    ]);

    assert.match(
      calls[3].sql,
      /FROM foliar_fertilizer\.app_users/,
    );

    assert.equal(calls.at(-1).sql, "COMMIT");
    assert.deepEqual(releases, [false]);
  });
});

test("login uses a verified read-write transaction", async () => {
  await withMockPool({}, async ({ calls, releases }) => {
    const result = await findFactoryUserByUid(
      "firebase-1",
      {
        email: "NEW@example.com",
        name: "Updated User",
      },
    );

    assert.equal(result.email, "new@example.com");

    assert.equal(calls[0].sql, "BEGIN READ WRITE");

    assert.match(calls[2].sql, /AS valid/);
    assert.equal(calls[2].values[3], "off");

    const update = calls.find((call) =>
      call.sql.includes(
        "UPDATE foliar_fertilizer.app_users",
      ),
    );

    assert.ok(update);

    assert.deepEqual(update.values, [
      "user-1",
      "new@example.com",
      "Updated User",
    ]);

    assert.equal(calls.at(-1).sql, "COMMIT");
    assert.deepEqual(releases, [false]);
  });
});

test("list access administration uses read-only transaction", async () => {
  await withMockPool({}, async ({ calls }) => {
    const result = await listAccessAdministration();

    assert.deepEqual(result, {
      users: [],
      roles: [],
      modules: [],
    });

    assert.equal(calls[0].sql, "BEGIN READ ONLY");
    assert.match(calls[2].sql, /AS valid/);
    assert.equal(calls.length, 7);
    assert.equal(calls.at(-1).sql, "COMMIT");
  });
});

test("find access user UID uses read-only transaction", async () => {
  await withMockPool({}, async ({ calls }) => {
    const result = await findAccessUserUid("user-1");

    assert.equal(result, "firebase-1");

    assert.equal(calls[0].sql, "BEGIN READ ONLY");
    assert.match(calls[2].sql, /AS valid/);

    assert.deepEqual(calls[3].values, ["user-1"]);

    assert.equal(calls.at(-1).sql, "COMMIT");
  });
});

test("rejects database verification failure before user query", async () => {
  await withMockPool(
    { valid: false },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => findFactoryUserByUid("firebase-1"),
        isUnavailable,
      );

      assert.equal(calls.length, 4);
      assert.match(calls[2].sql, /AS valid/);
      assert.equal(calls.at(-1).sql, "ROLLBACK");
      assert.deepEqual(releases, [false]);
    },
  );
});

test("rolls back when user query fails", async () => {
  await withMockPool(
    { failQuery: true },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => findFactoryUserByUid("firebase-1"),
        isUnavailable,
      );

      assert.equal(calls.at(-1).sql, "ROLLBACK");

      assert.equal(
        calls.some((call) => call.sql === "COMMIT"),
        false,
      );

      assert.deepEqual(releases, [false]);
    },
  );
});

test("destroys connection when rollback fails", async () => {
  await withMockPool(
    {
      failQuery: true,
      failRollback: true,
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => findFactoryUserByUid("firebase-1"),
        isUnavailable,
      );

      assert.equal(calls.at(-1).sql, "ROLLBACK");
      assert.deepEqual(releases, [true]);
    },
  );
});

test("handles database connection failure", async () => {
  await withMockPool(
    { failConnect: true },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => findFactoryUserByUid("firebase-1"),
        isUnavailable,
      );

      assert.equal(calls.length, 0);
      assert.equal(releases.length, 0);
    },
  );
});

test("rejects a failed commit", async () => {
  await withMockPool(
    { failCommit: true },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => findFactoryUserByUid("firebase-1"),
        isUnavailable,
      );

      assert.equal(calls.at(-2).sql, "COMMIT");
      assert.equal(calls.at(-1).sql, "ROLLBACK");
      assert.deepEqual(releases, [false]);
    },
  );
});

test("inactive user cannot update login information", async () => {
  await withMockPool(
    { active: false },
    async ({ calls }) => {
      const result = await findFactoryUserByUid(
        "firebase-1",
        { email: "test@example.com" },
      );

      assert.equal(result, null);

      assert.equal(
        calls.some((call) =>
          call.sql.includes(
            "UPDATE foliar_fertilizer.app_users",
          ),
        ),
        false,
      );

      assert.equal(calls.at(-1).sql, "COMMIT");
    },
  );
});