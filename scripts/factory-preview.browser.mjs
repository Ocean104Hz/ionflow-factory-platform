// Run only from factory-preview.integration.test.mjs. Never edit the running app
// or its Firebase implementation. Only a temporary test copy uses the identity double.
import assert from "node:assert/strict";
import { cp, writeFile, readFile, mkdir } from "node:fs/promises";
import { once } from "node:events";
import path from "node:path";
import http from "node:http";
import next from "next";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const { chromium } = require(
  process.env.PREVIEW_PLAYWRIGHT || "playwright-core",
);
const { PREVIEW_A: a, PREVIEW_B: b, PREVIEW_HIDDEN: hidden } = process.env;
assert.ok(a && b && hidden && process.env.FACTORY_PREVIEW_PASSWORD);
const root = process.cwd();
const temp = process.env.PREVIEW_TEMP;
assert.ok(
  path.dirname(temp) === path.join(root, ".next") &&
    /^preview-\w{6}$/.test(path.basename(temp)),
);
const token = crypto.randomUUID();
const base = "http://127.0.0.1:59783";
let browser, app, server, page;
const errors = [],
  apis = [];
async function signal(name) {
  console.log(name);
  process.stdin.resume();
  await once(process.stdin, "data");
  process.stdin.pause();
}
async function check() {
  for (const file of [
    "package.json",
    "tsconfig.json",
    "app/layout.tsx",
    "app/globals.css",
    "app/not-found.tsx",
    "app/(factory-preview)",
    "app/favicon.ico",
    "public/fonts",
    "src/components/ui",
    "src/components/factory/branding-provider.tsx",
    "src/components/factory/use-settings-postgres.ts",
    "src/lib/branding.ts",
    "src/lib/utils.ts",
    "src/features/factory-preview",
    "src/server/factories",
    "src/server/auth/auth-http.ts",
    "src/server/auth/auth-service.ts",
    "src/server/auth/auth-boundary.ts",
    "src/server/auth/access-repository.ts",
    "src/server/database/config.ts",
  ]) {
    await cp(file, path.join(temp, file), { recursive: true });
  }
  await writeFile(
    path.join(temp, "next.config.ts"),
    (await readFile("next.config.ts", "utf8"))
      .replace("root: __dirname", "root: " + JSON.stringify(root))
      .replace('output: "standalone",', "devIndicators: false,"),
  );
  await writeFile(
    path.join(temp, "src/server/auth/firebase-admin.ts"),
    `
    import "server-only";
    export async function verifyFirebaseSessionCookie(value:string) {
      if (process.env.NODE_ENV !== "development" || value !== process.env.PREVIEW_TEST_SESSION) throw Error("Invalid");
      return {uid:"alice"};
    }`,
  );
  process.env.PREVIEW_TEST_SESSION = token;
  process.env.NEXT_TELEMETRY_DISABLED = "1";
  process.env.FACTORY_DB_ENABLED = "false";
  app = next({
    dev: true,
    dir: temp,
    turbopack: true,
    hostname: "127.0.0.1",
    port: 59783,
  });
  const handler = app.getRequestHandler();
  await app.prepare();
  server = http.createServer(handler);
  server.listen(59783, "127.0.0.1");
  await once(server, "listening");
  const interactive = process.env.PREVIEW_INTERACTIVE === "1";
  browser = await chromium.launch({
    channel: "chrome",
    headless: !interactive,
  });
  const context = await browser.newContext({
    viewport: { width: 1340, height: 820 },
  });
  context.on("request", (r) => {
    const url = new URL(r.url());
    if (
      url.pathname.startsWith("/api/") ||
      url.pathname.startsWith("/dashboard")
    )
      apis.push(url.pathname);
  });
  context.on("page", (p) => {
    p.on("pageerror", (error) => errors.push(error.message));
    p.on("console", (msg) => {
      if (msg.type() === "error") errors.push(msg.text());
    });
  });
  page = await context.newPage();
  page.setDefaultTimeout(9000);
  const selection = base + "/select-factory";
  const workspace = base + "/factory-workspace/";
  const denied = "ไม่พบพื้นที่ทำงานหรือคุณไม่มีสิทธิ์เข้าถึง";
  const visible = async (label, p = page) =>
    p.getByText(label, { exact: true }).first().waitFor();
  const fit = async (p) =>
    assert.ok(
      await p.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth,
      ),
    );
  await page.goto(selection + "?user=alice", { timeout: 60000 });
  await visible("กรุณาเข้าสู่ระบบก่อนเลือกพื้นที่ทำงาน");
  await context.addCookies([
    {
      name: "ionflow_factory_session",
      value: token,
      url: base,
      httpOnly: true,
    },
  ]);
  const response = await page.goto(selection);
  await visible("เลือกพื้นที่ทำงาน");
  assert.match(response.headers()["cache-control"], /private|no-store/);
  assert.ok(!(await response.text()).includes(hidden));
  assert.equal(await page.getByRole("radio").count(), 2);
  await fit(page);
  const enter = page.getByRole("button", { name: "เข้าสู่พื้นที่ทำงาน" });
  assert.ok(await enter.isDisabled());
  await page.getByRole("radio").first().focus();
  await page.keyboard.press("Space");
  await page.locator('[data-selected="true"]').waitFor();
  // Radix moves focus asynchronously and checks that the arrow is still down.
  await page.keyboard.down("ArrowDown");
  await page.waitForSelector('[role=radio][aria-checked=true][id="' + b + '"]');
  await page.keyboard.up("ArrowDown");
  assert.equal(
    await page.getByRole("radio").last().getAttribute("aria-checked"),
    "true",
  );
  await page.keyboard.down("ArrowUp");
  await page.waitForSelector('[role=radio][aria-checked=true][id="' + a + '"]');
  await page.keyboard.up("ArrowUp");
  const capture = async (p, name) => {
    if (process.env.PREVIEW_SHOTS) {
      await mkdir(process.env.PREVIEW_SHOTS, { recursive: true });
      await p.screenshot({
        path: path.join(process.env.PREVIEW_SHOTS, name + ".png"),
        fullPage: true,
        animations: "disabled",
      });
    }
  };
  await capture(page, "selection");
  // Playwright locators wait for the next document during a navigation.
  // Observe the outgoing document instead, before it is replaced.
  let pendingSeen = false;
  await page.exposeFunction("reportPending", () => {
    pendingSeen = true;
  });
  await page.evaluate(() => {
    const observer = new MutationObserver(() => {
      const status = document.querySelector("main[role=status]");
      if (
        status?.innerText === "กำลังตรวจสอบสิทธิ์โรงงาน" &&
        status.checkVisibility() &&
        !document.querySelector("[role=radiogroup]")
      ) {
        observer.disconnect();
        window.reportPending();
      }
    });
    observer.observe(document.body, { childList: true, subtree: true });
  });
  await enter.click();
  await page.waitForURL(workspace + a, { timeout: 30000 });
  assert.ok(pendingSeen);
  await visible("โมดูลธุรกิจยังไม่เปิดใช้งาน");
  const second = await context.newPage();
  await second.setViewportSize({ width: 375, height: 812 });
  await second.goto(selection);
  await visible("เลือกพื้นที่ทำงาน", second);
  await fit(second);
  await second.getByRole("radio").last().click();
  await second.getByRole("button", { name: "เข้าสู่พื้นที่ทำงาน" }).click();
  await second.waitForURL(workspace + b);
  await visible("โรงงานสระบุรี", second);
  await fit(second);
  await capture(second, "mobile");
  assert.equal(page.url(), workspace + a);
  await visible("โรงงานเชียงใหม่");
  const trigger = page.getByRole("button", { name: /สลับโรงงาน/ });
  await trigger.focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem").last().waitFor();
  await capture(page, "switcher");
  await page.keyboard.press("End");
  await page
    .locator("[role=menuitem]:focus")
    .filter({ hasText: "สระบุรี" })
    .waitFor();
  await page.keyboard.press("Enter");
  await page.waitForURL(workspace + b);
  await visible("โรงงานสระบุรี");
  assert.doesNotMatch(
    await page.locator("body").innerText(),
    /เชียงใหม่|fixture_editor/,
  );
  await page.goto(workspace + hidden);
  await visible(denied);
  assert.doesNotMatch(await page.locator("body").innerText(), /Private/);
  await signal("REVOKE_B");
  await page.goBack();
  await visible(denied);
  await second.reload();
  await visible(denied, second);
  await page.goto(selection);
  await page.waitForURL(workspace + a);
  await visible("โรงงานเชียงใหม่");
  assert.equal(await trigger.count(), 0);
  await signal("FAIL_DB");
  await page.goto(selection);
  await visible("โหลดข้อมูลโรงงานไม่สำเร็จ");
  await signal("RESTORE_DB");
  await page.getByRole("button", { name: "ลองอีกครั้ง" }).click();
  await page.waitForURL(workspace + a);
  await visible("โรงงานเชียงใหม่");
  await signal("EMPTY_USER");
  await page.goto(selection);
  await visible(
    "บัญชีของคุณยังไม่ได้รับสิทธิ์เข้าถึงโรงงาน กรุณาติดต่อผู้ดูแลระบบ",
  );
  assert.equal(await page.getByRole("radio").count(), 0);
  console.log(
    "Chrome",
    browser.version(),
    "legacy requests",
    apis,
    "console/page errors",
    errors.length,
    "cache",
    response.headers()["cache-control"],
  );
  assert.deepEqual(apis, []);
  assert.deepEqual(errors, []);
  if (interactive) {
    await signal("RESET_DEMO_USER");
    await second.close();
    await page.goto(selection);
    await visible("เลือกพื้นที่ทำงาน");
    await page.bringToFront();
    await page.waitForEvent("close", { timeout: 600000 }).catch((error) => {
      if (error.name !== "TimeoutError") throw error;
    });
  }
}
try {
  await check();
} catch (e) {
  console.error(
    e,
    errors.slice(0, 2),
    apis,
    page?.url(),
    await page
      ?.locator("body")
      .innerText({ timeout: 1000 })
      .catch(() => "")
      .then((t) => t.slice(0, 400)),
  );
  process.exitCode = 1;
} finally {
  await browser?.close();
  server?.close();
  await app?.close();
  process.exit(process.exitCode || 0);
}
