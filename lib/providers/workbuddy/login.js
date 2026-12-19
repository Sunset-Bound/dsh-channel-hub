import { loopbackRequest, writeJson } from "../../shared/http.js";

const TTL = 900_000;
const sessions = new Map();

// One active grant per mounted account. Never use state as a global lookup key.
export function invalidateLogin(id) {
  const session = sessions.get(id);
  if (session?.writing) return false;
  sessions.delete(id);
  return true;
}

export function loginHandlers({ id, client, region, signIn, available = () => true, now = Date.now }) {
  const owner = Symbol(id);
  const current = () => sessions.get(id);
  const valid = (session) => current() === session && available() && session.until > now();
  function route(method, run) {
    return async (req, res) => {
      const reply = (status, code = 200) => writeJson(res, code, { ok: code === 200, status });
      if (req.method !== method) return reply("method", 405);
      if (!loopbackRequest(req)) return reply("forbidden", 403);
      try {
        await run(req, res, reply);
      } catch {
        reply("failed", 502);
      }
    };
  }
  return {
    dispose() {
      if (current()?.owner === owner) invalidateLogin(id);
    },
    start: route("POST", async (_, res, reply) => {
      if (!available() || !invalidateLogin(id)) return reply("blocked", 409);
      const session = { owner, until: now() + TTL };
      sessions.set(id, session);
      try {
        const { state, authUrl } = await client.startLogin(region);
        const url = new URL(authUrl);
        if (
          url.protocol !== "https:" ||
          url.username ||
          url.password ||
          typeof state !== "string" ||
          !/^[\w-]{8,64}$/.test(state)
        )
          throw Error();
        if (!valid(session)) return reply("expired", 409);
        session.state = state;
        writeJson(res, 200, { ok: true, state, authUrl: url.href, expiresInMs: session.until - now() });
      } finally {
        if (!session.state && current() === session) sessions.delete(id);
      }
    }),
    cancel: route("POST", async (req, _, reply) => {
      const state = new URL(req.url, "http://localhost").searchParams.get("state");
      if (!state || current()?.owner !== owner || current().state !== state) return reply("unknown");
      return invalidateLogin(id) ? reply("cancelled") : reply("committing", 409);
    }),
    poll: route("GET", async (req, res, reply) => {
      const state = new URL(req.url, "http://localhost").searchParams.get("state");
      const session = current();
      if (!state || session?.owner !== owner || session.state !== state) return reply("unknown");
      if (!valid(session)) {
        invalidateLogin(id);
        return reply("expired");
      }
      if (session.pending) return reply("waiting");
      session.pending = true;
      try {
        const result = await client.pollLogin(state, region);
        if (!valid(session)) return reply("expired");
        if (result.status !== "ready") return reply("waiting");
        session.writing = true;
        writeJson(res, 200, await signIn(result));
      } finally {
        session.pending = false;
        if (session.writing && current() === session) sessions.delete(id);
      }
    }),
  };
}
