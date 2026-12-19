import test from "node:test";
import assert from "node:assert/strict";
import { loginHandlers, invalidateLogin } from "../lib/providers/workbuddy/login.js";
import { parseAccount } from "../lib/shared/account.js";

const state = "fixture123";
function fixture(id, overrides = {}) {
  let writes = 0;
  const handlers = loginHandlers({
    id,
    client: {
      startLogin: async () => ({ state, authUrl: "https://example.invalid/grant" }),
      pollLogin: async () => ({ status: "ready" }),
    },
    signIn: async () => {
      writes++;
      return { status: "signed-in", ok: true };
    },
    ...overrides,
  });
  return {
    writes: () => writes,
    dispose: handlers.dispose,
    async send(name, host = "localhost") {
      let code, body;
      await handlers[name](
        { url: "/?state=" + state, method: name === "poll" ? "GET" : "POST", headers: { host } },
        {
          writeHead(value, headers) {
            code = value;
            assert.equal(headers["Cache-Control"], "no-store");
          },
          end(value) {
            body = JSON.parse(value);
          },
        },
      );
      return { code, ...body };
    },
  };
}
test("browser authorization is local, slot bound, and consumed once", async () => {
  const a = fixture("a"),
    b = fixture("b");
  assert.equal((await a.send("start", "untrusted.invalid")).code, 403);
  assert.equal((await a.send("start")).state, state);
  assert.equal((await b.send("poll")).status, "unknown");
  assert.equal((await a.send("poll")).status, "signed-in");
  assert.equal((await a.send("poll")).status, "unknown");
  assert.equal(a.writes(), 1);
  assert.equal(b.writes(), 0);
});
test("expired, cancelled and disposed authorizations cannot write", async () => {
  let now = 1;
  const f = fixture("expiry", { now: () => now });
  await f.send("start");
  now += 900000;
  assert.equal((await f.send("poll")).status, "expired");
  await f.send("start");
  assert.equal((await f.send("cancel")).status, "cancelled");
  assert.equal((await f.send("poll")).status, "unknown");
  await f.send("start");
  f.dispose();
  assert.equal((await f.send("poll")).status, "unknown");
  assert.equal(f.writes(), 0);
});
test("concurrent polls and stale grants never produce duplicate writes", async () => {
  let resolve;
  const f = fixture("parallel", {
    client: {
      startLogin: async () => ({ state, authUrl: "https://example.invalid" }),
      pollLogin: () => new Promise((r) => (resolve = r)),
    },
  });
  await f.send("start");
  const first = f.send("poll");
  assert.equal((await f.send("poll")).status, "waiting");
  await f.send("cancel");
  resolve({ status: "ready" });
  assert.equal((await first).status, "expired");
  assert.equal(f.writes(), 0);
});
test("mutations cannot interrupt an accepted grant during commit", async () => {
  let finish;
  const f = fixture("writing", { signIn: () => new Promise((r) => (finish = r)) });
  await f.send("start");
  const poll = f.send("poll");
  await Promise.resolve();
  assert.equal(invalidateLogin("writing"), false);
  assert.equal((await f.send("start")).code, 409);
  finish({ ok: true, status: "signed-in" });
  await poll;
  assert.equal(invalidateLogin("writing"), true);
});
test("invalid authorization links and upstream details stay out of responses", async () => {
  for (const authUrl of ["http://example.invalid", "javascript:void(0)", "https://user@example.invalid"]) {
    const f = fixture("links", { client: { startLogin: async () => ({ state, authUrl }) } });
    assert.deepEqual(await f.send("start"), { code: 502, ok: false, status: "failed" });
  }
});
test("shared import parser checks provider, byte count and legacy file formats", () => {
  assert.equal(parseAccount("trae", "界".repeat(22000)).error, "too-large");
  assert.equal(parseAccount("trae", '{"token":" "}').error, "invalid-trae-config");
  assert.equal(parseAccount("workbuddy", '{"token":"x"}').error, "no-access-token");
  for (const data of [{ accessToken: "x" }, { auth: { accessToken: "x" } }])
    assert.deepEqual(parseAccount("workbuddy", "\ufeff" + JSON.stringify(data)).data, data);
  assert.equal(parseAccount("trae", "[]").error, "bad-json");
});

test("wrong WorkBuddy regions and expired Trae grants fail before replacement", () => {
  const global = JSON.stringify({ auth: { accessToken: "fixture", domain: "www.workbuddy.ai" } });
  assert.equal(parseAccount("workbuddy", global, "cn").error, "region-mismatch");
  assert.ok(parseAccount("workbuddy", global, "global").data);
  const expired = JSON.stringify({ token: "a." + btoa(JSON.stringify({ exp: 1 })) + ".b" });
  assert.equal(parseAccount("trae", expired).error, "expired-token");
  assert.ok(parseAccount("trae", JSON.stringify({ token: "opaque" })).data);
});
