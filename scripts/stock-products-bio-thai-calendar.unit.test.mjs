import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { buddhistMonthToGregorian, formatThaiMonth, formatThaiShortMonth, formatThaiSourceDate, isGregorianMonth, shiftBuddhistMonthYear, THAI_MONTH_ABBREVIATIONS } from "../src/lib/date/thai-month.ts";
import { validPeriod } from "../src/features/stock_products_bio/stock_products_bio_domain.ts";

const source = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("BE month selection round-trips the existing CE report period for every month", () => {
  for (let month = 1; month <= 12; month++) {
    const period = `2026-${String(month).padStart(2, "0")}`;
    assert.equal(buddhistMonthToGregorian("2569", month), period);
    assert.equal(formatThaiMonth(period), `${period.slice(5)}/2569`);
    assert.equal(validPeriod(period), true);
  }
  assert.equal(buddhistMonthToGregorian("2443", 1), "1900-01");
  assert.equal(buddhistMonthToGregorian("10542", 12), "9999-12");
});

test("empty, incomplete, invalid and out-of-range month input cannot produce an API period", () => {
  for (const year of ["", "256", "2026", "2442", "10543", "2569.0", "2e3", " 2569"]) assert.equal(buddhistMonthToGregorian(year, 11), "");
  for (const month of [0, 13, 2.5, NaN]) assert.equal(buddhistMonthToGregorian("2569", month), "");
  for (const period of ["", "2026-00", "2026-13", "2026-1", "1899-12", "2026-11-01"]) {
    assert.equal(formatThaiMonth(period), "");
    assert.equal(isGregorianMonth(period), validPeriod(period));
  }
});

test("known full-year SO dates render as BE without adding 543 twice", () => {
  assert.equal(formatThaiSourceDate("2026-11-10"), "10/11/2569");
  assert.equal(formatThaiSourceDate("10/11/2026"), "10/11/2569");
  assert.equal(formatThaiSourceDate("10/11/2569"), "10/11/2569");
  assert.equal(formatThaiSourceDate("2569-11-10"), "10/11/2569");
  assert.equal(formatThaiSourceDate("2024-02-29"), "29/02/2567");
  assert.equal(formatThaiSourceDate("29/02/2567"), "29/02/2567");
});

test("ambiguous source dates, invalid calendar days, Excel serials and blanks are preserved", () => {
  for (const raw of ["", "10 Nov 69", "10/11/69", "25517", "2026-02-29", "31/04/2569", "31/13/2026", "10/11/2400", "  unknown  "]) assert.equal(formatThaiSourceDate(raw), raw);
});

test("all three month controls use shared opt-in picker and keep the original CE request path", () => {
  const ui = source("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const picker = source("src/components/ui/thai-month-input.tsx");
  assert.equal(ui.match(/<ThaiMonthInput\b/g)?.length, 3);
  assert.equal(ui.match(/งวดรายงาน \(พ\.ศ\.\)/g)?.length, 3);
  assert.doesNotMatch(ui, /type="month"|งวดรายงาน \(ค\.ศ\.\)/);
  assert.match(ui, /onValueChange=\{changePeriod\}/);
  assert.match(ui, /onValueChange=\{setCreatePeriod\}/);
  assert.match(ui, /setImportPeriod\(value\); resetPreview\(\)/);
  assert.match(ui, /form\.set\("period", targetPeriod\)/);
  assert.match(ui, /form\.set\("period", importPeriod\)/);
  assert.match(ui, /JSON\.stringify\(\{ period, revision, changes \}\)/);
  assert.match(picker, /buddhistMonthToGregorian\(year, index \+ 1\)/);
  assert.match(picker, /if \(period !== value\) onValueChange\(period\)/);
  assert.match(picker, /todayInBangkok\(\)/);
  assert.match(picker, /THAI_MONTHS\.map/);
  assert.match(picker, /choose\(""\)/);
});

test("date presentation targets only SO date cells; untouched source values and formulas stay in the draft", () => {
  const preview = source("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const editor = source("src/features/stock_products_bio/stock_products_bio_editor.tsx");
  assert.match(preview, /date=\{row.kind === "so" && index === 0\}/);
  assert.match(preview, /cell.error \?\? \(date \? formatThaiSourceDate\(cell.text\) : cell.text\)/);
  assert.match(editor, /date=\{key === "date_raw"\}/);
  assert.match(editor, /useState\(\(\) => date \? formatThaiSourceDate\(cell.text\) : ""\)/);
  assert.match(editor, /onChange=\{event => \{ const value = event.currentTarget.value; if \(date\) setDateText\(value\); onChange\(editCell\(cell, value\)\); \}\}/);
  assert.match(editor, /row.kind === "so" && i === 0 \? formatThaiSourceDate\(cells\[i\].text\)/);
});


test("compact Thai month abbreviations keep all twelve CE month keys and reject invalid values", () => {
  assert.deepEqual(THAI_MONTH_ABBREVIATIONS, ["ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค."]);
  for (let month = 1; month <= 12; month++) {
    const period = buddhistMonthToGregorian("2569", month);
    assert.equal(formatThaiShortMonth(period), `${THAI_MONTH_ABBREVIATIONS[month - 1]}/2569`);
  }
  assert.equal(formatThaiShortMonth("2026-13"), "");
  assert.equal(formatThaiShortMonth(""), "");
});

test("year arrows stay inside Gregorian month range and do not invent a year from invalid text", () => {
  assert.equal(shiftBuddhistMonthYear("2569", -1), "2568");
  assert.equal(shiftBuddhistMonthYear("2569", 1), "2570");
  assert.equal(shiftBuddhistMonthYear("2443", -1), "");
  assert.equal(shiftBuddhistMonthYear("10542", 1), "");
  assert.equal(shiftBuddhistMonthYear("25", 1), "");
});

test("compact picker uses shared theme primitives, abbreviated four-column grid and current Bangkok month", () => {
  const picker = source("src/components/ui/thai-month-input.tsx");
  assert.match(picker, /from "@\/src\/components\/ui\/button"/);
  assert.match(picker, /from "@\/src\/components\/ui\/popover"/);
  assert.match(picker, /w-56 max-w-/);
  assert.match(picker, /grid-cols-4/);
  assert.match(picker, /formatThaiShortMonth\(value\)/);
  assert.match(picker, /THAI_MONTH_ABBREVIATIONS\[index\]/);
  assert.match(picker, /variant=\{selected \? "default" : "secondary"\}/);
  assert.match(picker, /aria-pressed=\{selected\}/);
  assert.match(picker, /onClick=\{chooseCurrentMonth\}/);
  assert.match(picker, /todayInBangkok\(\)\.slice\(0, 7\)/);
  assert.doesNotMatch(picker, /#[0-9a-fA-F]{3,8}\b|(?:bg|text|border)-(?:teal|emerald|green|blue|slate|gray|white|black)\b/);
});


test("BIO month controls keep their explicit QC theme on the trigger and portalled popup", () => {
  const ui = source("src/features/stock_products_bio/stock_products_bio_preview.tsx");
  const picker = source("src/components/ui/thai-month-input.tsx");
  assert.equal(ui.match(/<ThaiMonthInput\s+theme="itech"/g)?.length, 3);
  assert.match(picker, /theme = "default"/);
  assert.match(picker, /theme === "itech" \? "factory-itech-theme" : ""/);
  assert.match(picker, /<Button id=\{id\}[^\n]*\$\{themeClass\}/);
  assert.match(picker, /<PopoverContent[^\n]*\$\{themeClass\}/);
  assert.match(picker, /variant=\{selected \? "default" : "secondary"\}/);
  // The owner subsequently approved the same i-Tech theme for the entire BIO workspace.
  assert.match(ui, /<div className="factory-itech-theme w-full min-w-0 max-w-full space-y-5">/);
});
