// The provider boundary is the only place that depends on DSH's model adapter ABI.
import * as llm from "@deepseek-ai/dsh-llm";
import * as adapters from "@deepseek-ai/dsh-llm-pi-ai";
import * as pi from "@earendil-works/pi-ai";
import * as completions from "@earendil-works/pi-ai/api/openai-completions.lazy";

function required(module, name) {
  const value = module[name] ?? module.default?.[name];
  if (typeof value !== "function") throw new Error("DSH 缺少模型接口 " + name + "，请检查宿主依赖版本");
  return value;
}
export const PiAiAdapter = required(adapters, "PiAiAdapter");
export const resolveRetryPolicy = required(llm, "resolveRetryPolicy");
export const createProvider = required(pi, "createProvider");
export const openAICompletionsApi = required(completions, "openAICompletionsApi");
