import assert from "node:assert/strict";
export async function verifyActions({
  page,
  base,
  a,
  b,
  fit,
  visible,
  signal,
  capture,
  denied,
  token,
  context,
}) {
  await signal("RESET_DEMO_USER");
  await page.bringToFront();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const root = base + "/factory-workspace/";
  const api = base + "/api/factory-workspace/";
  const csrf = "a".repeat(43);
  const cookie =
    "ionflow_factory_session=" + token + "; ionflow_factory_csrf=" + csrf;
  const headers = { cookie, origin: base, "x-csrf-token": csrf };
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const label = (name) => page.getByLabel(name, { exact: true });
  const open = async (f) => {
    await page.goto(root + f + "/masters", { timeout: 50000 });
    await visible("ทะเบียนสถานที่และคลัง");
  };
  const choose = async (name, option) => {
    await page.getByRole("combobox", { name }).click();
    await page.getByRole("option", { name: option, exact: true }).click();
  };
  const add = async (kind, code, name) => {
    await btn("เพิ่ม" + kind).focus();
    await page.keyboard.press("Enter");
    await label("รหัส").fill(code);
    await label("ชื่อ").fill(name);
  };
  const save = async () => {
    await btn("บันทึก").click();
    await page.getByRole("dialog").waitFor({ state: "hidden", timeout: 20000 });
  };
  const body = () => page.locator("body").innerText();
  await open(a);
  for (const [f, h, s] of [
    [a, { ...headers, origin: "https://invalid.example" }, 403],
    [a, { cookie, origin: base }, 403],
    [b, headers, 403],
  ]) {
    const r = await context.request.post(api + f + "/masters", {
      headers: h,
      data: {},
      timeout: 40000,
    });
    assert.equal(r.status(), s, await r.text());
  }
  assert.equal(
    (await context.request.delete(api + a + "/masters")).status(),
    405,
  );
  await add("สถานที่", "webst", "Web site");
  await save();
  await visible("Web site");
  await page.getByRole("tab", { name: "คลังสินค้า" }).click();
  await add("คลังสินค้า", "webwh", "Web warehouse");
  await choose("สถานที่ต้นสังกัด", "WEBST · Web site");
  await capture(page, "master-create");
  await save();
  await btn("แก้ไข WEBWH").click();
  assert.ok(await label("รหัส").isDisabled());
  await label("ชื่อ").fill("Web edited");
  await save();
  await page.reload();
  await page.getByRole("tab", { name: "คลังสินค้า" }).click();
  await visible("Web edited");
  await label("ค้นหารหัสหรือชื่อ").fill("WEBWH");
  await visible("Web site");
  await fit(page);
  await capture(page, "master-manage");
  await add("คลังสินค้า", "webwh", "Other");
  await btn("บันทึก").click();
  await visible("รหัสซ้ำในโรงงานนี้");
  await btn("ยกเลิก").click();
  await page.setViewportSize({ width: 375, height: 812 });
  await btn("แก้ไข WEBWH").click();
  await page.getByRole("switch").click();
  await fit(page);
  await capture(page, "master-edit-mobile");
  await btn("บันทึก").click();
  await btn("ยืนยันปิดใช้งาน").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await btn("ประวัติการแก้ไข").click();
  await page
    .getByRole("dialog")
    .getByText(/ครั้งที่ 3/)
    .first()
    .waitFor();
  assert.match(await body(), /WEBWH · Web edited/);
  await capture(page, "master-history");
  await page.keyboard.press("Escape");
  await signal("MASTER_ACTIONS_SAVED");
  const response = await context.request.get(api + a + "/masters");
  assert.equal(response.status(), 200);
  assert.match(response.headers()["cache-control"], /private, no-store/);
  const savedWarehouse = (await response.json()).data.find(
    (r) => r.code === "WEBWH",
  );
  assert.equal(savedWarehouse.revision, "3");
  const stale = await context.request.patch(
    api + a + "/masters/" + savedWarehouse.id,
    {
      headers,
      data: { name: "Stale", active: true, parentId: "", revision: "2" },
    },
  );
  assert.equal(stale.status(), 409);
  assert.match((await stale.json()).message, /โหลดใหม่/);
  await page.goto(root + a);
  await visible("ทดลองอ้างอิงคลัง PR");
  await visible("เลือกคลังสินค้า");
  await page.getByRole("combobox", { name: "คลังสินค้า" }).click();
  assert.doesNotMatch(await body(), /WEBWH|Barley/);
  await page.getByRole("option", { name: "MAIN · Rice" }).click();
  await btn("ตรวจสอบคลัง").click();
  await page.getByText(/ID w1/).waitFor();
  await fit(page);
  await capture(page, "pr-reference-mobile");
  await page.getByRole("button", { name: /สลับโรงงาน/ }).click();
  await page.getByRole("menuitem").filter({ hasText: "โรงงานสระบุรี" }).click();
  await page.waitForURL(root + b);
  await visible("โรงงานสระบุรี");
  assert.doesNotMatch(await body(), /ทะเบียนสถานที่|Rice|WEBWH/);
  await page.setViewportSize({ width: 1340, height: 850 });
  await label("ค้นหาคลัง").fill("Rice");
  await visible("ไม่พบคลังที่เปิดใช้งาน");
  await label("ค้นหาคลัง").fill("Barley");
  await visible("เลือกคลังสินค้า");
  await choose("คลังสินค้า", "MAIN · Barley");
  await btn("ตรวจสอบคลัง").click();
  await page.getByText(/ID w2/).waitFor();
  await capture(page, "pr-reference");
  assert.equal(
    (
      await context.request.get(
        api + b + "/pr-warehouses?factoryId=" + b + "&id=w1",
      )
    ).status(),
    404,
  );
  await page.goto(root + b + "/masters");
  await visible(denied);
  console.log(
    "Master UI, SQL readback, audit, CSRF/origin, factory switching and use-only PR passed",
  );
}
