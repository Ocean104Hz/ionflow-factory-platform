import assert from "node:assert/strict";
export async function verifyMasters({
  page,
  base,
  a,
  b,
  fit,
  visible,
  signal,
  capture,
  denied,
}) {
  const root = base + "/factory-workspace/";
  const tab = (name) => page.getByRole("tab", { name, exact: true });
  const switchTo = async (name) => {
    await page.getByRole("button", { name: /สลับโรงงาน/ }).click();
    await page.getByRole("menuitem").filter({ hasText: name }).click();
    await page
      .getByRole("main")
      .getByText(name, { exact: true })
      .last()
      .waitFor();
    await tab("สถานที่").waitFor();
  };
  await signal("RESET_DEMO_USER");
  await page.goto(root + b);
  await visible("โรงงานสระบุรี");
  assert.equal(
    await page.getByRole("link", { name: "ทะเบียนสถานที่และคลัง" }).count(),
    0,
  );
  await page.goto(root + b + "/masters");
  await visible(denied);
  await signal("MASTERS_ADMIN");
  await page.goto(root + a);
  await page.getByRole("link", { name: "ทะเบียนสถานที่และคลัง" }).click();
  await visible("North");
  await visible("Closed");
  await fit(page);
  await capture(page, "master-sites");
  await tab("สถานที่").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await visible("Rice");
  await visible("MAIN");
  await visible("Historical");
  await visible("แสดง 3 จาก 3 รายการ");
  assert.equal(
    await page
      .getByRole("button", { name: /เพิ่ม|แก้ไข|ลบ|ส่งออก|Export/i })
      .count(),
    0,
  );
  await fit(page);
  await capture(page, "master-warehouses");
  const search = page.getByRole("searchbox");
  await search.fill("Barley");
  await visible("ไม่พบรายการที่ค้นหา");
  await search.fill("rice");
  await visible("แสดง 1 จาก 3 รายการ");
  await search.fill("");
  await page.getByRole("combobox", { name: "สถานะ" }).click();
  await page.getByRole("option", { name: "ปิดใช้งาน", exact: true }).click();
  await visible("Historical");
  await visible("แสดง 1 จาก 3 รายการ");
  await page.setViewportSize({ width: 375, height: 812 });
  await switchTo("โรงงานสระบุรี");
  await visible("South");
  await tab("คลังสินค้า").click();
  await visible("MAIN");
  await visible("Barley");
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /Rice|North|Historical/,
  );
  await fit(page);
  await capture(page, "master-mobile");
  await switchTo("โรงงานทดลองว่าง");
  await visible("โรงงานนี้ยังไม่มีสถานที่");
  await tab("คลังสินค้า").click();
  await visible("โรงงานนี้ยังไม่มีคลังสินค้า");
  await signal("REVOKE_B");
  await page.goBack();
  await visible(denied);
  assert.doesNotMatch(await page.locator("body").innerText(), /Barley|South/);
  await page.goto(root + b + "/masters");
  await visible(denied);
  await page.setViewportSize({ width: 1340, height: 820 });
  console.log(
    "Master workspace: scoped admin, keyboard, search, status, desktop/mobile, switch, empty, revoked back and direct URL passed",
  );
}
