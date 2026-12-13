// Run with Electron in Node mode from a local DSH installation. No network or real accounts.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { tmpdir } from "node:os";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
assert.ok(process.resourcesPath, "Run with the DSH Electron executable");
const host = pathToFileURL(join(process.resourcesPath, "app.asar", "dsh", "package.json")).href;
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@") && !context.parentURL?.includes("app.asar"))
      return next(name, { ...context, parentURL: host });
    return next(name, context);
  },
});
const home = mkdtempSync(join(tmpdir(), "hub-isolated-"));
process.env.DSH_HOME = home;
delete process.env.DSH_HUB_POOLS;
try {
  const mod = await import("../lib/index.js");
  assert.equal(mod.name, "dsh-connect");
  const { workBuddyCheckin, WorkBuddyCredentialStore, WORKBUDDY_VARIANTS } =
    await import("../lib/providers/workbuddy/index.js");
  let uid = "fixture-account";
  const daily = {
    store: { current: async () => ({uid, domain:"workbuddy.cn"}) },
    client: {
      claimDailyCheckin: async () => ({ state:"already-claimed" }),
      fetchCheckinStatus: async () => ({ok:true,data:{active:false,today_checked_in:false}})
    }
  };
  await workBuddyCheckin(daily, "POST");
  assert.equal((await workBuddyCheckin(daily, "GET")).data.today_checked_in, true);
  uid = "different";
  assert.equal((await workBuddyCheckin(daily, "GET")).data.today_checked_in, false);
  let reads = 0,
    claims = 0;
  const deps = {
    store: { current: async () => ({}) },
    client: { fetchCheckinStatus: async () => ++reads, claimDailyCheckin: async () => ++claims },
  };
  await workBuddyCheckin(deps, "GET");
  assert.equal(reads, 1);
  assert.equal(claims, 0);
  await workBuddyCheckin(deps, "POST");
  assert.equal(claims, 1);
  deps.store.current = async () => ({ enterpriseId: "fixture" });
  assert.equal((await workBuddyCheckin(deps, "GET")).data.unsupported, true);
  assert.equal((await workBuddyCheckin(deps, "POST")).state, "unsupported");
  assert.equal(claims, 1);
  deps.store.current = async () => undefined;
  assert.equal((await workBuddyCheckin(deps, "POST")).state, "signed-out");
  const file = join(home, "fixture.json");
  const store = new WorkBuddyCredentialStore({
    variant: WORKBUDDY_VARIANTS[0],
    desktopPath: file,
    ownPath: join(home, "own.json"),
  });
  assert.equal((await store.status()).state, "signed-out");
  writeFileSync(file, JSON.stringify({ auth: { accessToken: "local-test-only", domain: "www.workbuddy.cn" } }));
  assert.equal((await store.status()).state, "signed-in");
  console.log("PASS: host API, managed account, read-only, claim, enterprise and signed-out branches");
} finally {
  rmSync(home, { recursive: true, force: true });
}
