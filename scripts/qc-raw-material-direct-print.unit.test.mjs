import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = name => readFileSync(new URL(`../src/features/raw-material-inspections/${name}`, import.meta.url), "utf8");
const preview = read("paper-print-preview.tsx");
const workspace = read("raw-material-paper-workspace.tsx");

test("QC direct print keeps only the browser print dialog", () => {
  assert.doesNotMatch(preview, /DialogContent|DialogTrigger|<Dialog\b|ตัวอย่างก่อนพิมพ์/);
  assert.doesNotMatch(workspace, /HistoryPrintDialog|PaperPrintDialog/);
  assert.match(preview, /<div hidden>\s*<PaperPrintSheet[^>]*contentRef=\{contentRef\}/);
  assert.match(preview, /useReactToPrint\(\{\s*contentRef,\s*pageStyle: paperPrintPageStyle,\s*ignoreGlobalStyles: true/);
  assert.match(workspace, /onPrint=\{\(\)=>\{setError\(""\);setPrintRecord\(previous=>previous \?\? record\);\}\}/);
  assert.match(workspace, /<PaperPrintRequest key=\{printRecord.id\} record=\{printRecord\}/);
  assert.match(preview, /setPrinting\(true\);\s*startPrint\(\);/);
});

test("QC direct print guards duplicate starts and releases the history request", () => {
  assert.match(preview, /requestAnimationFrame\(\(\) => \{\s*if \(started.current\) return;\s*started.current = true;\s*startPrint\(\);/);
  assert.match(preview, /cancelAnimationFrame\(frame\)/);
  assert.match(preview, /onAfterPrint: \(\) => onFinish\(\)/);
  assert.match(preview, /onPrintError: \(\) => onFinish\(/);
  assert.match(workspace, /disabled=\{busy \|\| printRecord !== null\}/);
  assert.match(workspace, /onFinish=\{message => \{ setPrintRecord\(null\); if \(message\) setError\(message\); \}\}/);
});
