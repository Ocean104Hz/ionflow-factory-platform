import assert from "node:assert/strict";
export async function verifyCutover({
  page,
  context,
  base,
  token,
  adminToken,
  legacyToken,
  a,
  b,
  signal,
  capture,
  denied,
  fit,
  visible,
}) {
  await signal("RESET_DEMO_USER");
  await page.bringToFront();
  const root = base + "/factory-workspace/";
  const send = async (path, identity, status, data) => {
    const csrf = "a".repeat(43);
    const r = await context.request.fetch(base + "/api/" + path, {
      method: data ? "POST" : "GET",
      headers: {
        cookie:
          "ionflow_factory_session=" +
          identity +
          "; ionflow_factory_csrf=" +
          csrf,
        origin: base,
        "x-csrf-token": csrf,
        "x-factory-id": a,
        "x-workspace-view": "forged",
      },
      data,
      timeout: 45000,
    });
    assert.equal(r.status(), status, (await r.text()).slice(0, 120));
    return r.json();
  };
  for (const path of ["settings/masters", "settings/branding"]) {
    for (const id of [token, adminToken]) {
      await send(path, id, 403);
      await send(path, id, 403, { row: { kind: "sites" }, factoryId: a });
    }
  }
  assert.equal(
    (await send("settings/masters", legacyToken, 200)).data.length,
    13,
  );
  await send("admin/access", adminToken, 403, {
    action: "saveUser",
    email: "alice@example.test",
    roleIds: [],
  });
  await send("admin/access", adminToken, 403, {
    action: "saveRole",
    code: "fixture_reader",
    moduleKeys: ["settings"],
  });
  await send("admin/access", adminToken, 403, {
    action: "sendPasswordSetup",
    id: "1",
  });
  await send("factory-workspace/" + a + "/masters", token, 403);
  await page.goto(root + a + "/masters", { timeout: 30000 });
  await visible("ทะเบียนสถานที่และคลัง");
  const tab = page.getByRole("tab", { name: "คลังสินค้า" });
  await tab.focus();
  await page.keyboard.press("Enter");
  await visible("Fresh rice");
  await fit(page);
  await page.goto(root + a);
  await visible("เลือกคลังสินค้า");
  const search = page.getByLabel("ค้นหาคลัง", { exact: true });
  const selector = page.getByRole("combobox", { name: "คลังสินค้า" });
  const options = page.getByRole("option");
  let release, arrive;
  const held = new Promise((resolve) => {
    release = resolve;
  });
  const reached = new Promise((resolve) => {
    arrive = resolve;
  });
  const pattern = "**/pr-warehouses?search=OPEN";
  await page.route(pattern, async (route) => {
    const response = await route.fetch();
    assert.deepEqual(
      (await response.json()).data.map((x) => x.id),
      ["w3"],
    );
    arrive();
    await held;
    await route.fulfill({ response }).catch(() => {});
  });
  await search.fill("OPEN");
  await Promise.race([
    reached,
    page.waitForTimeout(5000).then(() => {
      throw Error("Delayed lookup missing");
    }),
  ]);
  await search.fill("HIST");
  await visible("เลือกคลังสินค้า");
  release();
  await page.unrouteAll({ behavior: "wait" });
  await selector.click();
  assert.deepEqual(await options.allTextContents(), ["HIST · Historical"]);
  await options.first().click();
  await page.getByRole("button", { name: "ตรวจสอบคลัง" }).click();
  await page.getByText(/ID w4/).waitFor();
  await capture(page, "cutover-reference");
  await page.getByRole("button", { name: /สลับโรงงาน/ }).click();
  await page.getByRole("menuitem").filter({ hasText: "โรงงานสระบุรี" }).click();
  await page.waitForURL(root + b);
  await visible("เลือกคลังสินค้า");
  await page.setViewportSize({ width: 375, height: 812 });
  assert.equal(await search.inputValue(), "");
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /Historical|Fresh rice|ID w4/,
  );
  await selector.click();
  await page.getByRole("option", { name: "MAIN · South grain" }).click();
  await page.getByRole("button", { name: "ตรวจสอบคลัง" }).click();
  await page.getByText(/ข้อมูลอ้างอิงจากเซิร์ฟเวอร์/).waitFor();
  await fit(page);
  await capture(page, "cutover-mobile");
  await page.goto(root + b + "/masters");
  await visible(denied);
  await page.goto(root + b);
  await visible("เลือกคลังสินค้า");
  await signal("REVOKE_B");
  await page.reload();
  await visible(denied);
  console.log(
    "Cutover browser passed: direct GET/POST, shared role, identity, delayed SQL response, switching, revoked URL",
  );
}
