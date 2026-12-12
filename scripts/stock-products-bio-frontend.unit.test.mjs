import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { mapStockRow, mapSoRow, rowIdentity, SO_SHEETS, STOCK_SHEET, stockGroup, soGroup, STOCK_LABELS, SO_LABELS, DAILY_FIELDS } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";
import { fetchBioReport, isBioRow, parseImportPreview, parseImportResult, parseStoredRows, rowCells, selectablePreviewRows, stockPreviewIssues, updateSelection, visibleRows } from "../src/features/stock_products_bio/stock_products_bio_client.ts";
const period = "2026-11";
const stock = mapStockRow(7, column => ({ text: column === 1 ? "1" : column === 2 ? "KA" : column === 4 ? "Product" : column === 6 ? "0" : "" }));
const so = mapSoRow("KA", 4, column => ({ text: column === 3 ? "SO-1" : column === 5 ? "Product" : "" }));
const workbook = { fileName: "bio.xlsx", sheets: [{ name: STOCK_SHEET, headers: [], rows: [stock] }, ...SO_SHEETS.map(name => ({ name, headers: [], rows: name === "KA" ? [so] : [] }))] };
const preview = { ok: true, workbook, candidates: [{ key: rowIdentity(stock), issue: null }, { key: rowIdentity(so), issue: "SO_ROW_REVIEW_REQUIRED" }], preview_token: "a".repeat(64), import_available: true };
const stored = { ok: true, rows: [{ document_type: "SNAPSHOT", source_group_code: stockGroup(period), source_sheet_name: STOCK_SHEET, document_date: `${period}-01`, source_data: stock }, { document_type: "SO", source_group_code: soGroup(period, "KA"), source_sheet_name: "KA", document_date: null, source_data: so }] };
const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
test("all visible Excel columns, raw zero and blank, and all 31 daily slots are preserved", () => {
  assert.equal(rowCells(stock).length, STOCK_LABELS.length);
  assert.equal(rowCells(so).length, SO_LABELS.length);
  assert.equal(rowCells(stock)[5].text, "0");
  assert.equal(rowCells(stock)[2].text, "");
  assert.equal(stock.daily.length, 31);
  assert.equal(Object.keys(stock.daily[30].values).length, DAILY_FIELDS.length);
  assert.equal(isBioRow({ ...stock, daily: stock.daily.slice(1) }), false);
});
test("stored rows read independently and reject cross-module, wrong period, duplicate and malformed payloads", () => {
  assert.deepEqual(parseStoredRows(stored, period), [stock, so]);
  assert.throws(() => parseStoredRows(stored, "2026-12"));
  assert.throws(() => parseStoredRows({ ok: true, rows: [{ ...stored.rows[0], source_group_code: "stock_products" }] }, period));
  assert.throws(() => parseStoredRows({ ok: true, rows: [stored.rows[0], stored.rows[0]] }, period));
  assert.throws(() => parseStoredRows({ ok: true, rows: [{ ...stored.rows[0], source_data: { kind: "stock" } }] }, period));
});
test("preview requires 17 exact sheets, a valid token, and complete candidate coverage", () => {
  assert.equal(parseImportPreview(preview).candidates.length, 2);
  assert.throws(() => parseImportPreview({ ...preview, preview_token: "bad" }));
  assert.throws(() => parseImportPreview({ ...preview, candidates: [preview.candidates[0]] }));
  assert.throws(() => parseImportPreview({ ...preview, workbook: { ...workbook, sheets: workbook.sheets.slice(1) } }));
  assert.throws(() => parseImportPreview({ ...preview, candidates: [preview.candidates[0], preview.candidates[0]] }));
});
test("selection only adds explicitly chosen ready rows, preserves other sheets, and removes unchecked rows", () => {
  const keys = [rowIdentity(stock), rowIdentity(so), "unknown"];
  const issues = new Map(preview.candidates.map(c => [c.key, c.issue]));
  assert.deepEqual(updateSelection([], keys, issues, true), [keys[0]]);
  assert.deepEqual(updateSelection([keys[0]], [keys[1]], issues, true), [keys[0]]);
  assert.deepEqual(updateSelection([keys[0]], [keys[0]], issues, false), []);
});
test("search, BU and SO filters never merge stock and SO", () => {
  assert.deepEqual(visibleRows([stock, so], STOCK_SHEET, "product", "KA"), [stock]);
  assert.deepEqual(visibleRows([stock, so], STOCK_SHEET, "product", "TY"), []);
  assert.deepEqual(visibleRows([stock, so], "KA", "so-1", ""), [so]);
});
test("confirm count must match selected row count and stock/SO subtotal", () => {
  assert.equal(parseImportResult({ ok: true, inserted: 2, stock: 1, so: 1 }, 2), 2);
  assert.throws(() => parseImportResult({ ok: true, inserted: 1, stock: 1, so: 0 }, 2));
  assert.throws(() => parseImportResult({ ok: true, inserted: 2, stock: 1, so: 0 }, 2));
});
test("BIO UI uses shared primitives and verified preview/confirm request fields", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  for (const path of ["table", "button", "input", "checkbox", "dialog", "label", "badge"]) assert.ok(source.includes(`@/src/components/ui/${path}`), path);
  for (const tag of ["table", "thead", "tbody", "tr", "th", "td", "button", "input", "select"]) assert.doesNotMatch(source, new RegExp(`<${tag}(?:\\s|>)`));
  for (const field of ["action", "file", "period", "preview_token", "selected_rows", "confirm"]) assert.ok(source.includes(`form.set("${field}"`), field);
  assert.ok(source.includes('form.set("action", "import_preview")'));
  assert.ok(source.includes('form.set("action", "import_confirm")'));
  assert.ok(source.includes('"x-csrf-token"'));
  assert.ok(source.includes("resetPreview()"));
  assert.ok(source.includes("<TableHeader"));
  assert.ok(source.includes("<DialogContent"));
});
test("BIO sidebar has one warehouse entry and permission is enforced at page/API", () => {
  const nav = read("src/lib/constants/navigation.ts");
  assert.equal(nav.match(/href: "\/stock_products_bio"/g)?.length, 1);
  assert.match(nav, /group: "WAREHOUSE",\s*title: "สต็อกสินค้า BIO",\s*href: "\/stock_products_bio",\s*icon: Boxes/);
  assert.match(read("app/(factory)/stock_products_bio/page.tsx"), /requireAuthenticatedFactoryModule\(MODULE_KEY\)/);
  assert.match(read("app/api/stock/products-bio/route.ts"), /requireFactoryModule\(user, MODULE_KEY\)/);
  const migration = read("migrations/0030_stock_products_bio_access.up.sql");
  assert.match(migration, /WHERE code='factory_admin' AND is_active/);
  assert.doesNotMatch(migration, /\b(?:CREATE TABLE|UPDATE|DELETE FROM|ALTER TABLE)\b/i);
});

test("BIO opts out of instant prerendering before request-scoped authorization", () => {
  const source = read("app/(factory)/stock_products_bio/page.tsx");
  assert.match(source, /^export const instant = false;$/m);
  assert.match(source, /await requireAuthenticatedFactoryModule\(MODULE_KEY\);\s*return <StockProductsBioPreview initialPeriod=\{todayInBangkok\(\)\.slice\(0, 7\)\} \/>;/);
  assert.doesNotMatch(source, /["']use cache["']|export const dynamic\s*=/);
});


test("preview displays only eligible rows without changing the original workbook or candidate coverage", () => {
  const invalidStock = mapStockRow(493, column => ({ text: column === 4 ? "signature" : "" }));
  const readySo = mapSoRow("KA", 5, column => ({ text: column === 3 ? "SO-2" : column === 5 ? "Product" : "" }));
  const unknown = mapStockRow(496, () => ({ text: "" }));
  const all = [stock, invalidStock, so, readySo, unknown];
  const issues = new Map([[rowIdentity(stock), null], [rowIdentity(invalidStock), "STOCK_ROW_REVIEW_REQUIRED"], [rowIdentity(so), "SO_ROW_REVIEW_REQUIRED"], [rowIdentity(readySo), null]]);
  const original = structuredClone(all);
  assert.deepEqual(selectablePreviewRows(all, issues), [stock, readySo]);
  assert.deepEqual(all, original);
  assert.equal(issues.size, 4);
  assert.equal(parseImportPreview(preview).candidates.length, 2);
  assert.deepEqual(selectablePreviewRows(all, new Map()), []);
});
test("hidden rows do not enter search, BU filters, pagination or select-all", () => {
  const products = Array.from({ length: 52 }, (_, i) => mapStockRow(i + 7, column => ({ text: column === 1 ? String(i + 1) : column === 2 ? "KA" : column === 4 ? "Product" : "" })));
  const excluded = mapStockRow(493, column => ({ text: column === 2 ? "INVALID" : column === 4 ? "Product signature" : "" }));
  const issues = new Map(products.map(row => [rowIdentity(row), null]));
  issues.set(rowIdentity(excluded), "STOCK_ROW_REVIEW_REQUIRED");
  const displayed = selectablePreviewRows([...products, excluded], issues);
  const filtered = visibleRows(displayed, STOCK_SHEET, "product", "");
  assert.equal(filtered.length, 52);
  assert.equal(filtered.slice(50, 100).length, 2);
  assert.deepEqual(visibleRows(displayed, STOCK_SHEET, "signature", ""), []);
  assert.deepEqual(visibleRows(displayed, STOCK_SHEET, "", "INVALID"), []);
  assert.equal(updateSelection([], filtered.map(rowIdentity), issues, true).length, 52);
});
test("preview-only filtering happens before BU options and pagination; source footer and safety guards remain", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  assert.match(source, /importOpen \? selectablePreviewRows\(rows, issues\) : rows/);
  assert.match(source, /new Set\(displayRows\.filter/);
  assert.match(source, /visibleRows\(displayRows, sheet, search, bu\)/);
  assert.match(source, /const pageRows = Number\.isFinite\(pageSize\) \? filtered\.slice/);
  assert.match(source, /sourceRows\.filter\(\(row\): row is StockRow => row.kind === "stock" && isStockTotalRow\(row\)\)/);
  assert.match(source, /const excludedCount = \[...issues.values\(\)\].filter\(issue => issue !== null\).length/);
  assert.match(source, /!selected\.every\(k => issues\.get\(k\) === null\)/);
});

// The main Stock/SO table uses the same shared history header as ReceivingHistory.
// Import preview and daily-detail headers must retain their own existing appearance.
test("main BIO table uses the shared history header without changing preview or daily headers", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const main = source.slice(source.indexOf("function BioTable("), source.indexOf("export function StockProductsBioPreview"));
  assert.match(main, /<TableHeader variant=\{issues \? "default" : "history"\} className="bg-muted\/40">/);
  assert.match(main, /<TableFooter>/);
  assert.match(source, /<TableHeader className="sticky top-0 z-10 bg-background">/);
  assert.equal((source.match(/<TableHeader variant=/g) ?? []).length, 1);
});


test("stock-only import selection excludes eligible SO and retains the complete parsed workbook", () => {
  const readySo = { ...preview.candidates[1], issue: null };
  const invalidStock = mapStockRow(493, () => ({ text: "" }));
  const fullWorkbook = { ...workbook, sheets: workbook.sheets.map(sheet => sheet.name === STOCK_SHEET ? { ...sheet, rows: [stock, invalidStock] } : sheet) };
  const parsed = parseImportPreview({ ...preview, workbook: fullWorkbook, candidates: [preview.candidates[0], readySo, { key: rowIdentity(invalidStock), issue: "STOCK_ROW_REVIEW_REQUIRED" }] });
  const before = structuredClone(parsed);
  const issues = stockPreviewIssues(parsed);
  assert.deepEqual([...issues], [[rowIdentity(stock), null], [rowIdentity(invalidStock), "STOCK_ROW_REVIEW_REQUIRED"]]);
  assert.deepEqual(selectablePreviewRows([stock, so, invalidStock], issues), [stock]);
  assert.deepEqual(updateSelection([], [rowIdentity(stock), rowIdentity(so), rowIdentity(invalidStock)], issues, true), [rowIdentity(stock)]);
  assert.equal(issues.get(rowIdentity(so)), undefined);
  assert.equal(stockPreviewIssues(null).size, 0);
  assert.deepEqual(parsed, before);
  assert.equal(parsed.workbook.sheets.length, 17);
});
test("stock-only display never modifies the stored SO rows or the report revision contract", () => {
  const report = parseStoredRows(stored, period);
  const before = structuredClone(report);
  assert.deepEqual(visibleRows(report, STOCK_SHEET, "", ""), [stock]);
  assert.deepEqual(visibleRows(report, STOCK_SHEET, "Product", "KA"), [stock]);
  assert.deepEqual(report, before);
});
test("stock-only workspace and import use the same BU and search filters and preserve draft actions", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  assert.doesNotMatch(source, /<Tabs(?:List|Trigger|Content)?\b|setSheet|changeTab|changeSheet|sheetForBioTab|label="เลือก SO \/ Stock"|label="กลุ่ม SO"/);
  assert.match(source, /const sheet = STOCK_SHEET;/);
  assert.match(source, /preview\?\.workbook\.sheets\.find\(s => s.name === STOCK_SHEET\)\?\.rows \?\? \[\] : draft.filter\(row => row.kind === "stock"\)/);
  assert.match(source, /const issues = useMemo\(\(\) => stockPreviewIssues\(preview\), \[preview\]\)/);
  assert.match(source, /<BioFilterSelect label="BU"/);
  assert.match(source, /<Label htmlFor=\{searchId\}>ค้นหาสินค้า<\/Label>/);
  assert.match(source, /useState\(DEFAULT_PAGE_SIZE\)/);
  assert.match(source, /const pageSize = pageSizeNumber\(pageSizeValue\)/);
  assert.equal((source.match(/newDraftRow\(STOCK_SHEET,/g) ?? []).length, 2);
  assert.match(source, /const \{ data, revision: nextRevision \} = await fetchBioReport\(targetPeriod\);\s*setStored\(data\); setDraft\(data\); setRevision\(nextRevision\); setLoadedPeriod\(targetPeriod\)/);
  assert.match(source, /const changes = useMemo\(\(\) => buildDraftChanges\(stored, draft\), \[stored, draft\]\)/);
  assert.match(source, /const filteredTotals = useMemo\(\(\) => calculateStockTotals\(filtered\), \[filtered\]\)/);
  assert.match(source, /\{preview && dataSection\}/);
});
test("BIO uses the existing i-Tech theme for the workspace and its portalled dialogs and filters", () => {
  const ui = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const editor = read("src/features/stock_products_bio/stock_products_bio_editor.tsx");
  assert.match(ui, /<div className="factory-itech-theme w-full min-w-0 max-w-full space-y-5">/);
  assert.match(ui, /<SelectContent className="factory-itech-theme">/);
  for (const code of [ui, editor]) {
    const dialogs = code.match(/<DialogContent\b[^>]*>/g) ?? [];
    assert.ok(dialogs.length > 0);
    assert.ok(dialogs.every(tag => tag.includes('className="factory-itech-theme"')));
    assert.doesNotMatch(code, /#[0-9a-fA-F]{3,8}\b|(?:bg|text|border)-(?:teal|emerald|green|blue|slate|gray|white|black)\b/);
  }
});

// Stock-only display is the owner's replacement for the dataset tabs.
test("filter card keeps BU, search and item count, and adds the rows per page selector", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const fieldsStart = source.indexOf("const filterFields =");
  const cardStart = source.indexOf("const dataSection =");
  const tableStart = source.indexOf('<div className="w-full min-w-0 max-w-full overflow-hidden', cardStart);
  const fields = source.slice(fieldsStart, cardStart);
  const card = source.slice(cardStart, tableStart);
  assert.match(card, /ตัวกรองสต็อกสินค้า BIO/);
  assert.match(card, /\{filterFields\}/);
  assert.match(fields, /grid items-end gap-3 sm:grid-cols-\[1fr_1fr_auto_auto\]/);
  assert.match(fields, /<BioPageSizeSelect/);
  assert.match(fields, /<Badge variant="outline">\{filtered.length.toLocaleString\("th-TH"\)\} รายการ<\/Badge>/);
  assert.doesNotMatch(card, /<Tabs|#[0-9a-fA-F]{3,8}\b/);
  assert.match(source, /const stockCount = rows.filter/);
});
test("stock import counts and confirmation are scoped to the main sheet", () => {
  const source = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  assert.match(source, /const excludedCount = \[...issues.values\(\)\].filter\(issue => issue !== null\).length/);
  assert.match(source, /!selected.every\(k => issues.get\(k\) === null\)/);
  assert.match(source, /นำเข้าเฉพาะชีตสรุปสินค้าสำเร็จรูปคงเหลือ BIO/);
  assert.match(source, /ชีตอื่นจะไม่ถูกบันทึก/);
  assert.doesNotMatch(source, /selectedStock|เพิ่มรายการ SO|ตรวจสอบครบทุกชีต/);
});


test("BIO starts on the Bangkok entry month and loads it once without resetting later drafts", () => {
  const route = read("app/(factory)/stock_products_bio/page.tsx");
  const ui = read("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  assert.match(route, /import \{ todayInBangkok \} from "@\/src\/lib\/date\/thai-date"/);
  assert.match(route, /initialPeriod=\{todayInBangkok\(\)\.slice\(0, 7\)\}/);
  assert.match(ui, /const entryPeriod = useRef\(initialPeriod\)/);
  assert.match(ui, /const \[period, setPeriod\] = useState\(initialPeriod\)/);
  assert.match(ui, /const active = useRef\(true\)/);
  assert.match(ui, /const \[busy, setBusy\] = useState\(true\)/);
  assert.match(ui, /const targetPeriod = entryPeriod.current/);
  assert.match(ui, /fetchBioReport\(targetPeriod, controller.signal\)/);
  assert.match(ui, /if \(controller.signal.aborted\) return;/);
  assert.match(ui, /setStored\(data\); setDraft\(data\); setRevision\(nextRevision\); setLoadedPeriod\(targetPeriod\)/);
  assert.match(ui, /if \(!controller.signal.aborted\) \{ active.current = false; setBusy\(false\); \}/);
  assert.match(ui, /return \(\) => controller.abort\(\);\s*\}, \[\]\)/);
  assert.match(ui, /if \(dirty\) \{ setPending\(\{ kind: "period", period: value \}\); return; \}/);
  assert.match(ui, /if \(validPeriod\(value\)\) void run\(async \(\) => \{ await loadReport\(value\); \}\)/);
  assert.match(ui, /await fetchBioReport\(targetPeriod\)/);
});

test("read-only report loader handles the current empty month and an explicitly selected historical month", async (t) => {
  const revision = "a".repeat(64);
  const controller = new AbortController();
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, options) => {
    calls.push({ url, options });
    return Response.json(url.endsWith("2026-12") ? { ok: true, rows: [], revision } : { ...stored, revision });
  });
  assert.deepEqual(await fetchBioReport("2026-12", controller.signal), { data: [], revision });
  assert.deepEqual(await fetchBioReport(period), { data: [stock, so], revision });
  assert.deepEqual(calls.map(c => c.url), ["/api/stock/products-bio/draft?period=2026-12", "/api/stock/products-bio/draft?period=2026-11"]);
  assert.equal(calls[0].options.signal, controller.signal);
  for (const { options } of calls) {
    assert.equal(options.method ?? "GET", "GET");
    assert.equal(options.cache, "no-store");
    assert.equal(options.credentials, "same-origin");
    assert.equal(options.body, undefined);
  }
});

test("report loader rejects invalid periods, wrong-month responses, bad revisions and authorization errors", async (t) => {
  let payload = { ...stored, revision: "a".repeat(64) };
  let status = 200;
  const mocked = t.mock.method(globalThis, "fetch", async () => Response.json(payload, { status }));
  await assert.rejects(fetchBioReport("2026-13"), /INVALID_PERIOD/);
  assert.equal(mocked.mock.callCount(), 0);
  await assert.rejects(fetchBioReport("2026-12"), /BIO_READ_RESPONSE_INVALID/);
  payload = { ok: true, rows: [], revision: "invalid" };
  await assert.rejects(fetchBioReport("2026-12"), /BIO_READ_RESPONSE_INVALID/);
  payload = { ok: false, code: "ACCESS_DENIED" }; status = 403;
  await assert.rejects(fetchBioReport("2026-12"), /ACCESS_DENIED/);
});
