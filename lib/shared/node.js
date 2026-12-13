import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";

/** 读干请求体。返回 `Buffer`（调用方自己 decode/parse）。 */
export async function readBody(req) {
  const chunks = [];
  for await (const chunk of req) chunks.push(chunk);
  return Buffer.concat(chunks);
}

/** 凭据巡检的默认间隔：30 秒。 */
const CREDENTIAL_POLL_MS = 30000;
/** 允许的最小间隔：100ms（再小就是在空转）。 */
const MIN_POLL_MS = 100;
/** 允许的最大间隔：1 天。 */
const MAX_POLL_MS = 86400000;

/**
 * 配置里的 `pollIntervalMs` 夹到合法区间。
 *
 * 非数字或小于下限一律回落到默认 30s；大于上限按上限截断 ——
 * 上限存在的意义是"别设成一周，那样凭据轮换后渠道会长时间不可用"。
 */
export function pollInterval(config) {
  const override = config?.pollIntervalMs;
  if (!Number.isFinite(override) || override < MIN_POLL_MS) return CREDENTIAL_POLL_MS;
  return Math.min(override, MAX_POLL_MS);
}

/**
 * 把渠道状态写进 `$DSH_HOME/<filename>`，附一个 ISO 时间戳。
 *
 * 两个渠道此前各有一份逐字相同的实现，唯一差别是文件名 —— 所以文件名是参数，
 * 其余（时间戳格式、缩进、落盘失败的处理）只有这一份。
 *
 * **落盘失败不抛**：这个文件是诊断用的，写不进去不该让渠道本身失败。
 * 但也**不静默**：以前是空 `catch {}`，于是"状态文件过期"这种最容易被误判成
 * "渠道没在跑"的现象没有任何线索。现在至少留一行日志。
 *
 * @param {{filename: string, patch: object, logger?: {warn?: Function}}} options
 */
export function writeState(options) {
  const { filename, patch, logger } = options;
  try {
    const path = join(resolveDshHome(), filename);
    writeFileSync(path, `${JSON.stringify({ ...patch, at: new Date().toISOString() }, null, 2)}\n`, "utf8");
  } catch (error) {
    logger?.warn?.(`dsh-connect: 状态文件 ${filename} 写入失败（渠道本身不受影响）`, error);
  }
}
