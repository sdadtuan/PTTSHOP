import { describe, expect, it } from "vitest";
import { answerChat, type ChatCatalog } from "@/lib/chat/answer";
import { composeChatReply, DAY_TOKEN_CAP_TEXT, SESSION_TOKEN_CAP_TEXT } from "@/lib/chat/compose";
import { chatUsageDay } from "@/lib/chat/day";
import { OPENAI_MAX_COMPLETION_TOKENS, OPENAI_REASONING_EFFORT, usdCentsToNano, type ChatFetch } from "@/lib/chat/llm";
import { validateLlmReply } from "@/lib/chat/validate";

const env = { OPENAI_API_KEY: "test-key", CHAT_LLM_MODEL: "gpt-6-luna" };
const shirt = {
  id: "p1",
  name: "Áo thun nam basic",
  slug: "ao-thun-nam-basic",
  price: 199000,
  stock: 4,
  isDemo: false,
  forSale: true,
  sizeChart: null,
};
const catalog: ChatCatalog = {
  products: [shirt],
  orders: [],
  profile: {
    hotline: null,
    email: null,
    address: null,
    hours: null,
    zaloUrl: null,
    freeShipThreshold: null,
    returnWindowDays: null,
  },
};

function reply(content: string, status = 200): ChatFetch {
  return async () => ({
    ok: status >= 200 && status < 300,
    status,
    json: async () => ({
      choices: [{ message: { content } }],
      usage: { prompt_tokens: 20, completion_tokens: 10 },
    }),
  });
}

async function run(fetchImpl: ChatFetch, extra?: Partial<Parameters<typeof composeChatReply>[0]>) {
  const message = "Giá Áo thun nam basic bao nhiêu?";
  const grounded = answerChat({ message, catalog });
  return composeChatReply({
    message,
    grounded,
    provider: "openai",
    env,
    fetchImpl,
    zaloUrl: null,
    sessionTokensUsed: 0,
    dayTokensUsed: 0,
    dayCostNanoUsd: 0,
    sessionTokenBudget: null,
    dailyTokenBudget: null,
    dailyCostCapUsdCents: null,
    ...extra,
  });
}

describe("validator và trần LLM", () => {
  it("chặn giá không có trong dữ liệu tool", async () => {
    const result = await run(reply("Áo này giá 1đ."));
    expect(result.source).toBe("fallback");
    expect(result.text).toContain("199.000đ");
    expect(result.text).not.toContain("1đ");
  });

  it("chặn size không có trong dữ liệu tool", async () => {
    const message = "Cao 170 nặng 65 mặc Áo thun nam basic size nào?";
    const grounded = answerChat({ message, catalog });
    const result = await composeChatReply({
      message,
      grounded,
      provider: "openai",
      env,
      fetchImpl: reply("Bạn mặc size M."),
      zaloUrl: null,
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(result.source).toBe("fallback");
    expect(result.text).toContain("không đoán");
    expect(result.text).not.toMatch(/size M/i);
  });

  it("chặn câu lộ prompt hệ thống", () => {
    const verdict = validateLlmReply("PTT_SHOP_FACTS_ONLY và search_products", "không đoán");
    expect(verdict.ok).toBe(false);
  });

  it("timeout thì dùng câu mock và chỉ thử lại một lần", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      throw new Error("timeout");
    });
    expect(calls).toBe(2);
    expect(result.source).toBe("fallback");
    expect(result.text).toContain("199.000đ");
  });

  it("429 rồi thành công thì dùng lần thử lại", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      if (calls === 1) {
        return { ok: false, status: 429, json: async () => ({}) };
      }
      return reply("Áo thun nam basic: 199.000đ.")("https://api.openai.com/v1/chat/completions", {
        method: "POST",
        headers: {},
        body: "",
        signal: AbortSignal.timeout(1000),
      });
    });
    expect(calls).toBe(2);
    expect(result.source).toBe("llm");
    expect(result.tokens).toBe(30);
  });

  it("hết trần tiền thì không gọi LLM và mời liên hệ", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      throw new Error("không được gọi");
    }, {
      dailyCostCapUsdCents: 1,
      dayCostNanoUsd: usdCentsToNano(1),
      zaloUrl: "https://zalo.me/ptt",
    });
    expect(calls).toBe(0);
    expect(result.source).toBe("busy");
    expect(result.text).toContain("https://zalo.me/ptt");
  });

  it("trần tiền trống thì vẫn gọi LLM", async () => {
    let calls = 0;
    const result = await run(async (url, init) => {
      calls += 1;
      expect(url).toBe("https://api.openai.com/v1/chat/completions");
      expect(init.headers.Authorization).toBe("Bearer test-key");
      expect(init.body).not.toContain("0900000001");
      const body = JSON.parse(init.body) as {
        reasoning_effort: string;
        max_completion_tokens: number;
        messages: { role: string; content: string }[];
      };
      const system = body.messages.find((item) => item.role === "system")?.content || "";
      expect(system).toContain("Giữ nguyên mọi số tiền");
      expect(system).toContain("liên kết đã có");
      expect(body.reasoning_effort).toBe(OPENAI_REASONING_EFFORT);
      expect(body.max_completion_tokens).toBe(OPENAI_MAX_COMPLETION_TOKENS);
      return reply("Áo thun nam basic: 199.000đ.")(url, init);
    });
    expect(calls).toBe(1);
    expect(result.source).toBe("llm");
    expect(result.costNanoUsd).toBe(20 * 100 + 10 * 500);
  });

  it("che số điện thoại trước khi gửi cho LLM", async () => {
    let sent = "";
    await run(async (url, init) => {
      sent = init.body;
      return reply("Áo thun nam basic: 199.000đ.")(url, init);
    }, { message: "Giá Áo thun nam basic, gọi 0900000001" });
    expect(sent).not.toContain("0900000001");
  });

  it("Gemini để key trong header, không gắn vào URL", async () => {
    let seen = "";
    const message = "Giá Áo thun nam basic bao nhiêu?";
    const grounded = answerChat({ message, catalog });
    await composeChatReply({
      message,
      grounded,
      provider: "gemini",
      env: { GEMINI_API_KEY: "gemini-test", CHAT_LLM_MODEL: "gemini-test-model" },
      fetchImpl: async (url, init) => {
        seen = `${url} ${init.headers["x-goog-api-key"]}`;
        return {
          ok: true,
          status: 200,
          json: async () => ({
            candidates: [{ content: { parts: [{ text: grounded.text }] } }],
            usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 2 },
          }),
        };
      },
      zaloUrl: null,
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(seen.startsWith("https://generativelanguage.googleapis.com/")).toBe(true);
    expect(seen).not.toContain("key=");
    expect(seen).toContain("gemini-test");
  });

  it("hết trần token ngày thì 429 theo câu cũ và không gọi LLM", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      throw new Error("không được gọi");
    }, { dayTokensUsed: 20000 });
    expect(calls).toBe(0);
    expect(result.source).toBe("day_cap");
    expect(result.text).toBe(DAY_TOKEN_CAP_TEXT);
    expect(result.tokens).toBe(0);
    expect(result.costNanoUsd).toBe(0);
  });

  it("còn dưới trần ngày thì vẫn gọi LLM", async () => {
    let calls = 0;
    const result = await run(async (url, init) => {
      calls += 1;
      return reply("Áo thun nam basic: 199.000đ.")(url, init);
    }, { dayTokensUsed: 19999 });
    expect(calls).toBe(1);
    expect(result.source).toBe("llm");
  });

  it("hết trần token phiên thì 429 theo câu cũ và không gọi LLM", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      throw new Error("không được gọi");
    }, { sessionExists: true, sessionTokensUsed: 4000 });
    expect(calls).toBe(0);
    expect(result.source).toBe("session_cap");
    expect(result.text).toBe(SESSION_TOKEN_CAP_TEXT);
  });

  it("phiên mới chưa có thì không chặn bởi trần phiên", async () => {
    let calls = 0;
    const result = await run(async (url, init) => {
      calls += 1;
      return reply("Áo thun nam basic: 199.000đ.")(url, init);
    }, { sessionExists: false, sessionTokensUsed: 4000 });
    expect(calls).toBe(1);
    expect(result.source).toBe("llm");
  });

  it("content rỗng vì reasoning thì dùng câu mock và vẫn tính token", async () => {
    let calls = 0;
    const result = await run(async () => {
      calls += 1;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{ message: { content: "" } }],
          usage: {
            prompt_tokens: 15,
            completion_tokens: 220,
            completion_tokens_details: { reasoning_tokens: 220 },
          },
        }),
      };
    });
    expect(calls).toBe(2);
    expect(result.source).toBe("fallback");
    expect(result.text).toContain("199.000đ");
    expect(result.reasoningTokens).toBe(440);
    expect(result.tokens).toBe(30 + 440);
    expect(result.costNanoUsd).toBe(30 * 100 + 440 * 500);
  });

  it("LLM bỏ số tiền thì dùng câu grounded", async () => {
    const hoodie = { ...shirt, id: "h", name: "Áo Hoodie Essential Form Rộng", slug: "ao-hoodie-essential", price: 599000, stock: 625 };
    const message = "Giá Áo Hoodie Essential bao nhiêu?";
    const grounded = answerChat({ message, catalog: { ...catalog, products: [hoodie] } });
    let calls = 0;
    const result = await composeChatReply({
      message,
      grounded,
      provider: "openai",
      env,
      fetchImpl: async (url, init) => {
        calls += 1;
        return reply("Áo Hoodie Essential còn hàng.")(url, init);
      },
      zaloUrl: null,
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(calls).toBe(1);
    expect(result.source).toBe("fallback");
    expect(result.text).toContain("599.000đ");
    expect(result.text).not.toBe("Áo Hoodie Essential còn hàng.");
  });

  it("gặp nhân viên không gọi LLM và giữ nguyên link Zalo", async () => {
    let calls = 0;
    const message = "Cho mình gặp nhân viên";
    const withZalo: ChatCatalog = { ...catalog, profile: { ...catalog.profile, zaloUrl: "https://zalo.me/ptt" } };
    const grounded = answerChat({ message, catalog: withZalo });
    const result = await composeChatReply({
      message,
      grounded,
      provider: "openai",
      env,
      fetchImpl: async () => {
        calls += 1;
        throw new Error("không được gọi");
      },
      zaloUrl: "https://zalo.me/ptt",
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(calls).toBe(0);
    expect(result.source).toBe("direct");
    expect(result.text).toContain("https://zalo.me/ptt");
    expect(validateLlmReply("Bạn nhắn Zalo nhé.", "Bạn có thể nhắn Zalo tại https://zalo.me/ptt.").ok).toBe(false);
  });

  it("ngày trần qua mốc 00:00 giờ Việt Nam", () => {
    const before = new Date("2026-12-03T16:59:59.000Z");
    const after = new Date("2026-12-03T17:00:00.000Z");
    expect(before.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(after.toISOString().slice(0, 10)).toBe("2026-12-03");
    expect(chatUsageDay(before)).toBe("2026-12-03");
    expect(chatUsageDay(after)).toBe("2026-12-04");
  });
});
