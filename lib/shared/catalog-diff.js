export function catalogIssue(message = "") {
  if (/session_dead|http (401|403)|expired|未登录|过期/i.test(message)) return "auth";
  if (/soft_rate|http 429/i.test(message)) return "limited";
  if (/fetch failed|timeout|timed out|network|ECONN|ENOTFOUND|超时/i.test(message)) return "network";
  if (/catalog|empty list|JSON|parse/i.test(message)) return "format";
  return "upstream";
}

/**
 * 一家渠道的档位签名：把该模型声明的档位集合变成可比较的字符串。
 *
 * `undefined`（该模型连档位概念都没有）与 `[]`（声明了但为空）是**不同**的
 * 签名 —— 前者变成"支持思考了/没了"这类实质变化，后者只是声明清空。
 */
export function effortSignature(efforts) {
  if (!Array.isArray(efforts)) return "\u0000none";
  return efforts.length === 0 ? "" : [...efforts].sort().join(",");
}

/**
 * 算两份目录快照的差异。
 *
 * @param before 刷新前的模型条目数组（至少含 id）
 * @param after  刷新后的模型条目数组
 * @param effortsOf `(entry) => string[] | undefined`，从条目提取档位集合
 * @returns `{ added, removed, count, efforts: { changed, gained, lost } }`
 *   · changed: [{ id, from, to }]，签名变化且前后都存在（含"从无到有"）
 *   · gained/lost: 仅"变成支持/不再支持"的 id（签名从 "" 到非空、或反之）
 */
export function diffCatalog(before, after, effortsOf) {
  const beforeIds = before.map((entry) => entry.id);
  const afterIds = after.map((entry) => entry.id);
  const beforeById = new Map(before.map((entry) => [entry.id, entry]));
  const afterById = new Map(after.map((entry) => [entry.id, entry]));
  const changed = [], contextChanged = [], ratesChanged = [];
  const gained = [];
  const lost = [];
  for (const [id, entry] of afterById) {
    const old = beforeById.get(id);
    if (old === undefined) continue; // 新增模型走 added，不重复报档位
    if (old.contextWindow !== entry.contextWindow || old.maxTokens !== entry.maxTokens ||
        JSON.stringify(old.contextWindowByGroup) !== JSON.stringify(entry.contextWindowByGroup)) contextChanged.push(id);
    if (["rate", "rateDiscount", "rateActivity"].some(key => old[key] !== entry[key])) ratesChanged.push(id);
    const from = effortSignature(effortsOf(old));
    const to = effortSignature(effortsOf(entry));
    if (from === to) continue;
    changed.push({ id, from, to });
    if (from === "" && to !== "") gained.push(id);
    if (from !== "" && to === "") lost.push(id);
  }
  return {
    added: afterIds.filter((id) => !beforeById.has(id)),
    removed: beforeIds.filter((id) => !afterById.has(id)),
    count: afterIds.length, contextChanged, ratesChanged,
    efforts: { changed, gained, lost },
  };
}
