import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const base = "src/features/lab_sample_receiving/";
const read = (name) => readFileSync(new URL(`../${base}${name}`, import.meta.url), "utf8");

test("lab receiving uses direct print and keeps read-only details", () => {
  const print = read("lab_sample_receiving_print.tsx");
  const workspace = read("lab_sample_receiving_workspace.tsx");
  const detail = read("lab_sample_receiving_detail.tsx");
  assert.match(print, /useReactToPrint\(/);
  assert.match(print, /contentRef,\s*pageStyle: labReceivingPrintPageStyle/);
  assert.match(print, /ignoreGlobalStyles: true/);
  assert.match(print, /<div hidden>\s*<div ref=\{contentRef\}/);
  assert.match(print, /<LabSampleReceivingPaper sheet=\{sheet\}/);
  assert.doesNotMatch(print, /<Dialog|window\.print\(/);
  assert.match(workspace, /setPrintSheet\(current => current \?\? sheet\)/);
  assert.match(workspace, /<LabSampleReceivingPrint[\s\S]*?sheet=\{printSheet\}[\s\S]*?setPrintSheet\(null\)/);
  assert.match(detail, /onClick=\{\(\) => onPrint\(sheet\)\}/);
  assert.match(detail, /detailFields\.map/);
  assert.doesNotMatch(detail, /LabSampleReceivingPaper|variant=\{print|พรีวิวก่อนพิมพ์/);
  assert.match(print, /if \(started\.current\) return;/);
  assert.match(print, /if \(finished\.current\) return;/);
  assert.match(print, /onAfterPrint: \(\) => finish\(\)/);
  assert.match(print, /onPrintError: \(\) => finish\(/);
  assert.match(print, /cancelAnimationFrame\(frame\)/);
});

test("lab receiving retains A4 landscape paper and flowing content", () => {
  const print = read("lab_sample_receiving_print.tsx");
  assert.match(print, /@page \{ size: A4 landscape; margin: 10mm; \}/);
  assert.match(print, /width:277mm; max-width:100%/);
  assert.match(print, /border:0\.5px solid #555/);
  assert.match(print, /overflow-wrap:anywhere; white-space:pre-wrap/);
  assert.match(print, /table-header-group/);
  assert.match(print, /article:last-child \{ break-after:auto; \}/);
  assert.doesNotMatch(print, /overflow:hidden|transform:scale|position:fixed/);
});
