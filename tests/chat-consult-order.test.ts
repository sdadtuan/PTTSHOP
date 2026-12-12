import { describe, expect, it } from "vitest";
import { answerChat, type ChatCatalog, type ChatProduct } from "@/lib/chat/answer";

const profile = { hotline: null, email: null, address: null, hours: null, zaloUrl: null as string | null, freeShipThreshold: 1_000_000 as number | null, returnWindowDays: null as number | null };

function item(name: string, slug: string, price: number): ChatProduct {
  return {
    id: slug, name, slug, price, stock: 4, isDemo: false, forSale: true, sizeChart: null, imageUrl: `/media/${slug}.jpg`,
    variants: [{ color: "Đen", size: "M", price, stock: 4, purchasable: true }],
    advisoryDetail: { status: "approved", occasions: ["play"], styles: ["basic"], materials: ["Cotton"], fit: "regular" },
  } as ChatProduct;
}

const catalog: ChatCatalog = { products: [item("Áo thun đi chơi", "ao-thun", 250_000), item("Áo sơ mi", "so-mi", 450_000)], orders: [], profile };

function route(message: string, consultEnabled: boolean) {
  return answerChat({ message, consultEnabled, catalog }).tool;
}

describe("thứ tự tư vấn và hỏi giá/tồn khi bật tư vấn", () => {
  it.each(["Cho mình hỏi giá", "Áo thun đen giá bao nhiêu", "Áo thun còn hàng không"])("%s vẫn trả giá/tồn", (message) => {
    expect(route(message, true)).toBe("get_product");
    expect(route(message, true)).toBe(route(message, false));
  });

  it("câu mở tư vấn và câu trả lời nhu cầu vẫn vào tư vấn", () => {
    for (const message of ["Tư vấn giúp mình", "Đi làm", "Dưới 300k", "Xem luôn"]) expect(route(message, true)).toBe("consult");
  });

  it("tắt tư vấn thì không vào tư vấn", () => {
    for (const message of ["Tư vấn giúp mình", "Đi làm"]) expect(route(message, false)).not.toBe("consult");
  });

  it("câu vừa tìm vừa có nhu cầu vẫn vào tư vấn, trước nhánh tìm", () => {
    expect(route("Tìm áo thun đi chơi", true)).toBe("consult");
  });
});
