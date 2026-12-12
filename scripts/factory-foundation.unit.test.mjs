import assert from "node:assert/strict";
import { test } from "node:test";
import { factoryRegistry, normalizeRegistryCode } from "../src/server/factories/repository.ts";

const id = "1c9d2a37-25c4-457c-a6ae-86a5c68631f8";

for (const kind of ["company", "factory"]) {
  test(`${kind} code normalization and bound lookup`, async () => {
    const registry = factoryRegistry({
      async query(sql, values) {
        assert.match(sql, /WHERE code = \$1$/);
        assert.deepEqual(values, ["REG_10-X"]);
        assert.ok(!sql.includes("REG_10-X"));
        return { rows: [] };
      },
    });
    assert.equal(await registry[kind + "ByCode"]("  reg_10-x "), null);
  });
}

test("invalid selectors cannot reach SQL", async () => {
  let calls = 0;
  const registry = factoryRegistry({ query() { calls++; } });
  for (const bad of ["", " ", "a b", "' OR true --", "ß", null, 1]) {
    assert.throws(() => normalizeRegistryCode(bad), TypeError);
    assert.throws(() => registry.factoryByCode(bad), TypeError);
    assert.throws(() => registry.companyByCode(bad), TypeError);
    assert.throws(() => registry.companyById(bad), TypeError);
    assert.throws(() => registry.factoryById(bad), TypeError);
    await assert.rejects(registry.factoriesByCompany(bad), TypeError);
  }
  assert.equal(calls, 0);
});

test("UUID lookups and ordered company listing are parameterized and read-only", async () => {
  const calls = [];
  const registry = factoryRegistry({
    async query(sql, values) {
      assert.match(sql, /^SELECT .* FROM foliar_fertilizer\.(companies|factories) WHERE (company_)?id = \$1::uuid/);
      assert.deepEqual(values, [id]);
      calls.push(sql);
      return { rows: [] };
    },
  });
  assert.equal(await registry.companyById(id), null);
  assert.equal(await registry.factoryById(id), null);
  assert.deepEqual(await registry.factoriesByCompany(id), []);
  assert.match(calls[2], /company_id = \$1::uuid ORDER BY code$/);
});
