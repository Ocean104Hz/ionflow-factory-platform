import assert from "node:assert/strict";

function fail(status) {
  throw Object.assign(new Error("redacted fixture failure"), {
    response: { status },
  });
}
export function cloudResources(passwords, external, fault) {
  const containers = new Map(),
    accounts = new Map(),
    versions = new Map();
  const mock = {
    containers,
    accounts,
    versions,
    adds: 0,
    creates: 0,
    async request({ url, data, retry, redirect }) {
      if (!/^https:\/\/(secretmanager|iam)\.googleapis\.com\//.test(url))
        return external.request(url);
      assert.equal(retry, false);
      assert.equal(redirect, "error");
      const path = url.split("/v1/")[1];
      if (url.startsWith("https://iam.")) {
        const [, projectId, , id] = path.split("/");
        if (!data) {
          const a = accounts.get(decodeURIComponent(id));
          if (!a) fail(404);
          return { data: a };
        }
        const email =
          data.accountId + "@" + projectId + ".iam.gserviceaccount.com";
        if (accounts.has(email)) fail(409);
        const account = {
          ...data.serviceAccount,
          email,
          projectId,
          uniqueId: String(1000000 + accounts.size),
        };
        accounts.set(email, account);
        if (mock.dropAccount) {
          mock.dropAccount = false;
          fail(503);
        }
        return { data: account };
      }
      if (fault() === "unavailable") fail(503);
      assert.ok(path.startsWith("projects/123456789012/secrets"));
      if (path.includes("?secretId=")) {
        const name = path.replace("?secretId=", "/");
        if (containers.has(name)) fail(409);
        const meta = { ...data, name };
        containers.set(name, meta);
        mock.creates++;
        if (mock.dropCreate) {
          mock.dropCreate = false;
          fail(503);
        }
        return { data: meta };
      }
      if (path.endsWith(":addVersion")) {
        const parent = path.split(":")[0];
        assert.ok(containers.has(parent));
        const payload = JSON.parse(
          Buffer.from(data.payload.data, "base64").toString("utf8"),
        );
        const index = [...versions.keys()].filter((k) =>
          k.startsWith(parent + "/"),
        ).length;
        const name = parent + "/versions/" + (index + 1);
        assert.equal(
          containers.get(parent).labels.ionflow_factory,
          payload.factoryId,
        );
        assert.equal(Buffer.from(payload.password, "base64url").length, 32);
        versions.set(name, payload);
        passwords.set(payload.factoryId, payload.password);
        mock.adds++;
        if (mock.dropVersion) {
          mock.dropVersion = false;
          fail(503);
        }
        return { data: { name, state: "ENABLED" } };
      }
      if (path.endsWith("/versions?pageSize=1")) {
        const recent = [...versions.keys()]
          .filter((k) => k.startsWith(path.split("?")[0] + "/"))
          .at(-1);
        return {
          data: {
            versions: recent ? [{ name: recent, state: "ENABLED" }] : [],
          },
        };
      }
      if (path.endsWith(":access")) {
        const name = path.split(":")[0];
        if (!versions.has(name)) fail(404);
        const payload = { ...versions.get(name) };
        if (fault() === "mismatch") payload.factoryId = "another";
        if (fault() === "wrong") payload.password = "y".repeat(43);
        return {
          data: {
            name,
            payload: {
              data: Buffer.from(JSON.stringify(payload)).toString("base64"),
            },
          },
        };
      }
      if (!containers.has(path)) fail(404);
      return { data: containers.get(path) };
    },
  };
  return mock;
}
