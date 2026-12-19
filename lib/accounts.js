import { existsSync } from "node:fs";
import { join } from "node:path";
import { resolveDshHome } from "@deepseek-ai/dsh-home-paths";
import { allChannels } from "./channel-registry.js";
import { atomicWrite, removeSlot } from "./shared/storage.js";
import { parseAccount } from "./shared/account.js";
import { invalidateLogin } from "./providers/workbuddy/login.js";

export function authTargets(channels = allChannels()) {
  const dir = join(resolveDshHome(), "connect-auth");
  const env = (name) => {
    const value = process.env[name];
    return typeof value === "string" && value.trim() !== "" ? value.trim() : undefined;
  };
  const targets = Object.create(null);
  for (const channel of channels) {
    if (channel.kind === "workbuddy") {
      const slot = /^workbuddy(\d+)$/.exec(channel.id)?.[1];
      const envPath = slot === undefined ? undefined : env(`WORKBUDDY${slot}_AUTH_FILE`);
      targets[channel.id] = {
        kind: "workbuddy",
        region: channel.region,
        // 注册表 id 与凭据文件名一一对应；老 compose 的环境变量仍然优先。
        external: !!envPath,
        path: envPath ?? join(dir, `${channel.id}.json`),
        source: `connect-auth/${channel.id}.json`,
        hint: `粘贴宿主导出的 ${channel.displayName} 明文快照（JSON，含 auth.accessToken）`,
      };
      continue;
    }
    if (channel.kind === "trae") {
      targets[channel.id] = {
        kind: "trae",
        // 槽位 1 是 connect-auth/trae.json（历史路径）；附加槽位用 <id>.json，
        // 与注册表 id 一一对应 —— 删槽位时不用猜哪个文件属于它。
        path: join(dir, `${channel.id}.json`),
        source: `connect-auth/${channel.id}.json`,
        hint: "请使用已获授权的 Trae 账号 JSON 配置",
      };
      continue;
    }
  }
  return targets;
}

/** 统一认证目录（`authTargets` 与下面这几个判定必须用同一个）。 */
export function authDir() {
  return join(resolveDshHome(), "connect-auth");
}

export function candidatePaths(channelId, targets = authTargets()) {
  const target = targets[channelId];
  const paths = typeof target?.path === "string" ? [target.path] : [];
  /**
   * workbuddy 的**扫码登录**把凭据写进插件自有副本 `$DSH_HOME/.<id>-auth.json`，
   * 而不是 `connect-auth/<id>.json`（后者是「粘贴」的落点）。两者都是合法凭据来源，
   * 判定"这个槽位在不在用"必须都算上 —— 只看 connect-auth 会把纯扫码进来的账号
   * 当成空闲槽位：渠道页看不到它、一键签到也漏掉它，但它其实**已经登录**，
   * 直接打它的 status 路由就是 `signed-in`。这跟 README「扫码会接管这个槽位」
   * 的语义是矛盾的。
   */
  if (typeof channelId === "string" && /^workbuddy\d+$/.test(channelId)) {
    paths.push(join(resolveDshHome(), `.${channelId}-auth.json`));
  }
  return paths;
}

/**
 * 该槽位是否**已配置**（凭据文件存在）。
 *
 * 这是"这个渠道在不在用"的唯一判据：空槽位的 provider 一样会被注册、
 * 一样会回 `signed-out`，只能靠它把空位从渠道列表里剔除。
 */
export function slotConfigured(channelId, targets) {
  return candidatePaths(channelId, targets).some((path) => existsSync(path));
}

export function importAccount(channel, secret) {
  const target = authTargets()[channel];
  if (!target) return [400, { error: "unknown-channel" }];
  if (target.external) return [409, { error: "external-file-read-only" }];
  if (!secret.trim()) return [400, { error: "empty-secret" }];
  const account = parseAccount(target.kind, secret, target.region);
  if (account.error) return [400, { error: account.error }];
  if (!invalidateLogin(channel)) return [409, { error: "login-in-progress" }];
  try {
    // Browser grants have priority. Retire only the private copy, rolling back on write failure.
    const files = candidatePaths(channel, { [channel]: target }).filter((path) => path !== target.path);
    removeSlot(files, () => atomicWrite(target.path, JSON.stringify(account.data, null, 2) + "\n"));
  } catch {
    return [500, { error: "write-failed" }];
  }
  return [200, { ok: true, targetPath: target.source, note: "已保存到本机，最多 30 秒生效。" }];
}
