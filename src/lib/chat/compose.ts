import {
  estimateTokens,
  maskChatText,
  tokenBudget,
  type ChatAnswer,
  type ChatCatalog,
} from "@/lib/chat/answer";
import {
  chatModel,
  completeChat,
  openaiCostNanoUsd,
  providerReady,
  usdCentsToNano,
  llmUserPayload,
  CATALOG_SYSTEM,
  type ChatFetch,
} from "@/lib/chat/llm";
import { cardsForSlugs, catalogLinesForLlm } from "@/lib/chat/recommend";
import { parseCatalogReply, validateLlmReply } from "@/lib/chat/validate";

export const SESSION_TOKEN_CAP_TEXT = "Phiên này đã hết lượt.";
export const DAY_TOKEN_CAP_TEXT = "Hôm nay trợ lý đã hết lượt.";

export function busyText(zaloUrl: string | null | undefined) {
  const zalo = zaloUrl?.trim();
  if (zalo) return `Hôm nay trợ lý đang bận. Bạn có thể nhắn Zalo tại ${zalo}.`;
  return "Hôm nay trợ lý đang bận. Bạn để lại lời nhắn tại form liên hệ /lien-he.";
}

export async function composeChatReply(input: {
  message: string;
  grounded: ChatAnswer;
  catalog?: ChatCatalog;
  provider: string;
  env?: Record<string, string | undefined>;
  fetchImpl?: ChatFetch;
  zaloUrl?: string | null;
  sessionExists?: boolean;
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
  const capNano = input.dailyCostCapUsdCents && input.dailyCostCapUsdCents > 0
    ? usdCentsToNano(input.dailyCostCapUsdCents)
    : null;
  const overMoney = capNano != null && input.dayCostNanoUsd >= capNano;
  if (input.dayTokensUsed >= dayCap) {
    return {
      text: DAY_TOKEN_CAP_TEXT,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: 0,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "day_cap" as const,
    };
  }
  if (input.sessionExists && input.sessionTokensUsed + estimate > sessionCap) {
    return {
      text: SESSION_TOKEN_CAP_TEXT,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: 0,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "session_cap" as const,
    };
  }
  if (overMoney) {
    return {
      text: busyText(input.zaloUrl),
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: "handoff",
      chips: [],
      cards: [],
      tokens: 0,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "busy" as const,
    };
  }
  if (input.grounded.tool === "handoff_zalo" || input.grounded.tool === "lookup_order" || input.grounded.tool === "greeting") {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: estimate,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "direct" as const,
    };
  }
  if (provider === "mock" || provider === "") {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: estimate,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "mock" as const,
    };
  }
  if (!providerReady(provider, env)) {
    console.warn(`[chat] ẩn lời LLM vì provider ${provider} chưa có key`);
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: estimate,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "fallback" as const,
    };
  }
  const model = chatModel(env);
  if (capNano != null && openaiCostNanoUsd({ promptTokens: 0, completionTokens: 0, reasoningTokens: 0 }, model) == null) {
    console.warn(`[chat] không gọi LLM vì chưa có bảng giá cho model ${model}`);
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: estimate,
      costNanoUsd: 0,
      reasoningTokens: 0,
      source: "fallback" as const,
    };
  }
  const catalogTurn = Boolean(input.catalog) && (input.grounded.tool === "suggest_outfit" || (input.grounded.cards?.length ?? 0) > 0);
  const allowed = [input.grounded.text, ...input.grounded.citations.map((item) => item.detail)].join("\n");
  const catalogLines = input.catalog ? catalogLinesForLlm(input.catalog) : [];
  const user = catalogTurn
    ? [
        `Câu hỏi: ${maskChatText(input.message)}`,
        "Danh mục đang bán:",
        JSON.stringify(catalogLines),
        "Câu đã lọc:",
        maskChatText(input.grounded.text),
      ].join("\n")
    : llmUserPayload(
        maskChatText(input.message),
        maskChatText(input.grounded.text),
        input.grounded.citations.map((item) => maskChatText(item.detail)),
      );
  const completed = await completeChat({
    provider,
    env,
    user,
    fetchImpl: input.fetchImpl,
    system: catalogTurn ? CATALOG_SYSTEM : undefined,
    maxTokens: catalogTurn ? 512 : undefined,
  });
  if (!completed.ok) {
    const usage = completed.usage;
    const cost = usage ? openaiCostNanoUsd(usage, model) ?? 0 : 0;
    const tokens = usage && usage.promptTokens + usage.completionTokens > 0
      ? usage.promptTokens + usage.completionTokens
      : estimate;
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens,
      costNanoUsd: cost,
      reasoningTokens: usage?.reasoningTokens ?? 0,
      source: "fallback" as const,
    };
  }
  const cost = openaiCostNanoUsd(completed.usage, model) ?? 0;
  const tokens = completed.usage.promptTokens + completed.usage.completionTokens;
  if (catalogTurn && input.catalog) {
    const parsed = parseCatalogReply(completed.text);
    const catalogText = catalogLines.map((item) => `${item.name} ${item.slug} ${item.price ?? ""}`).join("\n");
    const verdict = parsed
      ? validateLlmReply(parsed.text, `${allowed}\n${maskChatText(input.message)}`, { catalogText, allowNatural: true })
      : { ok: false as const, reason: "empty" };
    const cards = parsed ? cardsForSlugs(parsed.productSlugs, input.catalog, input.message) : [];
    if (!verdict.ok || cards.length === 0) {
      return {
        text: input.grounded.text,
        citations: input.grounded.citations,
        tool: input.grounded.tool,
        intent: input.grounded.intent,
        chips: input.grounded.chips ?? [],
        cards: input.grounded.cards ?? [],
        profile: input.grounded.profile,
        stage: input.grounded.stage,
        tokens: tokens || estimate,
        costNanoUsd: cost,
        reasoningTokens: completed.usage.reasoningTokens,
        source: "fallback" as const,
      };
    }
    return {
      text: verdict.text,
      citations: cards.map((card) => ({ source: "product", detail: `${card.slug} price=${card.price}` })),
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards,
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: tokens || estimate,
      costNanoUsd: cost,
      reasoningTokens: completed.usage.reasoningTokens,
      source: "llm" as const,
    };
  }
  const verdict = validateLlmReply(completed.text, allowed);
  if (!verdict.ok) {
    return {
      text: input.grounded.text,
      citations: input.grounded.citations,
      tool: input.grounded.tool,
      intent: input.grounded.intent,
      chips: input.grounded.chips ?? [],
      cards: input.grounded.cards ?? [],
      profile: input.grounded.profile,
      stage: input.grounded.stage,
      tokens: tokens || estimate,
      costNanoUsd: cost,
      reasoningTokens: completed.usage.reasoningTokens,
      source: "fallback" as const,
    };
  }
  return {
    text: verdict.text,
    citations: input.grounded.citations,
    tool: input.grounded.tool,
    intent: input.grounded.intent,
    chips: input.grounded.chips ?? [],
    cards: input.grounded.cards ?? [],
    profile: input.grounded.profile,
    stage: input.grounded.stage,
    tokens: tokens || estimate,
    costNanoUsd: cost,
    reasoningTokens: completed.usage.reasoningTokens,
    source: "llm" as const,
  };
}
