import { readFileSync } from "fs";
import path from "path";
import { describe, expect, it } from "vitest";
import { answerChat, type ChatCatalog, type ChatProduct } from "@/lib/chat/answer";
import { composeChatReply } from "@/lib/chat/compose";
import type { ChatFetch } from "@/lib/chat/llm";
import type { ConsultProduct } from "@/lib/chat/consult";

const migration = readFileSync(
  path.resolve("prisma/migrations/20261207120000_chat_consult/migration.sql"),
  "utf8",
);

const profile = {
  hotline: null,
  email: null,
  address: null,
  hours: null,
  zaloUrl: null as string | null,
  freeShipThreshold: 1_000_000 as number | null,
  returnWindowDays: null as number | null,
};

function product(input: {
  name: string;
  slug: string;
  price: number;
  stock?: number;
  color?: string;
  size?: string;
  isDemo?: boolean;
  forSale?: boolean;
  status?: string;
  occasions?: string[];
  styles?: string[];
  materials?: string[];
  fit?: string | null;
}): ChatProduct {
  const stock = input.stock ?? 4;
  const detail: ConsultProduct["advisoryDetail"] = input.status ? {
    status: input.status,
    occasions: input.occasions || [],
    styles: input.styles || [],
    materials: input.materials || [],
    fit: input.fit,
  } : null;
  return {
    id: input.slug,
    name: input.name,
    slug: input.slug,
    price: input.price,
    stock,
    isDemo: input.isDemo === true,
    forSale: input.forSale !== false,
    sizeChart: null,
    imageUrl: `/media/${input.slug}.jpg`,
    variants: [{ color: input.color || "Đen", size: input.size || "M", price: input.price, stock, purchasable: true }],
    advisoryDetail: detail?.status === "approved" ? { ...detail, status: "approved" } : detail,
  };
}

function catalog(products: ChatProduct[], freeShipThreshold: number | null = 1_000_000): ChatCatalog {
  return { products, orders: [], profile: { ...profile, freeShipThreshold } };
}

const play = product({
  name: "Áo thun đi chơi",
  slug: "ao-thun-di-choi",
  price: 250_000,
  color: "Đen",
  size: "M",
  status: "approved",
  occasions: ["play"],
  styles: ["basic"],
  materials: ["Cotton"],
  fit: "regular",
});
const pricey = product({
  name: "Áo sơ mi lịch sự",
  slug: "ao-so-mi",
  price: 450_000,
  color: "Đen",
  size: "M",
  status: "approved",
  occasions: ["play"],
  styles: ["basic"],
  materials: ["Cotton"],
});

describe("tư vấn T2", () => {
  it("migration chỉ thêm cột có mặc định", () => {
    expect(migration).toContain('ADD COLUMN "consultEnabled" BOOLEAN NOT NULL DEFAULT false');
    expect(migration).toContain(`ADD COLUMN "profile" JSONB NOT NULL DEFAULT '{}'`);
    expect(migration).toContain(`ADD COLUMN "stage" TEXT NOT NULL DEFAULT 'explore'`);
    const statements = migration.split(";").map((item) => item.trim()).filter(Boolean);
    expect(statements.some((item) => /^(UPDATE|DELETE|INSERT)\b/i.test(item))).toBe(false);
    expect(statements.every((item) => item.startsWith("--") || item.startsWith("ALTER TABLE"))).toBe(true);
  });

  it("tắt consultEnabled thì câu cũ không thành câu hỏi nhu cầu", () => {
    const reply = answerChat({ message: "Đi chơi", catalog: catalog([play]) });
    expect(reply.intent).toBe("answer");
    expect(reply.cards ?? []).toEqual([]);
    expect(reply.text).not.toContain("Mặc vào dịp nào");
  });

  it("hỏi tối đa hai ý và bỏ qua ý đã nói", () => {
    const first = answerChat({ message: "Tư vấn giúp mình", consultEnabled: true, catalog: catalog([play, pricey]) });
    expect(first.intent).toBe("consult_ask");
    expect(first.chips).toEqual(["Cho mình", "Làm quà", "Đi làm", "Đi chơi", "Tập", "Ở nhà", "Xem luôn"]);
    expect(first.text).toContain("mua cho ai");
    expect(first.text).toContain("dịp nào");
    const second = answerChat({
      message: "Cho mình đi chơi",
      consultEnabled: true,
      consultProfile: first.profile,
      catalog: catalog([play, pricey]),
    });
    expect(second.intent).toBe("consult_ask");
    expect(second.chips).not.toContain("Đi chơi");
    expect(second.chips).toContain("Basic");
    expect(second.chips).toContain("Đen");
    expect(second.profile?.recipient).toBe("self");
    expect(second.profile?.occasion).toBe("play");
  });

  it("xem luôn gợi ý với phần đã biết và bỏ demo, nháp, hết hàng", () => {
    const products = [
      play,
      pricey,
      product({ name: "Áo nháp", slug: "ao-nhap", price: 200_000, status: "draft", occasions: ["play"], styles: ["basic"], materials: ["Cotton"] }),
      product({ name: "Áo ẩn", slug: "ao-an", price: 200_000, isDemo: true, status: "approved", occasions: ["play"], styles: ["basic"] }),
      product({ name: "[DEMO] Áo thun", slug: "ao-nhan-demo", price: 200_000, status: "approved", occasions: ["play"], styles: ["basic"] }),
      product({ name: "Áo slug", slug: "demo-ao", price: 200_000, status: "approved", occasions: ["play"], styles: ["basic"] }),
      product({ name: "Áo hết", slug: "ao-het", price: 200_000, stock: 0, status: "approved", occasions: ["play"], styles: ["basic"] }),
      product({ name: "Áo đi làm", slug: "ao-di-lam", price: 220_000, status: "approved", occasions: ["work"], styles: ["basic"], materials: ["Kaki"] }),
    ];
    const reply = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { recipient: "self", occasion: "play", style: "basic", color: "đen", size: "M", budgetMax: 300_000 },
      catalog: catalog(products),
    });
    expect(reply.intent).toBe("consult_recommend");
    expect(reply.cards?.map((card) => card.slug)).toEqual(["ao-thun-di-choi", "ao-di-lam"]);
    expect(reply.cards?.[0]).toMatchObject({
      name: "Áo thun đi chơi",
      price: 250_000,
      href: "/san-pham/ao-thun-di-choi",
      sizes: ["M"],
      reason: "Khớp đi chơi, basic, form vừa. Chất liệu Cotton.",
    });
    expect(reply.cards?.[1]?.reason.startsWith("Gợi ý thêm.")).toBe(true);
    expect(reply.cards?.[1]?.reason).toContain("Khớp basic");
    expect(reply.cards?.[1]?.reason).not.toContain("đi làm");
    expect(reply.cards?.[1]?.reason).toContain("Chất liệu Kaki.");
    expect(reply.text).not.toMatch(/mã giảm|SALE|giảm còn/i);
  });

  it("đủ mẫu đúng dịp thì không lấy mẫu sai dịp dù rẻ hơn", () => {
    const products = [
      play,
      product({ name: "Áo thun thứ hai", slug: "ao-thun-2", price: 260_000, status: "approved", occasions: ["play"], styles: ["basic"], materials: ["Cotton"], fit: "regular" }),
      product({ name: "Áo thun thứ ba", slug: "ao-thun-3", price: 270_000, status: "approved", occasions: ["play"], styles: ["basic"], materials: ["Cotton"], fit: "loose" }),
      product({ name: "Áo đi làm rẻ", slug: "ao-di-lam-re", price: 100_000, status: "approved", occasions: ["work"], styles: ["formal"], materials: ["Kaki"], fit: "regular" }),
    ];
    const reply = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { occasion: "play", style: "basic" },
      catalog: catalog(products),
    });
    expect(reply.cards?.map((card) => card.slug)).toEqual(["ao-thun-di-choi", "ao-thun-2", "ao-thun-3"]);
    expect(reply.cards?.every((card) => !card.reason.startsWith("Gợi ý thêm"))).toBe(true);
    expect(reply.text).toContain("3 mẫu");
  });

  it("chưa đủ mẫu đúng thì lấp bằng mẫu ít khớp và ghi gợi ý thêm", () => {
    const reply = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { occasion: "play" },
      catalog: catalog([
        play,
        product({ name: "Áo đi làm", slug: "ao-di-lam", price: 220_000, status: "approved", occasions: ["work"], styles: ["formal"], materials: ["Kaki"], fit: "regular" }),
      ]),
    });
    expect(reply.cards?.map((card) => card.slug)).toEqual(["ao-thun-di-choi", "ao-di-lam"]);
    expect(reply.cards?.[0]?.reason).toBe("Khớp đi chơi, form vừa. Chất liệu Cotton.");
    expect(reply.cards?.[1]?.reason).toBe("Gợi ý thêm. Đang bán và còn hàng. Chất liệu Kaki.");
    expect(reply.text).toContain("1 mẫu");
  });

  it("chưa nói dịp thì không bịa dịp trên thẻ", () => {
    const reply = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { asks: 1 },
      catalog: catalog([
        play,
        product({ name: "Áo polo", slug: "ao-polo", price: 349_000, status: "approved", occasions: ["work"], styles: ["formal"], materials: ["Pique cotton"], fit: "regular" }),
        product({ name: "Áo hoodie", slug: "ao-hoodie", price: 599_000, status: "approved", occasions: ["play"], styles: ["relaxed"], materials: ["Nỉ cotton"], fit: "regular" }),
      ]),
    });
    expect(reply.cards?.map((card) => card.slug)).toEqual(["ao-thun-di-choi", "ao-polo", "ao-hoodie"]);
    expect(reply.cards?.[1]?.reason).toBe("Đang bán và còn hàng. Chất liệu Pique cotton.");
    expect(reply.cards?.some((card) => /đi làm|đi chơi|Khớp/.test(card.reason))).toBe(false);
  });

  it("không có mẫu khớp thì nói thật", () => {
    const reply = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { occasion: "party", color: "đỏ" },
      catalog: catalog([play]),
    });
    expect(reply.intent).toBe("consult_none");
    expect(reply.cards).toEqual([]);
    expect(reply.text).toContain("chưa thấy sản phẩm");
    expect(reply.text).toContain("gặp nhân viên");
  });

  it("đắt quá chỉ đưa mẫu rẻ hơn và mức freeship thật", () => {
    const reply = answerChat({
      message: "Đắt quá",
      consultEnabled: true,
      consultProfile: { occasion: "play", style: "basic", color: "đen", size: "M", lastPrice: 450_000 },
      catalog: catalog([play, pricey]),
    });
    expect(reply.intent).toBe("consult_price");
    expect(reply.cards?.map((card) => card.price)).toEqual([250_000]);
    expect(reply.text).toContain("không giảm giá");
    expect(reply.text).toContain("không có mã khuyến mãi");
    expect(reply.text.replace(/\D/g, "")).toContain("1000000");
    expect(reply.text).not.toMatch(/mã giảm|SALE/i);
  });

  it("tư vấn size khi bật consult vẫn giữ câu thiếu bảng size", () => {
    const reply = answerChat({
      message: "Tư vấn size",
      consultEnabled: true,
      contextProductSlug: "ao-thun-di-choi",
      catalog: catalog([play]),
    });
    expect(reply.intent).toBe("size_no_chart");
    expect(reply.text).toBe("Chưa có bảng size, bạn nhắn Zalo để được tư vấn, mình không đoán số đo.");
    expect(reply.cards ?? []).toEqual([]);
  });

  it("LLM thêm giá hoặc mã giảm thì giữ câu gốc và vẫn trả thẻ do code dựng", async () => {
    const grounded = answerChat({
      message: "Xem luôn",
      consultEnabled: true,
      consultProfile: { occasion: "play", style: "basic", color: "đen", size: "M", budgetMax: 300_000 },
      catalog: catalog([play]),
    });
    const fetchImpl: ChatFetch = async () => ({
      ok: true,
      status: 200,
      json: async () => ({
        choices: [{ message: { content: "Giảm còn 99.000đ, dùng mã giảm SALE." } }],
        usage: { prompt_tokens: 20, completion_tokens: 12 },
      }),
    });
    const llm = await composeChatReply({
      message: "Xem luôn",
      grounded,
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
    expect(llm.source).toBe("fallback");
    expect(llm.text).toBe(grounded.text);
    expect(llm.cards).toEqual(grounded.cards);
    expect(llm.text).not.toContain("99.000");
    expect(llm.text).not.toContain("SALE");
  });

  it("consult bật và stylist true thì vẫn suggest_outfit", () => {
    const reply = answerChat({
      message: "áo đơn giản đi làm",
      stylist: true,
      consultEnabled: true,
      catalog: catalog([play]),
    });
    expect(reply.tool).toBe("suggest_outfit");
    expect(reply.cards?.length).toBeGreaterThan(0);
  });

  it("consult bật và hỏi đơn đã giao chưa thì lookup_order", () => {
    const reply = answerChat({
      message: "đơn đã giao chưa",
      consultEnabled: true,
      catalog: catalog([play]),
    });
    expect(reply.tool).toBe("lookup_order");
  });

  it("consult bật, không stylist, áo đơn giản đi làm thì tư vấn chứ không tra đơn", () => {
    const reply = answerChat({
      message: "áo đơn giản đi làm",
      consultEnabled: true,
      catalog: catalog([play]),
    });
    expect(reply.tool).toBe("consult");
    expect(reply.intent.startsWith("consult_")).toBe(true);
    expect(reply.tool).not.toBe("lookup_order");
  });
});
