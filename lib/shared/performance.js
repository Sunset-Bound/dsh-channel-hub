// Bounded, process-local statistics. Never store payloads or account material.
const series = new Map();
const limit = 256;
const clean = (value) => (typeof value === "string" && /^[\w.:@/+~-]{1,128}$/.test(value) ? value : "other");
const count = (n) => (Number.isSafeInteger(n) && n >= 0 ? n : undefined);
const sum = (list) => list.reduce((a, b) => a + b, 0);
function percentile(values, p) {
  if (!values.length) return null;
  const sorted = values.slice().sort((a, b) => a - b);
  return Math.round(sorted[Math.ceil(p * values.length) - 1] * 10) / 10;
}
function bucket(provider, model) {
  const id = clean(provider),
    name = clean(model),
    key = id + "|" + name;
  let row = series.get(key);
  if (!row) {
    if (series.size >= limit) {
      const free = [...series].find(([, r]) => !r.active);
      if (free) series.delete(free[0]);
      else return { provider: id, model: name, active: 0, samples: [], minute: [], failures: 0, until: 0 };
    }
    row = { provider: id, model: name, active: 0, samples: [], minute: [], failures: 0, until: 0 };
  }
  series.delete(key);
  series.set(key, row);
  return row;
}
function trim(row, now) {
  while (row.minute.length && row.minute[0].at <= now - 60) row.minute.shift();
}
export function startMeasurement(provider, model, start = performance.now()) {
  const row = bucket(provider, model);
  row.active++;
  let firstText, lastText, visible = 0, maxMode, first,
    last,
    usage,
    end = false;
  return {
    contextMode(value) { maxMode = value; },
    text(now = performance.now(), text = "") {
      // The first chunk was already present when the clock started.
      if (firstText === undefined) firstText = now;
      else for (const char of text) visible++;
      lastText = now;
    },
    content(now = performance.now()) {
      first ??= now;
      last = now;
    },
    usage(value) {
      if (value && typeof value === "object")
        usage = {
          input: count(value.prompt_tokens),
          output: count(value.completion_tokens),
          cache: count(value.prompt_tokens_details?.cached_tokens),
        };
    },
    finish(outcome, now = performance.now(), wall = Date.now()) {
      if (end) return;
      end = true;
      row.active--;
      if (outcome === "cancelled") return;
      if (outcome === "ok" && first === undefined) outcome = "empty";
      const ok = outcome === "ok";
      const output = usage?.output;
      const speed = ok && output > 1 && last - first >= 20 ? ((output - 1) * 1000) / (last - first) : undefined;
      const span = lastText - firstText;
      const cps = ok && span >= 500 && visible >= 200 ? visible * 1000 / span : undefined;
      const sample = {
        cps,
        at: wall, maxMode, firstText: firstText === undefined ? undefined : firstText - start,
        outcome,
        first: first === undefined ? undefined : first - start,
        duration: now - start,
        speed,
        ...usage,
      };
      row.samples.push(sample);
      if (row.samples.length > 64) row.samples.shift();
      const at = Math.floor(wall / 1000);
      trim(row, at);
      if (ok && output !== undefined) {
        if (row.minute.at(-1)?.at !== at) row.minute.push({ at, tokens: 0 });
        row.minute.at(-1).tokens += output;
      }
      if (ok) {
        row.failures = 0;
        row.until = 0;
      } else if (outcome === "auth") row.until = wall + 300000;
      else if (outcome === "limited") row.until = wall + 60000;
      else if (++row.failures >= 3) row.until = wall + 60000;
    },
  };
}
export function summarizePerformance(row, now = Date.now()) {
  trim(row, Math.floor(now / 1000));
  const samples = row.samples.filter((s) => s.at > now - 3600000),
    ok = samples.filter((s) => s.outcome === "ok");
  const ttft = ok.map((s) => s.first).filter(Number.isFinite);
  const visible = ok.map(s => s.cps).filter(Number.isFinite);
  const speeds = ok.map((s) => s.speed).filter(Number.isFinite);
  const inputs = ok.filter((s) => s.input !== undefined),
    outputs = ok.filter((s) => s.output !== undefined);
  const cacheable = ok.filter((s) => s.input > 0 && s.cache <= s.input);
  const last = samples.at(-1);
  return {
    provider: row.provider,
    model: row.model,
    active: row.active,
    requests: samples.length,
    successes: ok.length,
    last: last?.outcome ?? null,
    updated: last?.at ?? null,
    health: row.until > now ? "cooldown" : !last ? "new" : last.outcome === "ok" ? "healthy" : "degraded",
    maxMode: last?.maxMode,
    text50: percentile(ok.map(s => s.firstText).filter(Number.isFinite), 0.5),
    ttft50: percentile(ttft, 0.5),
    ttft95: percentile(ttft, 0.95),
    duration50: percentile(
      ok.map((s) => s.duration),
      0.5,
    ),
    duration95: percentile(
      ok.map((s) => s.duration),
      0.95,
    ),
    cps: percentile(visible, 0.5),
    textSamples: visible.length,
    tps: percentile(speeds, 0.5),
    speedSamples: speeds.length,
    tpm: row.minute.length ? sum(row.minute.map((s) => s.tokens)) : null,
    trend: samples.slice(-16).map((s) => (s.outcome === "ok" ? Math.round(s.first) : null)),
    input: inputs.length ? sum(inputs.map((s) => s.input)) : null,
    output: outputs.length ? sum(outputs.map((s) => s.output)) : null,
    reported: ok.filter((s) => s.output !== undefined).length,
    cachePercent: cacheable.length
      ? Math.round((1000 * sum(cacheable.map((s) => s.cache))) / sum(cacheable.map((s) => s.input))) / 10
      : null,
  };
}
export function performanceSnapshot(now = Date.now()) {
  return [...series.values()]
    .map((r) => summarizePerformance(r, now))
    .filter((r) => r.active || r.requests)
    .reverse();
}
export function measureRoute(provider, model) {
  const r = series.get(clean(provider) + "|" + clean(model));
  return r ? summarizePerformance(r) : undefined;
}
export function resetProvider(id) {
  for (const [key, row] of series) if (row.provider === id) series.delete(key);
}
export function resetPerformance() {
  for (const [key, row] of series) if (!row.active) series.delete(key);
}
