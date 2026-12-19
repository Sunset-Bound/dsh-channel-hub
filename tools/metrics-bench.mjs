// Identical fixed-time samples, no accounts or vendor APIs.
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
const { startMeasurement, performanceSnapshot } = await import(
  pathToFileURL(resolve(process.argv[2] || ".", "lib/shared/performance.js"))
);
const now = 1000000;
for (let i = 0; i < 100; i++)
  for (let j = 0; j < 64; j++) {
    const m = startMeasurement("trae", "m" + i, 0);
    m.content(100 + j);
    m.content(2000);
    m.usage({ completion_tokens: 80, prompt_tokens: 900, prompt_tokens_details: { cached_tokens: 150 } });
    m.finish("ok", 2200, now - 64 + j);
  }
const samples = [];
for (let i = 0; i < 220; i++) {
  const start = performance.now();
  const rows = performanceSnapshot(now);
  if (rows.length !== 100 || rows[0].requests !== 64) throw Error("Incomplete data");
  if (i >= 20) samples.push(performance.now() - start);
}
samples.sort((a, b) => a - b);
console.log("100 series / 64 samples each, warm snapshots, milliseconds", { p50: samples[99], p95: samples[189] });
