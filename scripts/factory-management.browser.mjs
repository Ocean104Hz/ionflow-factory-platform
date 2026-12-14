import assert from "node:assert/strict";
export async function verifyManagement({
  page,
  second,
  base,
  token,
  capture,
  visible,
  fit,
  context,
  signal,
}) {
  await page.bringToFront();
  await page.emulateMedia({ reducedMotion: "reduce" });
  const btn = (name) => page.getByRole("button", { name, exact: true });
  const tab = (name) => page.getByRole("tab", { name }).click();
  const input = (label, value) =>
    page.getByLabel(label, { exact: true }).fill(value);
  const select = async (label, name) => {
    await page.getByRole("combobox", { name: label }).click();
    await page
      .getByRole("option", { name, exact: typeof name === "string" })
      .click();
  };
  const url = base + "/api/platform/companies";
  const csrf = "a".repeat(43);
  const cookie =
    "ionflow_factory_session=" + token + "; ionflow_factory_csrf=" + csrf;
  const request = async (method, headers, status, destination = url) => {
    const r = await context.request.fetch(destination, {
      method,
      headers,
      data: method === "POST" ? {} : undefined,
    });
    assert.equal(
      r.status(),
      status,
      method + " " + destination + " " + r.status(),
    );
  };
  await request("GET", { cookie: "other=no" }, 401);
  await request("GET", { cookie: "ionflow_factory_session=bad" }, 401);
  await request("POST", { cookie, origin: base }, 403);
  await request(
    "POST",
    { cookie, origin: "https://invalid.example", "x-csrf-token": csrf },
    403,
  );
  await request(
    "POST",
    { cookie, origin: base, "x-csrf-token": csrf },
    404,
    base + "/api/platform/platform_admins",
  );
  await request("DELETE", { cookie }, 405);
  const save = async (label = "บันทึก") => {
    const result = page.waitForResponse(
      (r) =>
        r.url().includes("/api/platform/") &&
        ["POST", "PATCH"].includes(r.request().method()),
    );
    await btn(label).click();
    const res = await result;
    if (!res.ok())
      throw Error(label + " " + res.status() + " " + (await res.text()));
    await visible("บันทึกแล้ว");
  };
  await signal("FAIL_DB");
  const pending = Promise.withResolvers();
  await page.route(
    url,
    async (route) => {
      await pending.promise;
      await route.continue();
    },
    { times: 1 },
  );
  await page.goto(base + "/platform/companies");
  try {
    await visible("กำลังโหลดทะเบียน…");
  } finally {
    pending.resolve();
  }
  await page.getByText(/โหลดทะเบียนไม่สำเร็จ/).waitFor();
  await signal("RESTORE_DB");
  await btn("โหลดใหม่").click();
  await btn("เพิ่มบริษัท").waitFor();
  await input("ค้นหา", "zzzzzz");
  await visible("ไม่พบรายการ");
  await input("ค้นหา", "");
  await btn("เพิ่มบริษัท").focus();
  await page.keyboard.press("Enter");
  await input("รหัสบริษัท", "webco");
  await input("ชื่อบริษัท", "บริษัท สาธิต จำกัด");
  await save();
  await visible("WEBCO");
  await capture(page, "companies");
  await btn("เพิ่มบริษัท").click();
  await input("รหัสบริษัท", "webco");
  await input("ชื่อบริษัท", "ซ้ำ");
  await btn("บันทึก").click();
  await page.getByRole("dialog").getByText("รหัสหรือสมาชิกซ้ำ").waitFor();
  await page.keyboard.press("Escape");
  await btn("จัดการ WEBCO").click();
  await page.getByRole("menuitem", { name: "เปิดใช้งาน" }).click();
  await save("ยืนยัน");
  await page
    .getByRole("row")
    .filter({ hasText: "WEBCO" })
    .getByText("ใช้งาน", { exact: true })
    .waitFor();
  await page.getByRole("link", { name: "บริษัท สาธิต จำกัด" }).click();
  await input("ชื่อบริษัท", "บริษัท สาธิตกลาง จำกัด");
  await save();
  await visible("บริษัท สาธิตกลาง จำกัด");
  await page.getByRole("link", { name: "โรงงาน", exact: true }).click();
  await btn("เพิ่มโรงงาน").click();
  await select("เลือกบริษัท", /WEBCO/);
  await input("รหัสโรงงาน", "site-1");
  await input("ชื่อโรงงาน", "โรงงานทดสอบ");
  await save();
  await visible("SITE-1");
  await page
    .getByRole("row")
    .filter({ hasText: "SITE-1" })
    .getByText("แบบร่าง")
    .waitFor();
  await select("กรองบริษัท", "บริษัท สาธิตกลาง จำกัด");
  await select("กรองสถานะ", "แบบร่าง");
  await input("ค้นหา", "site-1");
  await fit(page);
  await page.getByRole("link", { name: "โรงงานทดสอบ" }).click();
  await input("ชื่อโรงงาน", "โรงงานตัวอย่างฝั่งเหนือ");
  await save();
  await visible("โรงงานตัวอย่างฝั่งเหนือ");
  await tab("สีและเขตเวลา");
  await select("เขตเวลา", "Asia/Tokyo");
  await btn("Blue").click();
  await save("บันทึกการตั้งค่า");
  await page.reload();
  await tab("สีและเขตเวลา");
  await visible("Asia/Tokyo");
  await capture(page, "settings");
  assert.equal(await page.getByLabel("สีหลัก").inputValue(), "#306caa");
  await tab("สมาชิกและสิทธิ์");
  await btn("เพิ่มสมาชิก").click();
  await input("ค้นหาผู้ใช้", "ผู้ทดสอบ");
  await select("เลือกผู้ใช้", /ผู้ทดสอบระบบ/);
  await page.getByRole("checkbox", { name: "ผู้ใช้งานโรงงาน" }).check();
  await save("บันทึกสมาชิก");
  await visible("ปิดใช้งาน");
  const toggle = async () => {
    await btn("แก้ไขสิทธิ์").click();
    await page.getByRole("checkbox", { name: "เปิดใช้งานสมาชิก" }).click();
    await save("บันทึกสมาชิก");
    await page.getByRole("dialog").waitFor({ state: "hidden" });
  };
  await toggle();
  await second.goto(base + "/select-factory");
  await visible(
    "บัญชีของคุณยังไม่ได้รับสิทธิ์เข้าถึงโรงงาน กรุณาติดต่อผู้ดูแลระบบ",
    second,
  );
  await tab("ข้อมูลทั่วไป");
  await select("สถานะทะเบียน", "ใช้งาน");
  await save();
  await page.reload();
  await visible("โรงงานตัวอย่างฝั่งเหนือ");
  await second.goto(base + "/select-factory");
  await second.waitForURL("**/factory-workspace/*");
  await visible("โรงงานตัวอย่างฝั่งเหนือ", second);
  await tab("สมาชิกและสิทธิ์");
  await btn("แก้ไขสิทธิ์").waitFor();
  await capture(page, "members");
  await toggle();
  await visible("ปิดใช้งาน");
  await second.reload();
  await visible("ไม่พบพื้นที่ทำงานหรือคุณไม่มีสิทธิ์เข้าถึง", second);
  await tab("ประวัติ");
  await page
    .getByText(/แก้ไขสมาชิก/)
    .first()
    .waitFor();
  await capture(page, "audit");
  await page.setViewportSize({ width: 375, height: 812 });
  await tab("ข้อมูลทั่วไป");
  await fit(page);
  await capture(page, "management-mobile");
  await page.setViewportSize({ width: 1340, height: 820 });
  await page.getByRole("link", { name: "โรงงาน", exact: true }).click();
  await visible("SITE-1");
  await capture(page, "factories");
  console.log(
    "Management browser: registry, settings, membership, selection, revoke, audit passed",
  );
}
