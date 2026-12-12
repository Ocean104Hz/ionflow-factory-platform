import { test } from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { loadPreview } from "../src/server/factories/preview.ts";

test("production, flag alone and cloud runtime deny before reading session or registry", async () => {
  const before = { ...process.env };
  try {
    process.env.FACTORY_PREVIEW = "enabled";
    process.env.NODE_ENV = "development";
    delete process.env.FACTORY_PREVIEW_CLUSTER;
    let calls = 0;
    const denied = async () => {
      assert.deepEqual(
        await loadPreview(async () => {
          calls++;
          return null;
        }),
        { state: "disabled" },
      );
      assert.equal(calls, 0);
    };
    await denied();
    process.env.FACTORY_PREVIEW_CLUSTER = "preview-" + "a".repeat(32);
    process.env.FACTORY_PREVIEW_PASSWORD = crypto.randomUUID();
    process.env.NODE_ENV = "production";
    await denied();
    process.env.NODE_ENV = "development";
    process.env.K_SERVICE = "cloud";
    await denied();
  } finally {
    for (const k of [
      "NODE_ENV",
      "FACTORY_PREVIEW_CLUSTER",
      "FACTORY_PREVIEW_PASSWORD",
      "K_SERVICE",
      "FACTORY_PREVIEW",
    ]) {
      if (before[k] === undefined) delete process.env[k];
      else process.env[k] = before[k];
    }
  }
});

test("legacy dashboard redirects and shell remain separate from the preview", async () => {
  const source = (file) =>
    readFile(new URL("../" + file, import.meta.url), "utf8");
  assert.match(await source("app/page.tsx"), /redirect\("\/dashboard"\)/);
  assert.match(
    await source("src/features/login/login.tsx"),
    /router.replace\("\/dashboard"\)/,
  );
  assert.match(
    await source("app/(factory)/layout.tsx"),
    /requireAuthenticatedFactoryUser\(\)/,
  );
  assert.doesNotMatch(
    await source("src/components/factory/app-shell.tsx"),
    /FactorySwitcher|select-factory/,
  );
  assert.doesNotMatch(
    await source("src/features/factory-preview/workspace.tsx"),
    /localStorage|sessionStorage|fetch\(|\/dashboard|\/api\//,
  );
});
