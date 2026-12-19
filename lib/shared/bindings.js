import { createHash } from "node:crypto";

const DAY = 86400000;
export const digest = (...fields) => createHash("sha256").update(JSON.stringify(fields)).digest("hex");

// Map iteration order is last successful access. A failed lookup must never
// prolong the binding. Do not evict a live user to make room for a new one.
export function createBindings(capacity = 4096) {
  const entries = new Map();
  let warned = false;
  return {
    read(key, time) {
      const value = entries.get(key);
      if (value && time - value.at >= DAY) {
        entries.delete(key);
        return;
      }
      return value;
    },
    available(time) {
      if (entries.size < capacity) return true;
      const [key, oldest] = entries.entries().next().value;
      if (time - oldest.at >= DAY) {
        entries.delete(key);
        warned = false;
        return true;
      }
      if (!warned) console.warn("Channel Hub: session limit reached, using fixed routes");
      warned = true;
      return false;
    },
    remember(key, entry, time) {
      entry.at = time;
      entries.delete(key);
      entries.set(key, entry);
    },
  };
}
