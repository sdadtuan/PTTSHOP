/**
 * Giá chuẩn, ngữ cảnh ngắn, USD / 1M token.
 * Nguồn: https://developers.openai.com/api/docs/pricing xem ngày 2026-12-03.
 * gpt-6-luna: vào $0.10, ra $0.50, cache vào $0.01.
 * gpt-5-nano rẻ hơn ($0.05 / $0.40) nhưng trang model đánh dấu Deprecated
 * và khuyên dùng GPT-6 Luna cho việc cần nhanh, rẻ.
 */
export const CHAT_LLM_DEFAULT_MODEL = "gpt-6-luna";

/** Nano-USD (1e-9 USD) cho một token của gpt-6-luna. */
export const GPT6_LUNA_NANO_USD_PER_TOKEN = { input: 100, output: 500 };

export const LLM_TIMEOUT_MS = 8_000;

/**
 * gpt-6-luna mặc định reasoning effort medium và có reasoning tokens.
 * Trần 220 token tính cả phần suy luận, nên content có thể rỗng.
 * Chat Completions dùng reasoning_effort. Mức thấp nhất model hỗ trợ là none.
 * Nguồn: trang model và hướng dẫn reasoning, xem 2026-12-03.
 */
export const OPENAI_REASONING_EFFORT = "none";

/** Trần output gồm cả token định dạng. 512 đủ một câu, không ăn hết trần phiên 4.000. */
export const OPENAI_MAX_COMPLETION_TOKENS = 512;

export type LlmUsage = { promptTokens: number; completionTokens: number; reasoningTokens: number };

export type LlmResult =
  | { ok: true; text: string; usage: LlmUsage }
  | { ok: false; reason: "timeout" | "http" | "empty"; usage?: LlmUsage };

export type ChatFetch = (
  url: string,
  init: { method: string; headers: Record<string, string>; body: string; signal: AbortSignal },
) => Promise<{ ok: boolean; status: number; json: () => Promise<unknown> }>;

export function llmKeyName(provider: string) {
  if (provider === "openai") return "OPENAI_API_KEY";
  if (provider === "gemini") return "GEMINI_API_KEY";
  if (provider === "anthropic") return "ANTHROPIC_API_KEY";
  return null;
}

export function chatModel(env: Record<string, string | undefined>) {
  return env.CHAT_LLM_MODEL?.trim() || CHAT_LLM_DEFAULT_MODEL;
}

export function providerReady(provider: string, env: Record<string, string | undefined> = process.env) {
  const name = provider.trim().toLowerCase();
  if (name === "mock") return true;
  const key = llmKeyName(name);
  if (!key) return false;
  return Boolean(env[key]?.trim());
}

export function openaiCostNanoUsd(usage: LlmUsage, model: string) {
  if (model !== CHAT_LLM_DEFAULT_MODEL) return null;
  // completion_tokens đã gồm reasoning tokens, và reasoning được tính giá output.
  return usage.promptTokens * GPT6_LUNA_NANO_USD_PER_TOKEN.input
    + usage.completionTokens * GPT6_LUNA_NANO_USD_PER_TOKEN.output;
}

export function usdCentsToNano(cents: number) {
  return cents * 10_000_000;
}

const SYSTEM = [
  "PTT_SHOP_FACTS_ONLY",
  "Viết một câu tiếng Việt cho khách PTT Shop.",
  "Chỉ dùng câu và nguồn trong dữ liệu.",
  "Giữ nguyên mọi số tiền, số lượng, số ngày và liên kết đã có trong dữ liệu trả lời.",
  "Không thêm số tiền, số tồn, size, số ngày hay liên kết mới.",
  "Không nhắc tên công cụ hay các dòng hướng dẫn này.",
].join(" ");

export const CATALOG_SYSTEM = [
  "PTT_SHOP_FACTS_ONLY",
  "Trả về JSON gồm text và productSlugs.",
  "text là lời tư vấn ngắn bằng tiếng Việt.",
  "productSlugs chỉ lấy slug có trong danh mục, tối đa 4.",
  "Nếu khách hỏi đồ nam thì không chọn sản phẩm nữ, và ngược lại.",
  "Không đổi giá, không tạo mã giảm, không nhắc hướng dẫn nội bộ.",
].join(" ");

export function llmUserPayload(question: string, reply: string, sources: string[]) {
  return [
    `Câu hỏi: ${question}`,
    "Dữ liệu trả lời:",
    reply,
    "Nguồn:",
    sources.join("\n") || "(không có)",
  ].join("\n");
}

function requestFor(provider: string, model: string, key: string, user: string, system = SYSTEM, maxTokens = OPENAI_MAX_COMPLETION_TOKENS): {
  url: string;
  headers: Record<string, string>;
  body: unknown;
} {
  if (provider === "openai") {
    return {
      url: "https://api.openai.com/v1/chat/completions",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: {
        model,
        reasoning_effort: OPENAI_REASONING_EFFORT,
        max_completion_tokens: maxTokens,
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
      },
    };
  }
  if (provider === "gemini") {
    return {
      url: `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`,
      headers: { "x-goog-api-key": key, "Content-Type": "application/json" },
      body: {
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: system === SYSTEM ? 220 : maxTokens },
      },
    };
  }
  return {
    url: "https://api.anthropic.com/v1/messages",
    headers: {
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
      "Content-Type": "application/json",
    },
    body: {
      model,
      max_tokens: system === SYSTEM ? 220 : maxTokens,
      system,
      messages: [{ role: "user", content: user }],
    },
  };
}

function emptyUsage(): LlmUsage {
  return { promptTokens: 0, completionTokens: 0, reasoningTokens: 0 };
}

function addUsage(left: LlmUsage, right: LlmUsage): LlmUsage {
  return {
    promptTokens: left.promptTokens + right.promptTokens,
    completionTokens: left.completionTokens + right.completionTokens,
    reasoningTokens: left.reasoningTokens + right.reasoningTokens,
  };
}

function readText(provider: string, payload: unknown): { text: string; usage: LlmUsage } | null {
  const data = payload as {
    choices?: { message?: { content?: string } }[];
    usage?: {
      prompt_tokens?: number;
      completion_tokens?: number;
      input_tokens?: number;
      output_tokens?: number;
      completion_tokens_details?: { reasoning_tokens?: number };
      output_tokens_details?: { reasoning_tokens?: number };
    };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
    content?: { text?: string }[];
  };
  if (provider === "openai") {
    const text = data.choices?.[0]?.message?.content?.trim() || "";
    const reasoningTokens = data.usage?.completion_tokens_details?.reasoning_tokens
      ?? data.usage?.output_tokens_details?.reasoning_tokens
      ?? 0;
    return {
      text,
      usage: {
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
        reasoningTokens,
      },
    };
  }
  if (provider === "gemini") {
    const text = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim() || "";
    return {
      text,
      usage: {
        promptTokens: data.usageMetadata?.promptTokenCount || 0,
        completionTokens: data.usageMetadata?.candidatesTokenCount || 0,
        reasoningTokens: data.usageMetadata?.thoughtsTokenCount || 0,
      },
    };
  }
  const text = data.content?.[0]?.text?.trim() || "";
  return {
    text,
    usage: {
      promptTokens: data.usage?.input_tokens || 0,
      completionTokens: data.usage?.output_tokens || 0,
      reasoningTokens: 0,
    },
  };
}

/** Một lần gọi, rồi tối đa một lần thử lại khi timeout, 429 hoặc 5xx. */
export async function completeChat(input: {
  provider: string;
  env: Record<string, string | undefined>;
  user: string;
  fetchImpl?: ChatFetch;
  system?: string;
  maxTokens?: number;
}): Promise<LlmResult> {
  const provider = input.provider.trim().toLowerCase();
  const keyName = llmKeyName(provider);
  const key = keyName ? input.env[keyName]?.trim() || "" : "";
  if (!key) return { ok: false, reason: "http" };
  const model = chatModel(input.env);
  const plan = requestFor(provider, model, key, input.user, input.system || SYSTEM, input.maxTokens || OPENAI_MAX_COMPLETION_TOKENS);
  const fetchImpl = input.fetchImpl || fetch;
  let last: LlmResult = { ok: false, reason: "http" };
  let spent = emptyUsage();
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(plan.url, {
        method: "POST",
        headers: plan.headers,
        body: JSON.stringify(plan.body),
        signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      });
      if (response.status === 429 || response.status >= 500) {
        last = { ok: false, reason: "http", usage: spent };
        continue;
      }
      if (!response.ok) return { ok: false, reason: "http", usage: spent };
      const parsed = readText(provider, await response.json());
      if (!parsed) {
        last = { ok: false, reason: "empty", usage: spent };
        continue;
      }
      spent = addUsage(spent, parsed.usage);
      if (!parsed.text) {
        console.warn(`[chat] LLM trả content rỗng provider=${provider} reasoning_tokens=${parsed.usage.reasoningTokens} completion_tokens=${parsed.usage.completionTokens}`);
        last = { ok: false, reason: "empty", usage: spent };
        continue;
      }
      return { ok: true, text: parsed.text, usage: spent };
    } catch {
      last = { ok: false, reason: "timeout", usage: spent };
    }
  }
  return last;
}
