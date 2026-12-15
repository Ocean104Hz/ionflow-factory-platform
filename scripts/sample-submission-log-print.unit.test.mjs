import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const base = "src/features/sample_submission_log/";
const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const source = read(base + "submission_log_print_sheet.tsx");
const compile = (text, fileName) => ts.transpileModule(text, {
  fileName, reportDiagnostics: true,
  compilerOptions: { target: ts.ScriptTarget.ES2020, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
});
const dataURL = (text) => `data:text/javascript;base64,${Buffer.from(text).toString("base64")}`;

test("sample log opens browser print directly without changing detail attachments", () => {
  const host = read(base + "submission_log_print.tsx");
  const workspace = read(base + "submission_log_workspace.tsx");
  const detail = read(base + "submission_log_detail.tsx");
  assert.match(host, /useReactToPrint\(/);
  assert.match(host, /contentRef,\s*pageStyle: submissionLogPrintPageStyle/);
  assert.match(host, /ignoreGlobalStyles: true/);
  assert.match(host, /if \(started.current\) return/);
  assert.match(host, /if \(finished.current\) return/);
  assert.match(host, /onAfterPrint: \(\) => finish\(\)/);
  assert.match(host, /onPrintError: \(\) => finish\(/);
  assert.match(host, /cancelAnimationFrame\(frame\)/);
  assert.match(host, /<div hidden><SubmissionLogPrintSheet/);
  assert.doesNotMatch(host, /DialogContent|window\.print\(|dangerouslySetInnerHTML/);
  assert.match(workspace, /onPrint=\{\(r\) => setPrintRow\(\(current\) => current \?\? r\)\}/);
  assert.match(workspace, /<SubmissionLogPrintRequest[\s\S]*?row=\{printRow\}[\s\S]*?setPrintRow\(null\)/);
  assert.match(workspace, /onView=\{\(r\) => setView\(\{ id: r.id \}\)\}/);
  assert.match(detail, /<SubmissionLogSections row=\{row\} \/>/);
  assert.match(detail, /<SubmissionLogAttachments documentId=\{row.id\} items=\{row.attachments \?\? \[\]\} disabled/);
  assert.doesNotMatch(detail, /print:\s*boolean|data-log-paper|print \?/);
  assert.match(source, /@page \{ size: A4 portrait; margin: 4mm; \}/);
  assert.match(source, /width:202mm/);
  assert.doesNotMatch(source, /overflow:\s*hidden|height:\s*297mm|transform:\s*scale|dangerouslySetInnerHTML/);
  for (const path of ["submission_log_print_sheet.tsx", "submission_log_print.tsx", "submission_log_detail.tsx"]) {
    const result = compile(read(base + path), path);
    assert.deepEqual(result.diagnostics, [], path);
  }
});

test("sample log print renders all 32 analysis items, saved fields and escaped long text", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");
  const thaiDateURL = dataURL(compile(read("src/lib/date/thai-date.ts"), "thai-date.ts").outputText);
  const domainURL = dataURL(compile(read(base + "submission_log_domain.ts"), "submission_log_domain.ts").outputText.replace(
    'from "../../lib/date/thai-date.ts"', `from "${thaiDateURL}"`,
  ));
  const domain = await import(domainURL);
  const print = await import(dataURL(compile(source, "submission_log_print_sheet.tsx").outputText
    .replace(/from ["']react\/jsx-runtime["']/, `from "${import.meta.resolve("react/jsx-runtime")}"`)
    .replace(/from ["']\.\/submission_log_domain["']/, `from "${domainURL}"`)));
  const row = domain.blankLog();
  Object.assign(row, {
    id: "print-test", doc_no: "LAB-TEST", doc_date: "2026-12-15", sample_code: "SAMPLE-001",
    requester_name: "REQUESTER-TEST", requester_address: "ADDRESS-TEST", requester_phone: "PHONE-TEST",
    requester_email: "EMAIL-TEST", sample_name: "NAME-TEST", sample_characteristics: "CHARACTER-TEST",
  });
  row.sample_type.other_detail = "TYPE-OTHER-TEST";
  row.sample_form.other_detail = "FORM-OTHER-TEST";
  for (const [key] of domain.analysisItems) row.requested_items[key] = true;
  row.requested_items.other_detail = "ANALYSIS-OTHER-TEST <script>print()</script> " + "LONGTEXT ".repeat(300) + "END-OF-LONG-TEXT";
  row.quantity = { amount: "25.500", packaging: "PACKAGING-TEST", receive_result: { sample_return: true, not_return: false, pick_up: false, mail: true } };
  row.sender_sign = { signer_name: "SENDER-TEST", signed_date: "2026-12-16" };
  row.staff_section = {
    sample_condition: { normal: false, abnormal: true, abnormal_detail: "ABNORMAL-TEST" },
    received_by: "RECEIVER-TEST", received_date: "2026-12-17",
    job_acceptance: { accepted: false, rejected: true, reject_reason: "REJECT-TEST" },
    accepted_by: "REVIEWER-TEST", accepted_date: "2026-12-18",
  };
  const before = structuredClone(row);
  const html = renderToStaticMarkup(createElement(print.SubmissionLogPrintSheet, { row }));
  assert.equal(domain.analysisItems.length, 32);
  domain.analysisItems.forEach(([, label], index) => assert.ok(html.includes(`${index + 1}. ${label}`), label));
  for (const token of ["LAB-TEST", "SAMPLE-001", "REQUESTER-TEST", "ADDRESS-TEST", "PHONE-TEST", "EMAIL-TEST", "NAME-TEST", "CHARACTER-TEST", "TYPE-OTHER-TEST", "FORM-OTHER-TEST", "ANALYSIS-OTHER-TEST", "25.500", "PACKAGING-TEST", "SENDER-TEST", "RECEIVER-TEST", "REVIEWER-TEST", "ABNORMAL-TEST", "REJECT-TEST", "END-OF-LONG-TEXT", "&lt;script&gt;", domain.labSampleNote, ...[15,16,17,18].map(day => domain.logDate(`2026-12-${day}`))]) assert.ok(html.includes(token), token);
  assert.equal((html.match(/class="box" aria-hidden="true">✓<\/span>/g) ?? []).length, 38);
  assert.doesNotMatch(html, /<script>/);
  assert.deepEqual(row, before);
  const legacy = domain.blankLog();
  delete legacy.doc_date;
  const blankHtml = renderToStaticMarkup(createElement(print.SubmissionLogPrintSheet, { row: legacy }));
  assert.doesNotMatch(blankHtml, /class="box" aria-hidden="true">✓<\/span>/);
  assert.ok(!blankHtml.includes(domain.logDate(row.doc_date)));
});
