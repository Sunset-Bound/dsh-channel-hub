import { createHash } from "node:crypto";
import { measureRoute } from "./performance.js";

const modes = ["fast", "throughput", "stable", "balanced", "economy"];
export function parsePools(text) {
  if (!text) return [];
  const pools = JSON.parse(text);
  const seen = new Set();
  if (!Array.isArray(pools)) throw Error("Expected an array of channel pools");
  for (const pool of pools) {
    if (!modes.includes(pool.mode) || !Array.isArray(pool.slots) || pool.slots.length < 2)
      throw Error("Invalid routing mode or slots");
    for (const id of pool.slots) {
      if (
        typeof id !== "string" ||
        !/^(?:trae|trae[2-9]|trae[1-9]\d{1,2}|workbuddy[1-9]\d{0,2})$/.test(id) ||
        seen.has(id) ||
        id.startsWith("trae") !== pool.slots[0].startsWith("trae")
      )
        throw Error("Invalid or overlapping channel pool");
      if (pool.mode === "economy" && !(Number.isFinite(pool.costs?.[id]) && pool.costs[id] >= 0))
        throw Error("Missing channel cost");
      seen.add(id);
    }
  }
  return pools;
}
export function routeScore(mode, row, cost) {
  const latency = (row?.ttft50 ?? 1500) / 1000;
  const seconds = 50 / Math.max(row?.tps ?? 25, 0.1);
  const risk = row?.requests ? 1 - row.successes / row.requests : 0.1;
  const active = row?.active ?? 0;
  if (mode === "fast") return latency + 0.3 * active;
  if (mode === "throughput") return seconds * (1 + active);
  if (mode === "economy") return cost;
  if (mode === "stable") return risk * 100 + (row?.ttft95 ?? 3000) / 10000 + 0.05 * active;
  return latency + seconds + 10 * risk + active;
}
// The pool is opt-in. No request is retried under another identity.
export function createRouter(pools, metrics = measureRoute, now = Date.now) {
  const routes = new Map(),
    pins = new Map();
  function register(endpoint) {
    if (!pools.some((p) => p.slots.includes(endpoint.id))) return () => {};
    if (routes.has(endpoint.id)) throw Error("Duplicate channel endpoint");
    routes.set(endpoint.id, endpoint);
    return () => {
      if (routes.get(endpoint.id) === endpoint) routes.delete(endpoint.id);
    };
  }
  function choose(origin, request) {
    const pool = pools.find((p) => p.slots.includes(origin.id));
    const session = request.session_id;
    if (!pool || typeof session !== "string" || !session.trim() || session.length > 256) return origin;
    const model = request.model;
    const key = createHash("sha256")
      .update(JSON.stringify([origin.id, model, session]))
      .digest("hex");
    const time = now();
    const pinned = pins.get(key);
    // Active sessions stay pinned. Expire abandoned bindings after 24 hours of inactivity.
    if (pinned && time - pinned.at >= 86400000) pins.delete(key);
    const scope = origin.scope();
    if (!scope || !origin.allows(model)) throw Error("Source model unavailable");
    if (pins.has(key)) {
      const route = routes.get(pinned.id);
      if (
        !route ||
        route !== pinned.endpoint ||
        scope !== pinned.scope ||
        route.scope() !== scope ||
        !route.allows(model)
      )
        throw Error("Pinned channel unavailable");
      pinned.at = time;
      return route;
    }
    // Stop creating new pins at the cap. Never evict an active conversation to rebalance.
    if (pins.size >= 4096) {
      for (const [k, item] of pins) if (time - item.at >= 86400000) pins.delete(k);
      if (pins.size >= 4096) {
        if (!warned) console.warn("Channel Hub: session limit reached, using fixed routes");
        warned = true;
        return origin;
      }
      warned = false;
    }
    const candidates = [];
    let best, min = Infinity;
    for (const id of [origin.id, ...pool.slots.filter((i) => i !== origin.id)]) {
      const route = routes.get(id);
      if (!route || route.scope() !== scope || !route.allows(model)) continue;
      const data = metrics(id, model);
      if (data?.health === "cooldown") continue;
      candidates.push({route, data});
    }
    // Switch units only when every eligible slot has enough comparable samples.
    const visible = pool.mode === "throughput" && candidates.every(({data}) => data?.textSamples >= 3 && data.cps > 0);
    const firstText = pool.mode === "fast" && candidates.every(({data}) => Number.isFinite(data?.text50));
    for (const {route, data} of candidates) {
      const score = visible ? (1 + data.active) / data.cps
        : routeScore(pool.mode, firstText ? {...data, ttft50:data.text50} : data, pool.costs?.[route.id]);
      if (score < min) {
        min = score;
        best = route;
      }
    }
    if (!best) throw Error("No eligible channel in pool");
    pins.set(key, { id: best.id, scope, endpoint: best, at: time });
    return best;
  }
  let warned = false;
  // Both credentials have been resolved; commit the binding before any upstream I/O.
  function confirm(origin, request, target, sourceId, targetId) {
    if (!pools.some(p => p.slots.includes(origin.id))) return;
    const key = createHash("sha256").update(JSON.stringify([origin.id, request.model, request.session_id])).digest("hex");
    const pin = pins.get(key);
    if (!pin) {
      if (origin !== target) throw Error("Session no longer bound");
      return;
    }
    // Settings and registrations can change while credentials are resolving.
    if (routes.get(origin.id) !== origin || routes.get(target.id) !== target ||
        !origin.allows(request.model) || (origin !== target && !target.allows(request.model)))
      throw Error("Pinned channel unavailable");
    const digest = createHash("sha256").update(JSON.stringify([sourceId, targetId])).digest("hex");
    if (!sourceId || !targetId || pin.endpoint !== target ||
        origin.scope() !== pin.scope || target.scope() !== pin.scope ||
        (pin.identity && pin.identity !== digest)) throw Error("Session account changed");
    pin.identity = digest;
  }
  return { choose, register, confirm };
}
let configured = [];
try {
  configured = parsePools(process.env.DSH_HUB_POOLS);
} catch {
  console.warn("Channel Hub: invalid DSH_HUB_POOLS. Using fixed routing.");
}
export const router = createRouter(configured);
export const routingMode = (id) => configured.find((p) => p.slots.includes(id))?.mode ?? "fixed";
