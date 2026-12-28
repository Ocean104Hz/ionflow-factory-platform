import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { thaiAddressOptions } from "../src/lib/thai-address.ts";

const data = JSON.parse(readFileSync(new URL("../public/data/thai-address.json", import.meta.url), "utf8"));

test("address data is complete, unique per parent and has five-digit zipcodes", () => {
  const districts = data.flatMap(([, list]) => list);
  const subdistricts = districts.flatMap(([, list]) => list);
  assert.deepEqual([data.length, districts.length, subdistricts.length], [77, 928, 7452]);
  for (const list of [data, ...data.map((p) => p[1]), ...districts.map((d) => d[1])])
    assert.equal(new Set(list.map(([name]) => name)).size, list.length);
  assert.ok(subdistricts.every(([name, zipcode]) => name && /^\d{5}$/.test(zipcode)));
});

test("each choice narrows the next one and the subdistrict gives the zipcode", () => {
  const options = thaiAddressOptions(data, "กรุงเทพมหานคร", "เขตพระนคร");
  assert.equal(options.provinces.length, 77);
  assert.equal(options.districts.length, 50);
  assert.equal(options.zipcodeOf("พระบรมมหาราชวัง"), "10200");
  assert.equal(options.zipcodeOf("ไม่มีจริง"), "");
  const unknown = thaiAddressOptions(data, "พิมพ์เอง", "เขตพระนคร");
  assert.deepEqual([unknown.districts, unknown.subdistricts], [[], []]);
});
