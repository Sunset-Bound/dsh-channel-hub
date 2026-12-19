// One entry per call id. The same id can occur in old and resumed histories.
// A missing name poisons all fragments of that id, even when a result precedes it.
const CALL = 1,
  RESULT = 2,
  INVALID = 4,
  PAIR = CALL | RESULT;
const validId = (value) => typeof value === "string" && value !== "";

export function repairToolPairing(body, logger) {
  const messages = body.messages;
  if (!Array.isArray(messages)) return;
  let pairs,
    unmatched = 0,
    malformed = false;
  function record(id, flag) {
    pairs ??= new Map();
    const prev = pairs.get(id) ?? 0;
    const next = prev | flag;
    if (prev === next) return;
    if (!prev) unmatched++;
    if (next === PAIR) unmatched--;
    pairs.set(id, next);
  }
  for (const message of messages) {
    if (message?.role === "tool" && validId(message.tool_call_id)) record(message.tool_call_id, RESULT);
    const calls = message?.tool_calls;
    if (!Array.isArray(calls)) continue;
    for (const call of calls) {
      if (!validId(call?.id)) {
        if (message.role === "assistant") malformed = true;
        continue;
      }
      const name = call.function && typeof call.function === "object" ? call.function.name : call.name;
      if (typeof name !== "string" || !name.trim()) {
        malformed = true;
        record(call.id, CALL | INVALID);
      } else record(call.id, CALL);
    }
  }
  // Most turns need no rewrite. Keep the original array and nested objects.
  if (!malformed && !unmatched) return;
  const repaired = [];
  let orphan = 0,
    invalid = 0,
    dangling = 0;
  for (const message of messages) {
    if (message?.role === "tool" && validId(message.tool_call_id)) {
      const flags = pairs?.get(message.tool_call_id) ?? 0;
      if (!(flags & CALL)) {
        orphan++;
        continue;
      }
      if (flags & INVALID) {
        invalid++;
        continue;
      }
    }
    if (message?.role !== "assistant" || !Array.isArray(message.tool_calls)) {
      repaired.push(message);
      continue;
    }
    const kept = message.tool_calls.filter((call) => pairs?.get(call?.id) === PAIR);
    dangling += message.tool_calls.length - kept.length;
    if (kept.length)
      repaired.push(kept.length === message.tool_calls.length ? message : { ...message, tool_calls: kept });
    else {
      const { tool_calls, ...rest } = message;
      const content = rest.content;
      if (typeof content === "string" || Array.isArray(content) ? content.length > 0 : content != null)
        repaired.push(rest);
    }
  }
  if (orphan + invalid + dangling) {
    body.messages = repaired;
    logger?.warn?.("WorkBuddy 历史修复，孤立结果 " + orphan + "，无效调用 " + dangling + "，对应结果 " + invalid);
  }
}
