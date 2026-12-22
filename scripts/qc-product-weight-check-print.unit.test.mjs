import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const base = new URL(
  "../src/features/qc_product_weight_check/",
  import.meta.url,
);

const read = name =>
  readFileSync(
    new URL(`qc_product_weight_check_${name}.tsx`, base),
    "utf8",
  );

const dataUrl = source =>
  `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;

const compile = (source, name) =>
  ts.transpileModule(source, {
    fileName: `${name}.tsx`,
    compilerOptions: {
      module: ts.ModuleKind.ESNext,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
    },
  }).outputText;

test("QC weight direct print uses the original A4 paper without preview", () => {
  const workspace = read("workspace");
  const detail = read("detail");
  const print = read("print");
  const paper = read("paper");

  assert.match(workspace, /onPrint=\{handlePrint\}/);

  assert.match(
    workspace,
    /setPrintDocument\(current => current \?\? document\)/,
  );

  assert.match(
    workspace,
    /<QcProductWeightCheckPrint[\s\S]*?document=\{printDocument\}/,
  );

  assert.match(
    workspace,
    /onFinish=\{error => \{[\s\S]*?setPrintDocument\(null\)/,
  );

  assert.match(
    detail,
    /onClick=\{\(\) => onPrint\(document\)\}/,
  );

  assert.doesNotMatch(detail, /พรีวิว A4|Paper Preview/);

  assert.match(print, /useReactToPrint\(/);
  assert.match(print, /ignoreGlobalStyles: false/);
  assert.match(print, /if \(started.current\) return;/);

  assert.match(
    print,
    /<QcProductWeightCheckPaper document=\{document\}/,
  );

  assert.match(print, /size:\s*A4 landscape/);
  assert.match(print, /margin:\s*10mm/);
  assert.match(print, /width:\s*277mm/);
  assert.match(print, /break-inside:\s*avoid/);
  assert.match(print, /break-after:\s*page/);

  assert.doesNotMatch(
    print,
    /DialogContent|window\.print\(|overflow:\s*hidden/,
  );

  assert.match(paper, /ROWS_PER_PAGE\s*=\s*15/);
  assert.match(paper, /REPEAT_HEADER_EVERY\s*=\s*3/);
  assert.match(paper, /FR-P2-20\/REV\.01/);
  assert.doesNotMatch(paper, /document\.doc_no/);

  for (const name of [
    "workspace",
    "detail",
    "print",
    "paper",
  ]) {
    const source = ts.createSourceFile(
      `${name}.tsx`,
      read(name),
      ts.ScriptTarget.Latest,
      true,
      ts.ScriptKind.TSX,
    );

    assert.deepEqual(source.parseDiagnostics, [], name);
  }
});

test("QC weight original paper preserves saved rows and paginates every 15 rows", async () => {
  const { createElement } = await import("react");
  const { renderToStaticMarkup } = await import("react-dom/server");

  const domainUrl = dataUrl(
    compile(read("domain"), "domain"),
  );

  const domain = await import(domainUrl);

  const reactUrl = import.meta.resolve("react");
  const jsxUrl = import.meta.resolve("react/jsx-runtime");

  // Substitute only the shared table presentation primitives.
  const tableUrl = dataUrl(`
    import { createElement } from "${reactUrl}";

    const element = tag => ({ children, ...props }) =>
      createElement(tag, props, children);

    export const Table = element("table");
    export const TableBody = element("tbody");
    export const TableCell = element("td");
    export const TableHead = element("th");
    export const TableHeader = element("thead");
    export const TableRow = element("tr");
  `);

  const paperSource = compile(read("paper"), "paper")
    .replace(
      /from ["']\.\/qc_product_weight_check_domain["']/g,
      `from "${domainUrl}"`,
    )
    .replace(
      /from ["']@\/src\/components\/ui\/table["']/g,
      `from "${tableUrl}"`,
    )
    .replace(
      /from ["']react\/jsx-runtime["']/g,
      `from "${jsxUrl}"`,
    )
    .replace(
      /from ["']react["']/g,
      `from "${reactUrl}"`,
    );

  const { QcProductWeightCheckPaper } = await import(
    dataUrl(paperSource)
  );

  const document = domain.blankQcWeightDocument("first");

  Object.assign(document, {
    id: "doc",
    doc_no: "QC-TEST",
    doc_date: "2026-12-15",
    product_name: "สินค้า & ทดสอบ",
    lot_no: "LOT-123",
    pack_count: "PACK-COUNT",
    weight_spec: "WEIGHT-SPEC",
    remark: "<script>ทดสอบ</script>",
    prepared_by: "ผู้จัดทำทดสอบ",
    prepared_date: "2026-12-14",
    checked_by: "ผู้ตรวจสอบทดสอบ",
    checked_date: "2026-12-15",
  });

  document.group_times.group_2 = {
    start: "10:00",
    end: "11:00",
  };

  document.rows = Array.from(
    { length: 16 },
    (_, index) => {
      const row = domain.blankQcWeightRow(
        `saved-${index}`,
      );

      row.time =
        ["08:00", "08:00", "09:17", "09:32"][index] ??
        "12:00";

      for (const [g, group] of
        domain.QC_WEIGHT_GROUP_KEYS.entries()) {
        for (const reading of
          domain.QC_WEIGHT_READING_INDEXES) {
          row.measurements[group][reading] =
            `${10000 + index * 100 + g * 10 + reading}.123`;
        }
      }

      row.average = `AVG-${index}`;
      row.result = index % 2 ? "FAIL" : "PASS";

      return row;
    },
  );

  const render = doc =>
    renderToStaticMarkup(
      createElement(QcProductWeightCheckPaper, {
        document: doc,
      }),
    );

  const original = JSON.stringify(document);
  const html = render(document);

  assert.equal(JSON.stringify(document), original);

  assert.equal(
    (html.match(/<article\b/g) ?? []).length,
    2,
  );

  assert.equal(
    (render({
      ...document,
      rows: document.rows.slice(0, 15),
    }).match(/<article\b/g) ?? []).length,
    1,
  );

  assert.equal(
    (render({
      ...document,
      rows: [],
    }).match(/<article\b/g) ?? []).length,
    1,
  );

  for (const token of [
    "สินค้า &amp; ทดสอบ",
    "LOT-123",
    "PACK-COUNT",
    "WEIGHT-SPEC",
    "15/12/2569",
    "10:00 - 11:00",
    "09:17",
    "09:32",
    "ผู้จัดทำทดสอบ",
    "ผู้ตรวจสอบทดสอบ",
    "FR-P2-20/REV.01",
    "&lt;script&gt;ทดสอบ&lt;/script&gt;",
  ]) {
    assert.ok(html.includes(token), token);
  }

  assert.doesNotMatch(
    html,
    /<script>|QC-TEST|เลขที่เอกสาร/,
  );

  const articles = html.match(
    /<article\b[\s\S]*?<\/article>/g,
  ) ?? [];

  const dataRows = articles.flatMap(article => {
    const body = article.match(
      /<tbody\b[\s\S]*?<\/tbody>/,
    )?.[0] ?? "";

    return (
      body.match(/<tr\b[\s\S]*?<\/tr>/g) ?? []
    ).filter(row => row.includes("h-[5.8mm]"));
  });

  assert.equal(dataRows.length, 30);

  for (const [index, row] of document.rows.entries()) {
    const saved = dataRows[index];

    assert.ok(saved, row.id);
    assert.ok(saved.includes(row.time));

    for (const group of domain.QC_WEIGHT_GROUP_KEYS) {
      for (const reading of row.measurements[group]) {
        assert.ok(saved.includes(reading), reading);
      }
    }

    assert.ok(saved.includes(row.average));

    const cells = saved.match(
      /<td\b[^>]*>[\s\S]*?<\/td>/g,
    ) ?? [];

    assert.equal(cells.length, 20);

    const pass = cells.at(-2);
    const fail = cells.at(-1);

    assert.equal(
      pass.includes("✓"),
      row.result === "PASS",
    );

    assert.equal(
      fail.includes("✓"),
      row.result === "FAIL",
    );
  }
});