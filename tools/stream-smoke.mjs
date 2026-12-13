// Run after host-smoke. Only local fixture HTTP requests are allowed.
import "./host-smoke.mjs";
import assert from "node:assert/strict";
const { createTraeShim, createTraeClient, createSseReader } = await import("../lib/providers/trae/index.js");
const { createWorkBuddyShim } = await import("../lib/providers/workbuddy/index.js");
import { performanceSnapshot } from "../lib/shared/performance.js";
const models = [{ id: "mock" }];
const options = {
  store: {
    resolve: async () => ({
      domain: "example.invalid",
      gateway: "https://example.invalid",
      userId: "fixture",
      token: "fake",
    }),
  },
  catalog: { current: () => models },
  settings: () => ({ product: "cn", function: "test", functions: ["test"] }),
};
const packet =
  'event: output\r\ndata: {"response":"你好"}\r\n\r\nevent: token_usage\ndata: {"usage":{"prompt_tokens":30,"completion_tokens":5}}\n\nevent: done\ndata: {"finish_reason":"stop"}';
const bytes = Buffer.from(packet);
for (let i = 1; i < bytes.length; i++) {
  const p = createSseReader(),
    events = [...p.push(bytes.subarray(0, i)), ...p.push(bytes.subarray(i)), ...p.end()];
  assert.equal(events.length, 3);
  assert.equal(events[0].data.response, "你好");
  assert.equal(events[2].data.finish_reason, "stop");
}
const nativeFetch = globalThis.fetch;
const enc = new TextEncoder();
const wbEvent =
  'data: {"choices":[{"delta":{"content":"你好"}}]}\n\ndata: {"usage":{"completion_tokens":5},"choices":[{"finish_reason":"stop"}]}\n\ndata: [DONE]\n\n';
globalThis.fetch = async (url) => {
  assert.equal(new URL(url).hostname, "example.invalid");
  return new Response(
    new ReadableStream({
      start(c) {
        for (const byte of bytes) c.enqueue(Buffer.of(byte));
        c.close();
      },
    }),
  );
};
try {
  for (const kind of ["workbuddy1", "trae"]) {
    const isWB = kind === "workbuddy1";
    const client = isWB
      ? {
          chatStream: async (_, body) => {
            assert.equal(JSON.parse(body).stream, true);
            return { ok: true, response: new Response(enc.encode(wbEvent)) };
          },
        }
      : createTraeClient({});
    const shim = (isWB ? createWorkBuddyShim : createTraeShim)({ ...options, client, providerId: kind });
    try {
      await shim.ready;
      const payload = { model: "mock", messages: [{ role: "user", content: "test" }] };
      const response = await nativeFetch(shim.baseUrl() + "/v1/chat/completions", {
        method: "POST",
        headers: { authorization: "Bearer " + shim.token(), "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(4000),
      });
      assert.equal(response.status, 200);
      const text = await response.text();
      const lines = text
        .split("\n")
        .filter((line) => line.startsWith("data: "))
        .map((line) => line.slice(6));
      assert.equal(lines.pop(), "[DONE]");
      const frames = lines.map((line) => JSON.parse(line));
      assert.equal(frames[0].choices[0].delta.content, "你好");
      assert.equal(frames.at(-1).usage.completion_tokens, 5);
      const row = performanceSnapshot().find((r) => r.provider === kind);
      assert.equal(row.last, "ok");
      assert.equal(row.output, 5);
      assert.equal(row.active, 0);
    } finally {
      await shim.close();
    }
  }
  let cancelled = false,
    pulls = 0;
  globalThis.fetch = async () =>
    new Response(
      new ReadableStream({
        pull(c) {
          pulls++;
          c.enqueue(enc.encode('event: output\ndata: {"response":"hello"}\n\n'));
        },
        cancel() {
          cancelled = true;
        },
      }),
    );
  const slow = await createTraeClient({}).chatStream(await options.store.resolve(), {
    model: "mock",
    messages: [],
  });
  await new Promise((r) => setTimeout(r, 30));
  assert.ok(pulls <= 12, "producer ran ahead of a slow consumer");
  await slow.response.cancel();
  assert.ok(cancelled);
  console.log("PASS: UTF-8 splits, both loopback chat streams, final usage, slow reader and cancellation");
} finally {
  globalThis.fetch = nativeFetch;
}
