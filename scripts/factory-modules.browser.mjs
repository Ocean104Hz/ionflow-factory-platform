import assert from "node:assert/strict";
export async function verifyModules({
  page,
  context,
  base,
  token,
  a,
  b,
  capture,
  signal,
  fit,
  visible,
}) {
  await signal("RESET_DEMO_USER");
  const api = base + "/api/platform/factories/" + a + "/modules";
  const csrf = "a".repeat(43);
  const cookie =
    "ionflow_factory_session=" + token + "; ionflow_factory_csrf=" + csrf;
  assert.equal(
    (
      await context.request.get(api, { headers: { cookie: "other=no" } })
    ).status(),
    401,
  );
  for (const headers of [
    { cookie, origin: base },
    { cookie, origin: "https://invalid.example", "x-csrf-token": csrf },
  ]) {
    assert.equal(
      (await context.request.patch(api, { headers, data: {} })).status(),
      403,
    );
  }
  const tab = (name = "โมดูล") =>
    page.getByRole("tab", { name, exact: true }).click();
  const sw = (key) =>
    page.getByRole("switch", { name: "ตั้งค่า " + key, exact: true });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const open = async (id) => {
    await page.goto(base + "/platform/factories/" + id);
    await tab();
    await sw("pr").waitFor();
  };
  const save = async () => {
    const response = page.waitForResponse(
      (r) => r.url().endsWith("/modules") && r.request().method() === "PATCH",
    );
    await button("บันทึกโมดูล").click();
    assert.equal((await response).status(), 200);
    await page
      .getByText("มีการเปลี่ยนแปลงที่ยังไม่บันทึก")
      .waitFor({ state: "hidden" });
  };
  await open(a);
  const filter = async (label, name) => {
    await page.getByRole("combobox", { name: label }).click();
    await page.getByRole("option", { name, exact: true }).click();
    await page.getByRole("listbox").waitFor({ state: "hidden" });
  };
  await filter("ความพร้อม", "ไม่รองรับ");
  await sw("settings").waitFor();
  assert.ok(await sw("settings").isDisabled());
  await filter("ความพร้อม", "ทุกระดับความพร้อม");
  await filter("กลุ่มโมดูล", "การผลิต");
  await sw("bom").waitFor();
  assert.equal(await sw("pr").count(), 0);
  await filter("กลุ่มโมดูล", "ทุกกลุ่ม");
  await sw("product_production_orders_v1").click();
  await page
    .getByText(/ต้องเปิด .*ด้วย/)
    .first()
    .waitFor();
  assert.ok(await button("บันทึกโมดูล").isDisabled());
  await button("ยกเลิก").click();
  const search = page.getByLabel("ค้นหาโมดูล");
  await search.fill("not-a-module");
  await visible("ไม่พบโมดูล");
  await search.fill("bom");
  assert.equal(await page.getByRole("switch").count(), 1);
  await sw("bom").focus();
  await page.keyboard.press("Space");
  await search.fill("");
  await sw("pr").click();
  await save();
  await page.reload();
  await tab();
  assert.ok(await sw("pr").isChecked());
  assert.ok(await sw("bom").isChecked());
  await page.getByRole("combobox", { name: "สถานะการเลือก" }).click();
  await page.getByRole("option", { name: "เลือกเปิด", exact: true }).click();
  await sw("pr").waitFor();
  assert.equal(await page.getByRole("switch").count(), 2);
  await visible("เปิดการตั้งค่าแล้ว · รอ Data Isolation");
  await fit(page);
  await capture(page, "modules");
  await page.setViewportSize({ width: 375, height: 812 });
  await fit(page);
  await capture(page, "modules-mobile");
  await page.setViewportSize({ width: 1340, height: 820 });
  await tab("ประวัติ");
  await visible("โมดูลที่เลือก");
  await visible("bom,pr");
  await open(b);
  assert.ok(!(await sw("pr").isChecked()));
  await sw("bom").click();
  await sw("pr").click();
  await save();
  await sw("pr").click();
  await save();
  await signal("MODULES_SAVED");
  await page.goto(base + "/factory-workspace/" + a);
  await visible("PR");
  await visible("รอ Data Isolation");
  assert.equal(
    await page.locator("main li[data-readiness=PENDING_ISOLATION]").count(),
    1,
  );
  assert.equal(await page.locator("main li a, main li button").count(), 0);
  await capture(page, "workspace-modules");
  await page.getByRole("button", { name: /สลับโรงงาน/ }).click();
  await page.getByRole("menuitem").filter({ hasText: "สระบุรี" }).click();
  await page.waitForURL("**/factory-workspace/" + b);
  await visible("โรงงานสระบุรี");
  assert.equal(
    await page.locator("main li[data-readiness=PENDING_ISOLATION]").count(),
    0,
  );
  console.log(
    "Factory modules: desktop/mobile, keyboard, scopes, audit, PostgreSQL readback passed",
  );
}
