import assert from "node:assert/strict";
import { test } from "node:test";
import { splitThaiDateInput, joinThaiDateInput } from "../src/lib/date/thai-date-input.ts";
import { formatThaiDate } from "../src/lib/date/thai-date.ts";

test("Thai date display leaves the persisted Gregorian value unchanged", () => {
  const value = "2026-12-03";
  assert.equal(formatThaiDate(value), "03/12/2569");
  assert.deepEqual(splitThaiDateInput(value, false), { date: value, time: "" });
  assert.equal(joinThaiDateInput(value, "", false), value);
  assert.equal(joinThaiDateInput("", "", false), "");
});

test("datetime-local preserves minutes and seconds without shifting the date", () => {
  for (const value of ["2026-12-03T00:01", "2026-12-03T23:59", "2026-12-03T12:34:56.123"]) {
    const { date, time } = splitThaiDateInput(value, true);
    assert.equal(joinThaiDateInput(date, time, true), value);
  }
});

test("empty or incomplete date/time does not fabricate midnight or a timezone", () => {
  assert.deepEqual(splitThaiDateInput("", true), { date: "", time: "" });
  assert.equal(joinThaiDateInput("2026-12-03", "", true), "");
  assert.equal(joinThaiDateInput("", "12:34", true), "");
  assert.equal(joinThaiDateInput("2026-12-03", "12:34", true), "2026-12-03T12:34");
});
