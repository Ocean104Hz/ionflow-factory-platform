import assert from "node:assert/strict";
import { test } from "node:test";
import { createMembershipGuards } from "../src/server/factories/membership.ts";
import { FactoryAuthError } from "../src/server/auth/auth-service.ts";

const factory = crypto.randomUUID();

test("a missing session is denied before selector or database access", async () => {
  const guards = createMembershipGuards(async () => null);
  await assert.rejects(guards.requireFactoryAccess(factory), { status: 401 });
  await assert.rejects(guards.listAuthorizedFactories(), { status: 401 });
});

test("invalid session never resolves a scoped role", async () => {
  const guards = createMembershipGuards(async () => { throw new FactoryAuthError("INVALID_CREDENTIALS", 401); });
  await assert.rejects(guards.requireScopedFactoryRole(factory, "factory_admin"), { status: 401 });
});

test("identity failure is closed and does not expose provider details", async () => {
  const guards = createMembershipGuards(async () => { throw new Error("private provider details"); });
  await assert.rejects(guards.requireScopedFactoryModule(factory, "pr"), { status: 503, message: "AUTH_UNAVAILABLE" });
});

test("only a UUID resource selector can reach the repository", async () => {
  const guards = createMembershipGuards(async () => ({ id: "9007199254740993", firebaseUid: "test" }));
  for (const selector of [null, undefined, "", "not-a-uuid", 1, { factoryId: factory, roles: ["factory_admin"] }]) {
    await assert.rejects(guards.requireFactoryAccess(selector), { status: 403 });
  }
});
