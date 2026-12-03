import {
  estimateTokens,
  maskChatText,
  tokenBudget,
  type ChatAnswer,
} from "@/lib/chat/answer";
import {
  chatModel,
  completeChat,
  openaiCostNanoUsd,
  providerReady,
  usdCentsToNano,
  llmUserPayload,
  type ChatFetch,
} from "@/lib/chat/llm";
import { validateLlmReply } from "@/lib/chat/validate";

export function busyText(zaloUrl: string | null | undefined) {
  const zalo = zaloUrl?.trim();
  if (zalo) return `Hôm nay trợ lý đang bận. Bạn có thể nhắn Zalo tại ${zalo}.`;
  return "Hôm nay trợ lý đang bận. Bạn để lại lời nhắn tại form liên hệ /lien-he.";
}

export async function composeChatReply(input: {
  message: string;
  grounded: ChatAnswer;
  provider: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: ChatFetch;
  zaloUrl?: string | null;
  sessionTokensUsed: number;
  dayTokensUsed: number;
  dayCostNanoUsd: number;
  sessionTokenBudget: number | null;
  dailyTokenBudget: number | null;
  dailyCostCapUsdCents: number | null;
}) {
  const env = input.env || process.env;
  const provider = input.provider.trim().toLowerCase();
  const estimate = estimateTokens(input.message) + estimateTokens(input.grounded.text);
  const sessionCap = tokenBudget(input.sessionTokenBudget, 4000);
  const dayCap = tokenBudget(input.dailyTokenBudget, 20000);
  const overTokens = input.sessionTokensUsed + estimate > sessionCap || input.dayTokensUsed + estimate > dayCap;
  const capNano = input.dailyCostCapUsdCents && input.dailyCostCapUsdCents > 0
    ? usdCentsToNano(input.dailyCostCapUsdCents)
    : null;
  const overMoney = capNano != null && input.dayCostNanoUsd >= capNano;
  if (overTokens || overMoney) {
    return {
      text: busyText(input.zaloUrl),
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: 0,
      costNanoUsd: 0,
      source: "busy" as const,
    };
  }
  if (provider === "mock" || provider === "") {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: estimate,
      costNanoUsd: 0,
      source: "mock" as const,
    };
  }
  if (!providerReady(provider, env)) {
    console.warn(`[chat] ẩn lời LLM vì provider ${provider} chưa có key`);
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: estimate,
      costNanoUsd: 0,
      source: "fallback" as const,
    };
  }
  const model = chatModel(env);
  if (capNano != null && openaiCostNanoUsd({ promptTokens: 0, completionTokens: 0 }, model) == null) {
    console.warn(`[chat] không gọi LLM vì chưa có bảng giá cho model ${model}`);
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: estimate,
      costNanoUsd: 0,
      source: "fallback" as const,
    };
  }
  const allowed = [input.grounded.text, ...input.grounded.citations.map((item) => item.detail)].join("\n");
  const user = llmUserPayload(
    maskChatText(input.message),
    maskChatText(input.grounded.text),
    input.grounded.citations.map((item) => maskChatText(item.detail)),
  );
  const completed = await completeChat({ provider, env, user, fetchImpl: input.fetchImpl });
  if (!completed.ok) {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: estimate,
      costNanoUsd: 0,
      source: "fallback" as const,
    };
  }
  const cost = openaiCostNanoUsd(completed.usage, model) ?? 0;
  const tokens = completed.usage.promptTokens + completed.usage.completionTokens;
  const verdict = validateLlmReply(completed.text, allowed);
  if (!verdict.ok) {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      tokens: tokens || estimate,
      costNanoUsd: cost,
      source: "fallback" as const,
    };
  }
  return {
    text: verdict.text,
    citations: input.grounded.citations,
    tool: input.grounded.tool,
    tokens: tokens || estimate,
    costNanoUsd: cost,
    source: "llm" as const,
  };
}
