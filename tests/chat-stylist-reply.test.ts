import { describe, expect, it } from "vitest";
import { answerChat, type ChatCatalog, type ChatProduct } from "@/lib/chat/answer";
import { composeChatReply } from "@/lib/chat/compose";
import type { ChatFetch } from "@/lib/chat/llm";
import { validateLlmReply } from "@/lib/chat/validate";

const profile = {
  hotline: null,
  email: null,
  address: null,
  hours: null,
  zaloUrl: null,
  freeShipThreshold: null,
  returnWindowDays: null,
};

function product(input: {
  name: string;
  slug: string;
  price: number;
  gender?: string;
  occasions?: string[];
  sizeChart?: ChatProduct["sizeChart"];
}): ChatProduct {
  return {
    id: input.slug,
    name: input.name,
    slug: input.slug,
    price: input.price,
    stock: 4,
    isDemo: false,
    forSale: true,
    sizeChart: input.sizeChart ?? null,
    imageUrl: `/media/${input.slug}.jpg`,
    variants: [{ color: "Đen", size: "M", price: input.price, stock: 4, purchasable: true }],
    advisoryDetail: input.gender
      ? {
          status: "approved",
          occasions: input.occasions || [],
          styles: ["basic"],
          materials: ["Cotton"],
          fit: "regular",
          gender: input.gender,
          seasons: ["all"],
        }
      : null,
  };
}

const nam = product({ name: "Áo Thun Nam Basic", slug: "ao-thun-nam-basic", price: 259_000, gender: "male", occasions: ["play"] });
const nu = product({ name: "Áo Thun Nữ Basic", slug: "ao-thun-nu-basic", price: 259_000, gender: "female", occasions: ["play"] });
const kaki = product({ name: "Quần Kaki Năng Động", slug: "quan-kaki", price: 399_000, gender: "male", occasions: ["work"] });
const polo = product({ name: "Áo Polo Essential", slug: "ao-polo-essential", price: 349_000, gender: "male", occasions: ["work"] });

const catalog: ChatCatalog = {
  products: [nam, nu, kaki, polo],
  orders: [],
  profile,
};

function names(cards: { name: string }[] | undefined) {
  return (cards || []).map((card) => card.name).join(" | ");
}

describe("trợ lý phối đồ và câu hỏi tự nhiên", () => {
  it("áo thun nam phối với gì không gợi ý đồ nữ và trả thẻ sản phẩm", async () => {
    const grounded = answerChat({
      message: "áo thun nam phối với gì",
      stylist: true,
      consultEnabled: true,
      catalog,
    });
    const reply = await composeChatReply({
      message: "áo thun nam phối với gì",
      grounded,
      catalog,
      provider: "mock",
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(reply.text).not.toMatch(/Áo Thun Nữ Basic|Có thể phối với/);
    expect(names(reply.cards)).not.toContain("Áo Thun Nữ Basic");
    expect(reply.cards?.length).toBeGreaterThan(0);
    expect(reply.cards?.every((card) => card.href === `/san-pham/${card.slug}` && card.price > 0)).toBe(true);
    expect(reply.cards?.some((card) => card.slug === "ao-thun-nu-basic")).toBe(false);
  });

  it("cao 1m70 muốn phối đồ đi làm không bị đẩy sang nhánh size", () => {
    const reply = answerChat({
      message: "mình cao 1m70 muốn phối đồ đi làm",
      stylist: true,
      consultEnabled: true,
      catalog,
    });
    expect(reply.tool).not.toBe("suggest_size");
    expect(reply.intent).not.toBe("size_no_chart");
    expect(reply.text).not.toContain("Chưa có bảng size");
    expect(reply.text).not.toContain("nhắn Zalo");
    expect(reply.cards?.length).toBeGreaterThan(0);
    expect(reply.text.toLowerCase()).toMatch(/đi làm|phối/);
    expect(names(reply.cards)).not.toContain("Áo Thun Nữ Basic");
  });

  it("hỏi áo sơ mi nam đi làm thì không hỏi vòng và báo rõ khi chưa có", () => {
    const reply = answerChat({
      message: "shop có áo sơ mi nam đi làm không",
      consultEnabled: true,
      catalog,
    });
    expect(reply.text).not.toContain("Bạn mua cho ai?");
    expect(reply.text.toLowerCase()).toMatch(/chưa có|không có|sơ mi/);
    expect(reply.cards?.some((card) => /nữ/i.test(card.name))).toBe(false);
  });

  it("đơn đã giao chưa vẫn đi nhánh tra đơn", () => {
    const reply = answerChat({
      message: "đơn đã giao chưa",
      stylist: true,
      consultEnabled: true,
      catalog,
    });
    expect(reply.tool).toBe("lookup_order");
  });

  it("hỏi size một sản phẩm chưa có bảng size vẫn trả nhánh size", () => {
    const reply = answerChat({
      message: "Áo Thun Nam Basic size nào?",
      contextProductSlug: "ao-thun-nam-basic",
      catalog,
    });
    expect(reply.tool).toBe("suggest_size");
    expect(reply.intent).toBe("size_no_chart");
    expect(reply.text).toBe("Chưa có bảng size, bạn nhắn Zalo để được tư vấn, mình không đoán số đo.");
  });

  it("LLM chọn slug thật thì trả thẻ, slug bịa thì giữ câu đã lọc", async () => {
    const grounded = answerChat({
      message: "áo thun nam phối với gì",
      stylist: true,
      catalog,
    });
    const fetchImpl: ChatFetch = async (_url, init) => {
      expect(init.body).toContain("ao-thun-nam-basic");
      expect(init.body).toContain("quan-kaki");
      return {
        ok: true,
        status: 200,
        json: async () => ({
          choices: [{
            message: {
              content: JSON.stringify({
                text: "Áo thun nam có thể phối với quần kaki đi làm.",
                productSlugs: ["ao-thun-nam-basic", "quan-kaki", "ao-thun-nu-basic", "ao-bia"],
              }),
            },
          }],
          usage: { prompt_tokens: 40, completion_tokens: 20 },
        }),
      };
    };
    const reply = await composeChatReply({
      message: "áo thun nam phối với gì",
      grounded,
      catalog,
      provider: "openai",
      env: { OPENAI_API_KEY: "test-key", CHAT_LLM_MODEL: "gpt-6-luna" },
      fetchImpl,
      sessionTokensUsed: 0,
      dayTokensUsed: 0,
      dayCostNanoUsd: 0,
      sessionTokenBudget: null,
      dailyTokenBudget: null,
      dailyCostCapUsdCents: null,
    });
    expect(reply.cards?.some((card) => card.slug === "ao-thun-nu-basic")).toBe(false);
    expect(reply.cards?.some((card) => card.slug === "ao-bia")).toBe(false);
    expect(reply.text).not.toContain("ao-bia");
    if (reply.source === "llm") {
      expect(reply.cards?.map((card) => card.slug)).toEqual(["ao-thun-nam-basic", "quan-kaki"]);
      expect(reply.text).toContain("quần kaki");
    } else {
      expect(reply.cards?.length).toBeGreaterThan(0);
    }
  });

  it("câu tư vấn tự nhiên không bị validator cũ chặn chỉ vì khác câu gốc", () => {
    const verdict = validateLlmReply(
      "Áo thun nam basic phối với quần kaki sẽ gọn khi đi làm.",
      "Có thể phối với Áo Thun Nam Basic.",
      { catalogText: "Áo Thun Nam Basic 259000\nQuần Kaki Năng Động 399000", allowNatural: true },
    );
    expect(verdict.ok).toBe(true);
  });
});
