import test from "node:test";
import assert from "node:assert/strict";
import { readinessChecks, requireFactoryActivation } from "../src/server/factories/activation.ts";
import { createFactoryTransactions } from "../src/server/database/factory-transaction.ts";

test("activation is closed without evidence, including inherited or non-boolean flags", () => {
  const ready = Object.fromEntries(readinessChecks.map(key => [key,true]));
  assert.throws(() => requireFactoryActivation(), { status: 403 });
  assert.throws(() => requireFactoryActivation(Object.create(ready)), { status: 403 });
  for (const key of readinessChecks) {
    for (const value of [undefined,false,"true"]) {
      assert.throws(() => requireFactoryActivation({ ...ready, [key]: value }), { status: 403 });
    }
  }
});

test("missing or forged context is refused before a database checkout", async () => {
  const service = createFactoryTransactions(async () => assert.fail("unexpected session lookup"));
  for (const input of [undefined,null,{}, {factoryId:crypto.randomUUID(),companyId:crypto.randomUUID(),userId:"1"}]) {
    await assert.rejects(service.withFactoryRead(input, assert.fail), { status: 403 });
    await assert.rejects(service.withFactoryWrite(input, assert.fail), { status: 403 });
  }
});
