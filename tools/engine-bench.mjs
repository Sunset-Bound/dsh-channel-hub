// Run against two clean source trees. No real accounts, API traffic or DSH profile writes.
import { registerHooks } from "node:module";
import { resolve, join } from "node:path";
import { pathToFileURL } from "node:url";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";
const fixture = process.env.HUB_HOST_FIXTURE;
assert(fixture && process.argv[2], "Set HUB_HOST_FIXTURE and pass a 1.0.0 source directory");
const home = mkdtempSync(join(tmpdir(), "hub-bench-"));
process.env.DSH_HOME = home;
delete process.env.DSH_HUB_POOLS;
registerHooks({
  resolve(name, context, next) {
    if (name.startsWith("@") && !context.parentURL?.includes("/node_modules/"))
      return next(name, { ...context, parentURL: pathToFileURL(join(fixture, "package.json")).href });
    return next(name, context);
  },
});
const load = (root, file) => import(pathToFileURL(resolve(root, "lib", file)).href);
async function suite(root) {
  const { createTraeClient, createSseReader } = await load(root, "providers/trae/index.js");
  const { prepareRequest } = await load(root, "providers/workbuddy/index.js");
  const { startStream } = await load(root, "shared/stream.js");
  const { performanceSnapshot, resetPerformance, summarizePerformance } = await load(
    root,
    "shared/performance.js",
  );
  const { createRouter } = await load(root, "shared/routing.js");

  const { createSweep } = root === "." ? await load(root, "shared/refresh.js") : {};
  const client = createTraeClient({});
  const pool = ["trae", "trae2"];
  const a = { id: pool[0], scope: () => "cn", allows: () => true };
  const router = createRouter([{ mode: "balanced", slots: pool }]);
  router.register(a);
  router.register({ ...a, id: pool[1] });
  for (let i = 0; i < 4096; i++) router.choose(a, { session_id: String(i), model: "full" });
  const slots = Array.from({ length: 12 }, (_, i) => i);
  const sweep = createSweep?.(slots, () => delay(6), assert.fail);
  return {
    prepareRequest,
    stats() {
      for (const row of series) assert.equal(summarizePerformance(row, 100000).successes, 64);
    },
    history() {
      return prepareRequest({ model: "bench", messages: history }, [], false);
    },
    async stream() {
      resetPerformance();
      let writes = 0,
        total = 0;
      const res = new Writable({
        write(chunk, _, cb) {
          writes++;
          total += chunk.length;
          cb();
        },
      });
      res.flushHeaders = () => {};
      res.writeHead = () => {};
      const flow = startStream(res, "trae", "bench", performance.now());
      const result = await flow.open((signal) =>
        client.chatStream(
          { gateway: "https://example.invalid", userId: "fixture" },
          { model: "bench", function: "test", messages: [] },
          signal,
          flow.report,
        ),
      );
      flow.pipe(result.response, result.observed);
      await finished(res);
      const row = performanceSnapshot().find((r) => r.model === "bench");
      assert.equal(row.last, "ok");
      assert.equal(row.output, 2048);
      return { writes, total };
    },
    fragmented() {
      const parser = createSseReader();
      let count = 0;
      for (const chunk of fragments) for (const event of parser.push(chunk)) count += event.data.response.length;
      assert.equal(count, 65536);
    },
    full() {
      for (let i = 0; i < 256; i++)
        assert.equal(router.choose(a, { session_id: "overflow" + i, model: "full" }), a);
    },
    async sweep() {
      if (sweep) await sweep.tick();
      else for (const _ of slots) await delay(6);
    },
  };
}
const series = Array.from({ length: 100 }, (_, i) => ({
  provider: "trae",
  model: "b" + i,
  active: 0,
  until: 0,
  minute: [],
  samples: Array.from({ length: 64 }, (_, j) => ({
    outcome: "ok",
    at: 99900 + j,
    first: j % 11,
    firstText: j % 13,
    speed: 50 + (j % 8),
    cps: 100 + (j % 6),
    duration: 1000 + j,
    input: 300,
    output: 80,
    cache: 60,
  })),
}));
const history = Array.from({ length: 2000 }, (_, i) => [
  { role: "assistant", tool_calls: [{ id: "call" + i, function: { name: "test", arguments: "{}" } }] },
  { role: "tool", tool_call_id: "call" + i, content: "ok" },
]).flat();
const line = 'event: output\ndata: {"response":"你好世界"}\n\n';
const packets = Array.from({ length: 64 }, () => Buffer.from(line.repeat(32)));
packets.push(
  Buffer.from('event: token_usage\ndata: {"usage":{"completion_tokens":2048}}\n\nevent: done\ndata: {}\n\n'),
);
const singles = Array.from({ length: 2048 }, () => Buffer.from(line)).concat(packets.at(-1));
let single = false;
globalThis.fetch = async () =>
  new Response(
    new ReadableStream({
      start(c) {
        for (const b of single ? singles : packets) c.enqueue(b);
        c.close();
      },
    }),
  );
const big = Buffer.from("event: output\ndata: " + JSON.stringify({ response: "a".repeat(65536) }) + "\n\n");
const fragments = Array.from({ length: Math.ceil(big.length / 64) }, (_, i) => big.subarray(i * 64, i * 64 + 64));
try {
  const engines = [await suite(process.argv[2]), await suite(".")];
  // Deterministic differential check, outside the timed section.
  let seed = 17;
  const next = (n) => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) % n;
  for (let i = 0; i < 5000; i++) {
    const messages = Array.from({ length: next(20) + 1 }, () => {
      const id = ["a", "b", "c", "", "d", null][next(6)];
      const role = ["tool", "user", "assistant"][next(3)];
      if (role === "tool") return { role, tool_call_id: id, content: "ok" };
      if (role === "user") return { role, content: "test" };
      return {
        role,
        content: next(3) ? "" : "kept",
        tool_calls: next(6) ? [{ id, function: { name: next(3) ? "call" : " " } }] : [],
      };
    });
    const output = engines.map((e) =>
      e.prepareRequest({ model: "bench", messages: structuredClone(messages) }, [], !!(i % 2)),
    );
    assert.equal(output[0], output[1]);
  }
  console.log("PASS: 5000 differential WorkBuddy histories");
  for (const name of ["stream", "single", "history", "fragmented", "stats", "full", "sweep"]) {
    single = name === "single";
    const times = [[], []],
      info = [];
    const warm = name === "sweep" ? 1 : 6,
      runs = name === "sweep" ? 9 : 35;
    for (let i = 0; i < warm + runs; i++)
      for (const index of i % 2 ? [1, 0] : [0, 1]) {
        const start = performance.now();
        info[index] = await engines[index][single ? "stream" : name]();
        if (i >= warm) times[index].push(performance.now() - start);
      }
    if (name === "stream" || single) assert.equal(info[0].total, info[1].total);
    if (name === "history") {
      assert.equal(info[0], info[1]);
      info.length = 0;
    }
    console.log(
      name,
      times.map((list, i) => {
        list.sort((a, b) => a - b);
        return {
          median: +list[Math.floor(runs / 2)].toFixed(3),
          p95: +list[Math.ceil(runs * 0.95) - 1].toFixed(3),
          ...info[i],
        };
      }),
    );
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
