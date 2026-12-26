import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import test from "node:test";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const service = read("src/server/auth/auth-service.ts");
const http = read("src/server/auth/auth-http.ts");
const firebase = read("src/server/auth/firebase-admin.ts");
const route = read("app/api/admin/access/route.ts");
const repository = read("src/server/auth/access-repository.ts");

test("admin access error codes have distinct public messages", () => {
  const codes = ["IDENTITY_USER_NOT_FOUND", "IDENTITY_EMAIL_NOT_VERIFIED", "IDENTITY_USER_DISABLED", "IDENTITY_LOOKUP_FORBIDDEN", "IDENTITY_LOOKUP_UNAVAILABLE", "INVALID_ROLE_IDS"];
  const messages = codes.map((code) => {
    assert.match(service, new RegExp(`\\| "${code}"`));
    const message = http.match(new RegExp(`${code}: "([^"]+)"`))?.[1];
    assert.ok(message, code);
    return message;
  });
  assert.equal(new Set(messages).size, codes.length);
  assert.match(http, /accessErrorMessages\[authError\.code\] \?\?/);
  assert.match(http, /status: authError\.status/);
});

test("Firebase lookup separates missing account, permission, and availability", async () => {
  const lookup = firebase.slice(firebase.indexOf("export async function findFirebaseUserByEmail"), firebase.indexOf("export async function sendFirebasePasswordSetupEmail"));
  assert.doesNotMatch(lookup, /createUser\(|emailVerified:\s*true/);
  const source=stripTypeScriptTypes(`
    class FactoryAuthError extends Error {
      constructor(public code:string, public status:number){super(code)}
    }
    const firebaseApp=()=>({});
    const process={env:{}};
    const getAuth=()=>({getUserByEmail(code){throw {code}}});
    ${lookup}
  `,{mode:"transform"});
  const {resolveFactoryAdmin}=await import("data:text/javascript,"+encodeURIComponent(source));
  for (const [input,code,status] of [
    ["auth/user-not-found","IDENTITY_USER_NOT_FOUND",400],
    ["auth/insufficient-permission","IDENTITY_LOOKUP_FORBIDDEN",503],
    ["auth/invalid-email","INVALID_REQUEST",400],
    ["unavailable","IDENTITY_LOOKUP_UNAVAILABLE",503],
  ]) await assert.rejects(resolveFactoryAdmin(input),{code,status});
});

test("saveUser requires admin, CSRF, and a verified enabled account before writing", () => {
  assert.match(route, /requireFactoryRole\(user, "factory_admin"\)/);
  assert.match(route, /assertTrustedAuthRequest\(request\);\s+assertCsrf\(request\);\s+await requireAdmin\(\)/);
  const saveUser = route.slice(route.indexOf('if (body?.action === "saveUser")'), route.indexOf('else if (body?.action === "sendPasswordSetup")'));
  assert.match(saveUser, /if \(identity\.disabled\)\s+throw new FactoryAuthError\("IDENTITY_USER_DISABLED", 400\)/);
  assert.match(saveUser, /if \(!identity\.emailVerified\)\s+throw new FactoryAuthError\("IDENTITY_EMAIL_NOT_VERIFIED", 400\)/);
  assert.ok(saveUser.indexOf("IDENTITY_EMAIL_NOT_VERIFIED") < saveUser.indexOf("await saveAccessUser"));
  assert.match(saveUser, /body\.firebaseUid !== identity\.uid/);
  assert.match(saveUser, /firebaseUid: identity\.uid/);
});

test("role validation retains rollback and last-admin protection", () => {
  assert.match(route, /function ids[\s\S]*?throw new FactoryAuthError\("INVALID_ROLE_IDS", 400\)/);
  const saveUser = repository.slice(repository.indexOf("export async function saveAccessUser"), repository.indexOf("export async function saveAccessRole"));
  assert.match(saveUser, /if \(validRoles\.rowCount !== input\.roleIds\.length\)\s+throw new FactoryAuthError\("INVALID_ROLE_IDS", 400\)/);
  assert.match(saveUser, /if \(wasAdmin\.rowCount && remaining\.rows\[0\]\.count === 0\)\s+throw new FactoryAuthError\("ACCESS_DENIED", 403\)/);
  assert.match(saveUser, /await withVerifiedTransaction\(false, async \(client\) =>/);
  const tx = repository.slice(repository.indexOf("async function withVerifiedTransaction"),repository.indexOf("export async function findFactoryUserByUid"));
  assert.match(tx, /await work\(client\)[\s\S]*?query\("COMMIT"\)[\s\S]*?catch \(error\)[\s\S]*?query\("ROLLBACK"\)/);
  assert.match(tx, /if \(error instanceof FactoryAuthError\) \{\s+throw error;/);
  assert.match(tx, /destroy = true;[\s\S]*?client\.release\(destroy\)/);
});
