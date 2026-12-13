import { existsSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

/** 小模块自行解析 DSH_HOME，避免注册表基础层反向依赖宿主包。 */
function resolveDshHome() {
  const configured = process.env.DSH_HOME?.trim();
  return configured === undefined || configured === "" ? join(homedir(), ".dsh") : configured;
}

//#region 常量

/** 注册表文件名（落在 `$DSH_HOME/` 下，随 ~/.dsh 一起挂载与迁移）。 */
export const REGISTRY_FILENAME = "connect-channels.json";

/** 注册表文档版本；不认识的版本保留原文件，拒绝覆盖。 */
const REGISTRY_VERSION = 1;

export const CHANNEL_KINDS = {
  workbuddy: { multi: true },
  trae: { multi: true },
};

export const DEFAULT_REGISTRY_CHANNELS = [
  { id: "workbuddy1", kind: "workbuddy", displayName: "WorkBuddy 账号 1", region: "cn" },
  { id: "workbuddy2", kind: "workbuddy", displayName: "WorkBuddy 账号 2", region: "cn" },
  { id: "workbuddy3", kind: "workbuddy", displayName: "WorkBuddy 企业版", region: "cn" },
  {
    id: "workbuddy4",
    kind: "workbuddy",
    displayName: "WorkBuddy AI 国际版",
    region: "global",
    followDesktop: false,
  },
  { id: "trae", kind: "trae", displayName: "Trae" },
];

//#endregion

//#region 读取与校验

/** 注册表文件路径。 */
export function registryPath() {
  return join(resolveDshHome(), REGISTRY_FILENAME);
}

/** 渠道 id 的合法形状：小写字母开头，后接小写字母/数字/连字符，≤32 位。 */
const ID_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;

/**
 * workbuddy 渠道的区域白名单：`cn`（WorkBuddy 国区版）/ `global`（WorkBuddy AI 国际版）。
 *
 * 两个产品是独立安装、共享同一个凭据目录（只差 basename），协议相同 —— 所以
 * region 是**渠道属性**，由注册表声明，provider 侧据此派生 `appName` /
 * `desktopFilename` / 上游 base。缺省 `cn`：旧注册表（无此字段）行为不变。
 *
 * 见 variants-CnrmSn0Q.js 的 `VARIANT_REGIONS`。
 */
export const CHANNEL_REGIONS = ["cn", "global"];

/**
 * trae 槽位 id 的形状：第一个槽位是 `trae`，从第二个起 `trae2` / `trae3`…
 * （`trae1` 不接受 —— 同一个槽位只能有一种写法，否则路由与状态文件名会分叉）。
 */
const TRAE_SLOT_PATTERN = /^trae(?:[2-9]|[1-9]\d{1,2})?$/;

/** trae 槽位号：`trae` → 1，`traeN` → N；形状不对返回 undefined。 */
export function traeSlotNumber(id) {
  if (typeof id !== "string") return undefined;
  if (id === "trae") return 1;
  if (!TRAE_SLOT_PATTERN.test(id)) return undefined;
  return Number(/^trae(\d+)$/.exec(id)?.[1]);
}

/**
 * 把一条原始注册表条目收敛成规范形状；形状不对返回 undefined（调用方丢弃）。
 *
 * 读取侧即做完整校验（kind 白名单、workbuddy 编号形状、单例 id === kind）：
 * 注册表文件可能被手写或跨版本拷贝，这里过滤掉的结构性坏条目不需要任何
 * 调用方再兜底；面板 create op（panel.js 的 /auth POST）另有面向用户的
 * 400 报错文案，两边校验规则保持同步。
 */
function normalizeEntry(value) {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  const id = typeof value.id === "string" ? value.id.trim() : "";
  const kind = typeof value.kind === "string" ? value.kind.trim() : "";
  const displayName = typeof value.displayName === "string" ? value.displayName.trim() : "";
  if (!ID_PATTERN.test(id)) return undefined;
  if (!Object.hasOwn(CHANNEL_KINDS, kind)) return undefined;
  if (kind === "workbuddy" && !/^workbuddy[1-9]\d{0,2}$/.test(id)) return undefined;
  if (kind === "trae" && !TRAE_SLOT_PATTERN.test(id)) return undefined;

  // region 只对 workbuddy 有意义（两个产品是独立安装）。认不出的值一律丢弃字段、

  const rawRegion = typeof value.region === "string" ? value.region.trim() : "";
  if (kind === "workbuddy" && rawRegion && !CHANNEL_REGIONS.includes(rawRegion)) return undefined;
  const region = kind === "workbuddy" && CHANNEL_REGIONS.includes(rawRegion) ? rawRegion : undefined;

  const followDesktop = kind === "workbuddy" ? false : undefined;
  return {
    id,
    kind,
    displayName: displayName === "" ? id : displayName,
    ...(region === undefined ? {} : { region }),
    ...(followDesktop === undefined ? {} : { followDesktop }),
    ...(kind === "trae" && typeof value.function === "string" ? { function: value.function.trim() } : {}),
  };
}

function defaultChannelsWithOrphans() {
  const dir = join(resolveDshHome(), "connect-auth");
  const base = DEFAULT_REGISTRY_CHANNELS.map((entry) => ({ ...entry }));
  const known = new Set(base.map((entry) => entry.id));
  // 兼容旧版固定 workbuddy4/5/6 槽位：只有凭据真实存在时才自动收纳，避免空槽位噪音。
  const scan = (dir) => {
    try {
      return readdirSync(dir);
    } catch {
      return [];
    }
  };
  const names = [
    ...scan(dir),
    ...scan(resolveDshHome())
      .filter((f) => /^\.workbuddy\d+-auth\.json$/.test(f))
      .map((f) => f.slice(1, -10) + ".json"),
  ];
  for (const filename of names.sort()) {
    const id = filename.replace(/\.json$/, "");
    if (filename !== id + ".json" || known.has(id)) continue;
    if (/^workbuddy[1-9]\d{0,2}$/.test(id)) base.push({ id, kind: "workbuddy", displayName: id });
    else if (traeSlotNumber(id)) base.push({ id, kind: "trae", displayName: id });
    else continue;
    known.add(id);
  }

  base.sort((a, b) => {
    const na = /^workbuddy(\d+)$/.exec(a.id)?.[1];
    const nb = /^workbuddy(\d+)$/.exec(b.id)?.[1];
    if (na !== undefined && nb !== undefined) return Number(na) - Number(nb);
    if (na !== undefined) return -1;
    if (nb !== undefined) return 1;
    return 0;
  });
  return base;
}

export function readRegistry() {
  const path = registryPath();
  if (!existsSync(path)) return { channels: defaultChannelsWithOrphans(), explicit: false };
  let parsed;
  try {
    parsed = JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return { channels: [], explicit: true, readOnly: true, error: "invalid-registry" };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return { channels: [], explicit: true, readOnly: true, error: "invalid-registry" };
  }
  if (parsed.version !== REGISTRY_VERSION || !Array.isArray(parsed.channels)) {
    return { channels: [], explicit: true, readOnly: true, error: "invalid-registry" };
  }
  const raw = parsed.channels;
  const seen = new Set();
  const channels = [];
  for (const value of raw) {
    const entry = normalizeEntry(value);
    if (!entry || seen.has(entry.id))
      return { channels: [], explicit: true, readOnly: true, error: "invalid-entry" };

    seen.add(entry.id);
    channels.push(entry);
  }
  return { channels, explicit: true };
}

//#endregion

//#region 写入
import { atomicWrite } from "./shared/storage.js";
// Preserve unfamiliar or damaged documents until explicitly repaired.
export function writeRegistry(channels) {
  if (readRegistry().readOnly) throw new Error("渠道注册表不可写，请检查 connect-channels.json");
  const checked = channels.map(normalizeEntry);
  if (checked.some((c) => !c) || new Set(checked.map((c) => c.id)).size !== checked.length)
    throw new Error("Invalid channel list");
  atomicWrite(registryPath(), JSON.stringify({ version: 1, channels: checked }, null, 2) + "\n");
}

//#endregion

//#region 派生

export function channelOf(entry) {
  entry = normalizeEntry(entry);
  if (!entry) return undefined;
  if (entry.kind === "workbuddy") {
    const n = /^workbuddy(\d+)$/.exec(entry.id)?.[1] ?? "0";
    return {
      id: entry.id,
      displayName: entry.displayName,
      provider: entry.id,
      kind: "workbuddy",
      statusPath: `/plugins/dsh-workbuddy-connect/${n}/status`,
      checkinPath: `/plugins/dsh-workbuddy-connect/${n}/checkin`,
      credentialHint: `connect-auth/${entry.id}.json`,
    };
  }
  if (entry.kind === "trae") {
    const slot = traeSlotNumber(entry.id) ?? 1;
    const prefix = slot === 1 ? "/plugins/dsh-trae-connect" : `/plugins/dsh-trae-connect/${slot}`;
    return {
      id: entry.id,
      displayName: entry.displayName,
      provider: entry.id,
      kind: "trae",
      statusPath: `${prefix}/status`,
      checkinPath: `${prefix}/checkin`,
      credentialHint: `connect-auth/${entry.id}.json`,
    };
  }

  return undefined;
}

/**
 * 注册表条目 → trae provider 的槽位配置（lib/index.js 按它 apply 每个实例）。
 *
 * 槽位 1 逐字沿用历史标识：provider id `trae`、`.trae-connect-state.json`、
 * 路由 `/plugins/dsh-trae-connect/status` —— 已装部署的模型选择与状态路径不变。
 * 后续槽位把槽位号编进路由、状态文件与 provider id；凭据统一落在
 * `connect-auth/<id>.json`（与注册表 id 同名，删槽位时不用猜文件）。
 */
export function traeSlotOf(entry) {
  const slot = traeSlotNumber(entry.id);
  if (!slot) throw new TypeError("Invalid Trae slot");
  return {
    channelId: entry.id,
    providerId: entry.id,
    displayName: entry.displayName,
    statusRoute: slot === 1 ? "/plugins/dsh-trae-connect/status" : `/plugins/dsh-trae-connect/${slot}/status`,
    checkinRoute: slot === 1 ? "/plugins/dsh-trae-connect/checkin" : `/plugins/dsh-trae-connect/${slot}/checkin`,
    stateFilename: slot === 1 ? ".trae-connect-state.json" : `.${entry.id}-connect-state.json`,
    function: entry.function,
  };
}

/**
 * 全部渠道（含未配置凭据的空闲槽位）—— 面板认证页与 `/auth` GET 用。
 *
 * 每次调用都重读注册表：注册表是热事实，面板刷新就能看到别的入口
 * （或未来的 CLI）写进来的改动，不依赖进程重启。
 */
export function allChannels() {
  return readRegistry()
    .channels.map((entry) => channelOf(entry))
    .filter((channel) => channel !== undefined);
}

/**
 * 当前注册表里的下一个空闲 workbuddy 槽位号。
 *
 * 添加渠道 UI 用它预填 id（`workbuddy7`），用户可改 —— 但改动要过
 * `^[a-z][a-z0-9-]{0,31}$` 且不与现有 id 冲突。数字连续性不做强制：
 * 删了 7 号再添加，会拿到 8 号而不是复用 7（凭据文件名是按 id 命名的，
 * 复用已删槽位的 id 容易把旧文件的残留当成新渠道的凭据）。
 */
export function nextWorkbuddySlot() {
  const used = new Set(
    readRegistry()
      .channels.filter((entry) => entry.kind === "workbuddy")
      .map((entry) => entry.id),
  );
  for (let n = 1; n <= 999; n += 1) {
    if (!used.has(`workbuddy${n}`)) return n;
  }
  return undefined;
}

/**
 * 当前注册表里的下一个空闲 trae 槽位号（添加渠道表单预填用）。
 *
 * 槽位 1 的 id 是 `trae`，所以空位从 2 起算；删掉 trae2 再添加会拿到 trae3
 * —— 与 workbuddy 一样不复用编号，避免旧凭据文件被新槽位静默继承。
 */
export function nextTraeSlot() {
  const used = new Set(
    readRegistry()
      .channels.filter((entry) => entry.kind === "trae")
      .map((entry) => entry.id),
  );
  if (!used.has("trae")) return 1;
  for (let n = 2; n <= 999; n += 1) {
    if (!used.has(`trae${n}`)) return n;
  }
  return undefined;
}

//#endregion
