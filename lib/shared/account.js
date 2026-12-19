// Same validation runs in the browser and at the write boundary.
export const MAX_ACCOUNT_BYTES = 64 * 1024;
export function parseAccount(kind, raw, region) {
  if (typeof raw !== "string" || new TextEncoder().encode(raw).length > MAX_ACCOUNT_BYTES)
    return { error: "too-large" };
  let data;
  try {
    data = JSON.parse(raw.trim());
  } catch {
    return { error: "bad-json" };
  }
  if (!data || Array.isArray(data) || typeof data !== "object") return { error: "bad-json" };
  const present = (value) => typeof value === "string" && !!value.trim();
  if (kind === "workbuddy") {
    const auth = data.auth && typeof data.auth === "object" ? data.auth : data;
    if (!present(auth.accessToken)) return { error: "no-access-token" };
    const domain = typeof auth.domain === "string" ? auth.domain.trim().toLowerCase() : "";
    const actual = domain === "workbuddy.ai" || domain.endsWith(".workbuddy.ai") ? "global" : "cn";
    if (region && actual !== region) return { error: "region-mismatch" };
  } else if (kind === "trae") {
    if (!present(data.token)) return { error: "invalid-trae-config" };
    const parts = data.token.split(".");
    if (parts.length === 3) {
      // A declared expiry is useful for input feedback. It does not establish authenticity.
      try {
        const { exp } = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
        if (Number.isFinite(exp) && exp * 1000 < Date.now()) return { error: "expired-token" };
      } catch {
        /* Opaque tokens remain supported. */
      }
    }
  } else return { error: "unknown-channel" };
  return { data };
}
