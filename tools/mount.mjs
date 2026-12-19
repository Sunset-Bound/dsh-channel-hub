import assert from "node:assert/strict";
import { setTimeout as wait } from "node:timers/promises";

// Minimal Cordis lifecycle, real provider implementations and host adapter constructors.
export async function verifyMount(plugin) {
  const routes = new Map(),
    adapters = new Map(),
    cleanup = [],
    errors = [];
  const ctx = {
    inject(keys, install) {
      if (keys.every((k) => k in ctx)) install(ctx);
    },
    effect(run) {
      const dispose = run();
      if (dispose) cleanup.push(dispose);
    },
    emit() {},
    get(key) {
      return ctx[key];
    },
    logger: {
      info() {},
      warn() {},
      error(...args) {
        errors.push(args.map(String).join(" "));
      },
    },
    webServer: {
      register({ path, kind, handler }) {
        const key = kind + path;
        assert(!routes.has(key));
        routes.set(key, handler);
        return () => routes.delete(key);
      },
    },
    llm: {
      registerAdapter([id], adapter) {
        assert(!adapters.has(id));
        adapters.set(id, adapter);
        return () => adapters.delete(id);
      },
    },
  };
  try {
    plugin.apply(ctx, {});
    for (let i = 0; i < 100 && adapters.size < 5 && !errors.length; i++) await wait(25);
    assert.deepEqual(errors, []);
    assert.deepEqual([...adapters.keys()].sort(), [
      "trae",
      "workbuddy1",
      "workbuddy2",
      "workbuddy3",
      "workbuddy4",
    ]);
    for (const path of [
      "dsh-connect/auth",
      "dsh-connect/status",
      "dsh-workbuddy-connect/4/login/start",
      "dsh-workbuddy-connect/1/login/poll",
    ])
      assert(routes.has("exact/plugins/" + path), path);
    for (const adapter of adapters.values()) assert.equal(typeof adapter.listModels, "function");
    await wait(80);
  } finally {
    for (const dispose of cleanup.reverse()) await dispose();
  }
  assert.equal(adapters.size + routes.size, 0);
  console.log("PASS: five adapter registrations, panel, login routes and teardown");
}
