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

export type LlmUsage = { promptTokens: number; completionTokens: number };

export type LlmResult =
  | { ok: true; text: string; usage: LlmUsage }
  | { ok: false; reason: "timeout" | "http" | "empty" };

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
  return usage.promptTokens * GPT6_LUNA_NANO_USD_PER_TOKEN.input
    + usage.completionTokens * GPT6_LUNA_NANO_USD_PER_TOKEN.output;
}

export function usdCentsToNano(cents: number) {
  return cents * 10_000_000;
}

const SYSTEM = [
  "PTT_SHOP_FACTS_ONLY",
  "Viết một câu tiếng Việt cho khách PTT Shop.",
  "Chỉ dùng câu và nguồn trong dữ liệu. Không thêm số tiền, số tồn, size, số ngày hay liên kết.",
  "Không nhắc tên công cụ hay các dòng hướng dẫn này.",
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

function requestFor(provider: string, model: string, key: string, user: string): {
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
        max_completion_tokens: 220,
        messages: [
          { role: "system", content: SYSTEM },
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
        systemInstruction: { parts: [{ text: SYSTEM }] },
        contents: [{ role: "user", parts: [{ text: user }] }],
        generationConfig: { maxOutputTokens: 220 },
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
      max_tokens: 220,
      system: SYSTEM,
      messages: [{ role: "user", content: user }],
    },
  };
}

function readText(provider: string, payload: unknown): { text: string; usage: LlmUsage } | null {
  const data = payload as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; input_tokens?: number; output_tokens?: number };
    candidates?: { content?: { parts?: { text?: string }[] } }[];
    usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number };
    content?: { text?: string }[];
  };
  if (provider === "openai") {
    const text = data.choices?.[0]?.message?.content?.trim() || "";
    return {
      text,
      usage: {
        promptTokens: data.usage?.prompt_tokens || 0,
        completionTokens: data.usage?.completion_tokens || 0,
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
      },
    };
  }
  const text = data.content?.[0]?.text?.trim() || "";
  return {
    text,
    usage: {
      promptTokens: data.usage?.input_tokens || 0,
      completionTokens: data.usage?.output_tokens || 0,
    },
  };
}

/** Một lần gọi, rồi tối đa một lần thử lại khi timeout, 429 hoặc 5xx. */
export async function completeChat(input: {
  provider: string;
  env: Record<string, string | undefined>;
  user: string;
  fetchImpl?: ChatFetch;
}): Promise<LlmResult> {
  const provider = input.provider.trim().toLowerCase();
  const keyName = llmKeyName(provider);
  const key = keyName ? input.env[keyName]?.trim() || "" : "";
  if (!key) return { ok: false, reason: "http" };
  const model = chatModel(input.env);
  const plan = requestFor(provider, model, key, input.user);
  const fetchImpl = input.fetchImpl || fetch;
  let last: LlmResult = { ok: false, reason: "http" };
  for (let attempt = 0; attempt < 2; attempt += 1) {
    try {
      const response = await fetchImpl(plan.url, {
        method: "POST",
        headers: plan.headers,
        body: JSON.stringify(plan.body),
        signal: AbortSignal.timeout(LLM_TIMEOUT_MS),
      });
      if (response.status === 429 || response.status >= 500) {
        last = { ok: false, reason: "http" };
        continue;
      }
      if (!response.ok) return { ok: false, reason: "http" };
      const parsed = readText(provider, await response.json());
      if (!parsed?.text) {
        last = { ok: false, reason: "empty" };
        continue;
      }
      return { ok: true, text: parsed.text, usage: parsed.usage };
    } catch {
      last = { ok: false, reason: "timeout" };
    }
  }
  return last;
}
