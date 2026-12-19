// Run with DSH Electron in Node mode. Optional argument: a clean 0.4.0-rc.1 checkout.
import { registerHooks } from "node:module";
import { pathToFileURL, fileURLToPath } from "node:url";
import { join, resolve } from "node:path";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import assert from "node:assert/strict";
assert.ok(process.resourcesPath, "Run under DeepSeek Harness with ELECTRON_RUN_AS_NODE=1");
const current = fileURLToPath(new URL("../", import.meta.url));
const old = process.argv[2] ? resolve(process.argv[2]) : null;
const host = pathToFileURL(
  join(
    process.resourcesPath,
    existsSync(join(process.resourcesPath, "app", "dsh", "package.json")) ? "app" : "app.asar",
    "dsh",
    "package.json",
  ),
).href;
const dir = mkdtempSync(join(tmpdir(), "channel-bench-"));
process.env.DSH_HOME = dir;
delete process.env.DSH_HUB_POOLS;
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@") && !context.parentURL?.includes("app.asar"))
      return next(name, { ...context, parentURL: host });
    return next(name, context);
  },
  load(url, ctx, next) {
    const mod = next(url, ctx);
    if (old && url === pathToFileURL(join(old, "lib/providers/workbuddy/index.js")).href)
      return { ...mod, source: String(mod.source) + "\nexport {repairToolPairing,withDefaultEffort};" };
    return mod;
  },
});
const load = (root, provider) => import(pathToFileURL(join(root, "lib/providers", provider, "index.js")).href);
const models = [{ id: "test", reasoning: { defaultEffort: "medium" } }];
const stats = (vs) => {
  vs.sort((a, b) => a - b);
  return [0.5, 0.95].map((p) => +vs[Math.ceil(p * vs.length) - 1].toFixed(3));
};
function measure(a, b) {
  const x = [],
    y = [];
  for (let i = 0; i < 36; i++) {
    for (const k of i % 2 ? [0, 1] : [1, 0]) {
      if (!k && !a) continue;
      const start = performance.now();
      const out = (k ? b : a)();
      const dt = performance.now() - start;
      if (i >= 5) (k ? y : x).push(dt);
      assert.ok(out.length);
    }
  }
  return { baseline: a ? stats(x) : null, current: stats(y) };
}
try {
  const prev = old ? await load(old, "workbuddy") : null,
    now = await load(current, "workbuddy");
  for (const size of [16, 256, 1024, 4096, "tools"]) {
    const messages =
      size === "tools"
        ? Array.from({ length: 2000 }, (_, i) => [
            {
              role: "assistant",
              tool_calls: [{ id: "c" + i, type: "function", function: { name: "test", arguments: "{}" } }],
            },
            { role: "tool", tool_call_id: "c" + i, content: "ok" },
          ]).flat()
        : Array.from({ length: size }, (_, i) => ({
            role: i % 2 ? "user" : "assistant",
            content: "用户测试abcdefgh".repeat(55),
          }));
    const input = JSON.stringify({ model: "test", messages });
    for (const international of [false, true]) {
      const a = prev
        ? () => {
            if (prev.prepareRequest) return prev.prepareRequest(JSON.parse(input), models, international);
            const str = prev.prepareChatBody(prev.withDefaultEffort(prev.repairToolPairing(input), models));
            return international ? prev.prepareInternationalChatBody(str) : str;
          }
        : null;
      const b = () => now.prepareRequest(JSON.parse(input), models, international);
      if (a) assert.equal(a(), b(), "wire mismatch");
      console.log(
        JSON.stringify({
          size,
          kib: Math.round(Buffer.byteLength(input) / 1024),
          international,
          ...measure(a, b),
        }),
      );
    }
  }
  const original = globalThis.fetch;
  const encoder = new TextEncoder(),
    part = encoder.encode('event: output\ndata: {"response":"测试"}\n\n'),
    done = encoder.encode('event: done\ndata: {"finish_reason":"stop"}\n\n');
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        start(c) {
          for (let i = 0; i < 2000; i++) c.enqueue(part);
          c.enqueue(done);
          c.close();
        },
      }),
    );
  try {
    for (const folder of [old, current].filter(Boolean)) {
      const client = (await load(folder, "trae")).createTraeClient({});
      const results = [];
      for (let i = -4; i < 21; i++) {
        const start = performance.now();
        const result = await client.chatStream(
          { gateway: "https://example.invalid", userId: "fixture", token: "fake" },
          { function: "test", model: "test", messages: [] },
        );
        assert.ok(result.ok);
        let count = 0;
        for await (const chunk of result.response) count += Buffer.from(chunk).toString().split("\n\n").length - 1;
        assert.equal(count, 2002);
        if (i >= 0) results.push(performance.now() - start);
      }
      console.log(
        JSON.stringify({ sse: folder === old ? "baseline" : "current", events: 2000, ms: stats(results) }),
      );
    }
  } finally {
    globalThis.fetch = original;
  }
} finally {
  rmSync(dir, { recursive: true, force: true });
}
