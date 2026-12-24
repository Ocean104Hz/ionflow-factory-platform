import assert from "node:assert/strict";
import test from "node:test";

import {
  saveAccessUser,
  saveAccessRole,
} from "../src/server/auth/access-repository.ts";

import {
  readDatabaseConfig,
} from "../src/server/database/config.ts";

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

const userInput = {
  firebaseUid: "firebase-1",
  email: "test@example.com",
  displayName: "Test User",
  active: true,
  roleIds: ["admin-role"],
};

const roleInput = {
  code: "warehouse_user",
  name: "Warehouse User",
  active: true,
  moduleKeys: ["dashboard"],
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

      const text = sql.replace(/\s+/g, " ").trim();

      if (text.includes("AS valid")) {
        return {
          rows: [{ valid: options.valid !== false }],
          rowCount: 1,
        };
      }

      if (
        options.failSql &&
        text.includes(options.failSql)
      ) {
        throw new Error("Mock SQL failure");
      }

      if (
        text === "ROLLBACK" &&
        options.failRollback
      ) {
        throw new Error("Mock rollback failure");
      }

      if (
        text.startsWith(
          "INSERT INTO foliar_fertilizer.app_users(",
        )
      ) {
        return {
          rows: [{ id: "user-1" }],
          rowCount: 1,
        };
      }

      if (
        text.startsWith(
          "SELECT id::text FROM foliar_fertilizer.app_roles",
        )
      ) {
        return {
          rows: options.invalidRoles
            ? []
            : values[0].map((id) => ({ id })),
          rowCount: options.invalidRoles
            ? 0
            : values[0].length,
        };
      }

      if (
        text.startsWith(
          "SELECT r.id::text FROM foliar_fertilizer.app_roles",
        )
      ) {
        return {
          rows: [{ id: "admin-role" }],
          rowCount: 1,
        };
      }

      if (text.includes("count(DISTINCT u.id)")) {
        return {
          rows: [
            { count: options.remainingAdmins ?? 1 },
          ],
          rowCount: 1,
        };
      }

      if (
        text.startsWith(
          "SELECT 1 FROM foliar_fertilizer.app_user_roles",
        )
      ) {
        return {
          rows: options.wasAdmin ? [{}] : [],
          rowCount: options.wasAdmin ? 1 : 0,
        };
      }

      if (
        text.startsWith(
          "SELECT module_key FROM foliar_fertilizer.app_modules",
        )
      ) {
        return {
          rows: options.invalidModules
            ? []
            : values[0].map((module_key) => ({
                module_key,
              })),
          rowCount: options.invalidModules
            ? 0
            : values[0].length,
        };
      }

      if (
        text.startsWith(
          "UPDATE foliar_fertilizer.app_roles",
        ) ||
        text.startsWith(
          "INSERT INTO foliar_fertilizer.app_roles(",
        )
      ) {
        return {
          rows: options.systemRole
            ? []
            : [{ id: "role-1" }],
          rowCount: options.systemRole ? 0 : 1,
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

  try {
    globalThis.foliarAccessPool = {
      async connect() {
        return client;
      },
    };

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

function hasSql(calls, text) {
  return calls.some((call) =>
    call.sql.includes(text),
  );
}

function assertVerified(calls) {
  assert.equal(
    calls[0].sql,
    "BEGIN ISOLATION LEVEL READ COMMITTED READ WRITE",
  );

  assert.equal(
    calls[1].sql,
    "SET LOCAL search_path TO pg_catalog",
  );

  assert.match(calls[2].sql, /AS valid/);

  assert.deepEqual(calls[2].values, [
    "production",
    "foliar_fertilizer_app",
    "foliar_fertilizer",
    "off",
  ]);

  assert.equal(
    calls[3].sql,
    "SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtext($1::text), pg_catalog.hashtext($2::text))",
  );

  assert.deepEqual(calls[3].values, [
    "foliar_fertilizer",
    "factory-access-management",
  ]);

  assert.equal(
    calls.filter((call) =>
      call.sql.startsWith("BEGIN"),
    ).length,
    1,
  );
}

function assertRollback(calls) {
  assert.equal(calls.at(-1).sql, "ROLLBACK");

  assert.equal(
    calls.some((call) => call.sql.trim() === "COMMIT"),
    false,
  );
}

function authError(code, status) {
  return (error) =>
    error.code === code &&
    error.status === status;
}

test("save user uses verified write transaction", async () => {
  await withMockPool({}, async ({ calls, releases }) => {
    await saveAccessUser(userInput);

    assertVerified(calls);

    assert.ok(
      hasSql(calls, "INSERT INTO foliar_fertilizer.app_users"),
    );

    assert.ok(
      hasSql(calls, "DELETE FROM foliar_fertilizer.app_user_roles"),
    );

    assert.ok(
      hasSql(calls, "INSERT INTO foliar_fertilizer.app_user_roles"),
    );

    assert.equal(calls.at(-1).sql, "COMMIT");
    assert.deepEqual(releases, [false]);
  });
});

test("save user rejects invalid role IDs", async () => {
  await withMockPool(
    { invalidRoles: true },
    async ({ calls }) => {
      await assert.rejects(
        () => saveAccessUser(userInput),
        authError("INVALID_ROLE_IDS", 400),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(calls, "DELETE FROM foliar_fertilizer.app_user_roles"),
        false,
      );
    },
  );
});

test("cannot disable the last administrator", async () => {
  await withMockPool(
    {
      wasAdmin: true,
      remainingAdmins: 0,
    },
    async ({ calls }) => {
      await assert.rejects(
        () =>
          saveAccessUser({
            ...userInput,
            active: false,
          }),
        authError("ACCESS_DENIED", 403),
      );

      assertRollback(calls);
    },
  );
});

test("cannot remove role from the last administrator", async () => {
  await withMockPool(
    {
      wasAdmin: true,
      remainingAdmins: 0,
    },
    async ({ calls }) => {
      await assert.rejects(
        () =>
          saveAccessUser({
            ...userInput,
            roleIds: ["warehouse-role"],
          }),
        authError("ACCESS_DENIED", 403),
      );

      assertRollback(calls);
    },
  );
});

test("can disable administrator when another remains", async () => {
  await withMockPool(
    {
      wasAdmin: true,
      remainingAdmins: 1,
    },
    async ({ calls }) => {
      await saveAccessUser({
        ...userInput,
        active: false,
      });

      assert.equal(calls.at(-1).sql, "COMMIT");
    },
  );
});

test("save user rejects failed database verification", async () => {
  await withMockPool(
    { valid: false },
    async ({ calls }) => {
      await assert.rejects(
        () => saveAccessUser(userInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(calls, "INSERT INTO foliar_fertilizer.app_users"),
        false,
      );
    },
  );
});

test("save user rolls back when role assignment fails", async () => {
  await withMockPool(
    {
      failSql:
        "INSERT INTO foliar_fertilizer.app_user_roles",
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => saveAccessUser(userInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);
      assert.deepEqual(releases, [false]);
    },
  );
});

test("create role uses verified write transaction", async () => {
  await withMockPool({}, async ({ calls, releases }) => {
    await saveAccessRole(roleInput);

    assertVerified(calls);

    assert.ok(
      hasSql(calls, "INSERT INTO foliar_fertilizer.app_roles"),
    );

    assert.ok(
      hasSql(calls, "INSERT INTO foliar_fertilizer.app_role_modules"),
    );

    assert.equal(calls.at(-1).sql, "COMMIT");
    assert.deepEqual(releases, [false]);
  });
});

test("update role uses verified write transaction", async () => {
  await withMockPool({}, async ({ calls }) => {
    await saveAccessRole({
      ...roleInput,
      id: "role-1",
    });

    assertVerified(calls);

    assert.ok(
      hasSql(calls, "UPDATE foliar_fertilizer.app_roles"),
    );

    assert.ok(hasSql(calls, "NOT is_system"));

    assert.equal(calls.at(-1).sql, "COMMIT");
  });
});

test("cannot modify system role", async () => {
  await withMockPool(
    { systemRole: true },
    async ({ calls }) => {
      await assert.rejects(
        () =>
          saveAccessRole({
            ...roleInput,
            id: "system-role",
          }),
        authError("ACCESS_DENIED", 403),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(calls, "DELETE FROM foliar_fertilizer.app_role_modules"),
        false,
      );
    },
  );
});

test("save role rejects invalid modules", async () => {
  await withMockPool(
    { invalidModules: true },
    async ({ calls }) => {
      await assert.rejects(
        () => saveAccessRole(roleInput),
        authError("INVALID_REQUEST", 400),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(calls, "INSERT INTO foliar_fertilizer.app_roles"),
        false,
      );
    },
  );
});

test("save role rejects failed database verification", async () => {
  await withMockPool(
    { valid: false },
    async ({ calls }) => {
      await assert.rejects(
        () => saveAccessRole(roleInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(calls, "INSERT INTO foliar_fertilizer.app_roles"),
        false,
      );
    },
  );
});

test("save role rolls back when module assignment fails", async () => {
  await withMockPool(
    {
      failSql:
        "INSERT INTO foliar_fertilizer.app_role_modules",
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => saveAccessRole(roleInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);
      assert.deepEqual(releases, [false]);
    },
  );
});

test("destroys connection when write rollback fails", async () => {
  await withMockPool(
    {
      failSql:
        "INSERT INTO foliar_fertilizer.app_role_modules",
      failRollback: true,
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => saveAccessRole(roleInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);
      assert.deepEqual(releases, [true]);
    },
  );
});
test("save user rolls back when access lock fails", async () => {
  await withMockPool(
    {
      failSql: "pg_advisory_xact_lock",
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => saveAccessUser(userInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(
          calls,
          "INSERT INTO foliar_fertilizer.app_users",
        ),
        false,
      );

      assert.deepEqual(releases, [false]);
    },
  );
});

test("save role rolls back when access lock fails", async () => {
  await withMockPool(
    {
      failSql: "pg_advisory_xact_lock",
    },
    async ({ calls, releases }) => {
      await assert.rejects(
        () => saveAccessRole(roleInput),
        authError("AUTH_UNAVAILABLE", 503),
      );

      assertRollback(calls);

      assert.equal(
        hasSql(
          calls,
          "INSERT INTO foliar_fertilizer.app_roles",
        ),
        false,
      );

      assert.deepEqual(releases, [false]);
    },
  );
});