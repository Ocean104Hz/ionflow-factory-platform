import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const source = readFileSync(new URL("../src/server/production-v1.ts", import.meta.url), "utf8");
function query(name) {
  const start = source.indexOf("`", source.indexOf(`const ${name} = await client.query`)) + 1;
  return source.slice(start, source.indexOf("`", start));
}

// source_data is json with a month of daily values: each extra operator parses all of it again for every line.
test("BOM stock options read each stock line's source_data once, not once per output or sort key", () => {
  for (const [name, limit] of [["customerMaterials", 2], ["bioProducts", 3], ["wipItems", 2], ["rmItems", 2]]) {
    const sql = query(name);
    assert.ok((sql.match(/source_data/g) ?? []).length <= limit, name);
    assert.match(sql, /AS MATERIALIZED/, name);
  }
});
