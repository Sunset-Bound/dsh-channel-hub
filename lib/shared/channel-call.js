// Shared by this plugin's authenticated panel and provider registrations.
// No internal HTTP, session headers or provider credentials in this dispatcher.
const operations = new Map();

export function bindChannel(path, action) {
  if (!/^\/plugins\/dsh-(?:trae|workbuddy)-connect(?:\/[1-9]\d{0,2})?\/(?:status|checkin)$/.test(path))
    throw new Error("Invalid channel operation");
  if (operations.has(path)) throw new Error("Duplicate channel operation");
  const entry = { action, pending: new Map() };
  operations.set(path, entry);
  return () => {
    if (operations.get(path) === entry) operations.delete(path);
  };
}

export async function channelCall(path, method = "GET", timeoutMs = 15000) {
  const entry = operations.get(path);
  if (!entry) throw new Error("渠道尚未加载，请重启 DSH");
  if (method !== "GET" && !(method === "POST" && path.endsWith("/checkin"))) throw new Error("Method not allowed");
  // A timeout stops the caller waiting. The operation retains its lock until settled.
  let task = entry.pending.get(method);
  if (!task) {
    task = Promise.resolve()
      .then(() => entry.action(method))
      .finally(() => entry.pending.delete(method));
    entry.pending.set(method, task);
  }
  let timer;
  try {
    return await Promise.race([
      task,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error("渠道响应超时")), timeoutMs);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

export async function mapChannels(items, action) {
  const results = new Array(items.length);
  let cursor = 0;
  async function worker() {
    while (cursor < items.length) {
      const i = cursor++;
      results[i] = await action(items[i]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(items.length, 4) }, worker));
  return results;
}
