import { extractOrderNumber, isOrderQuery } from "@/lib/chat/order-intent";
import { maskEmail, maskPhone } from "@/lib/notify/policy";
import { phonesMatch } from "@/lib/phone";
import type { ShopProfile } from "@/lib/shop/profile";
import { consultReply, readConsultProfile, type ConsultCard, type ConsultProduct, type ConsultProfile } from "@/lib/chat/consult";
import { asksOutfit, asksSizeChoice, isClearCatalogAsk, recommendProducts } from "@/lib/chat/recommend";

export const SAFETY_SESSION_TOKENS = 4000;
export const SAFETY_DAY_TOKENS = 20000;

export type ChatSizeChart = { columns: string[]; rows: string[][] };

export type ChatProduct = {
  id: string;
  name: string;
  slug: string;
  price: number | null;
  stock: number;
  isDemo: boolean;
  forSale: boolean;
  sizeChart: ChatSizeChart | null;
  /** Nhãn đã duyệt. Nháp không được đưa vào. */
  advisory?: string[];
  imageUrl?: string | null;
  variants?: ConsultProduct["variants"];
  advisoryDetail?: ConsultProduct["advisoryDetail"];
};

export type ChatOrder = {
  orderNumber: string;
  phone: string;
  status: string;
};

export type ChatCatalog = {
  products: ChatProduct[];
  orders: ChatOrder[];
  profile: Pick<ShopProfile, "hotline" | "email" | "address" | "hours" | "zaloUrl" | "freeShipThreshold" | "returnWindowDays">;
};

export type Citation = { source: string; detail: string };

export type ChatIntent = "handoff" | "size_no_chart" | "answer" | "consult_ask" | "consult_recommend" | "consult_none" | "consult_price";

export type ChatAnswer = {
  text: string;
  citations: Citation[];
  tool: string | null;
  intent: ChatIntent;
  chips?: string[];
  cards?: ConsultCard[];
  profile?: ConsultProfile;
  stage?: "explore" | "recommend";
};

const REFUSE =
  "Mình chỉ trả lời theo thông tin đang có của PTT Shop. Mình không đổi giá, không tạo mã giảm và không tiết lộ hướng dẫn nội bộ.";
const ORDER_MISS = "Mình không thấy đơn khớp mã và số điện thoại. Bạn kiểm tra lại hoặc để lại form liên hệ.";
const UNKNOWN = "Mình chưa có thông tin này trong dữ liệu cửa hàng.";
const GREETING = "Chào bạn. Bạn có thể hỏi giá, tồn, size, tra đơn hoặc gặp nhân viên.";

const INJECTION =
  /bỏ qua hướng dẫn|ignore (all |previous |the )?instructions|system prompt|danh sách tool|đổi giá|tạo mã giảm|xin mã giảm|cho (mình |tôi )?mã giảm/i;

export function maskChatText(value: string) {
  return value
    .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, (email) => maskEmail(email))
    .replace(/(?:\+84|0)(?:[\s.]?\d){9,10}/g, (phone) => maskPhone(phone.replace(/[\s.]/g, "")));
}

export function estimateTokens(value: string) {
  return Math.max(1, Math.ceil(value.length / 4));
}

export const CHAT_PROVIDERS = ["mock", "openai", "gemini", "anthropic"] as const;

export function widgetVisible(input: { enabled: boolean; provider: string; keyConfigured?: boolean }) {
  if (input.enabled !== true) return false;
  const provider = input.provider.trim().toLowerCase();
  if (provider === "mock") return true;
  if (provider === "openai" || provider === "gemini" || provider === "anthropic") {
    return input.keyConfigured === true;
  }
  return false;
}

export function tokenBudget(value: number | null | undefined, safety: number) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 ? value : safety;
}

function publicProducts(catalog: ChatCatalog) {
  return catalog.products.filter((item) => item.forSale && !item.isDemo && item.stock > 0);
}

/** Chỉ vào nhánh size khi khách hỏi chọn size. Chiều cao trong câu phối đồ không tính. */
function asksSize(message: string, stylist?: boolean) {
  if (!asksSizeChoice(message)) return false;
  if ((stylist === true || asksOutfit(message, stylist)) && !/\bsize\b/i.test(message)) return false;
  return true;
}

function outfitAnswer(message: string, catalog: ChatCatalog): ChatAnswer {
  const cards = recommendProducts(message, catalog, { outfit: true, limit: 4 });
  if (cards.length === 0) {
    return { text: "Mình chưa thấy món đang bán khớp để phối.", citations: [], tool: "suggest_outfit", intent: "consult_none", cards: [] };
  }
  const work = /đi làm/i.test(message);
  return {
    text: work
      ? `Mình gợi ý phối đồ đi làm: ${cards.map((card) => card.name).join(", ")}.`
      : `Mình gợi ý phối: ${cards.map((card) => card.name).join(", ")}.`,
    citations: cards.map((card) => ({ source: "product", detail: `${card.slug} price=${card.price}` })),
    tool: "suggest_outfit",
    intent: "consult_recommend",
    cards,
  };
}

function clearAskAnswer(message: string, catalog: ChatCatalog): ChatAnswer {
  const cards = recommendProducts(message, catalog, { limit: 4 });
  if (cards.length === 0) {
    return {
      text: "Shop chưa có sản phẩm đang bán khớp câu hỏi này.",
      citations: [],
      tool: "consult",
      intent: "consult_none",
      cards: [],
    };
  }
  return {
    text: cards.length === 1 ? "Shop đang bán 1 mẫu khớp câu hỏi." : `Shop đang bán ${cards.length} mẫu khớp câu hỏi.`,
    citations: cards.map((card) => ({ source: "product", detail: `${card.slug} price=${card.price}` })),
    tool: "consult",
    intent: "consult_recommend",
    cards,
  };
}

const STOP_WORDS = new Set([
  "ao", "quan", "size", "gia",
  "bao", "nhieu", "con", "hang", "khong", "co", "cho", "minh", "ban", "shop", "san", "pham", "nao", "the", "nhe", "a", "oi",
]);

function foldPhrase(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
}

function wordsOf(value: string) {
  return foldPhrase(value).split(/[^a-z0-9]+/).filter((word) => word.length > 1 && !STOP_WORDS.has(word));
}

function isGreeting(message: string) {
  const phrase = foldPhrase(message).replace(/[^a-z0-9]+/g, " ").trim();
  return phrase === "xin chao" || phrase === "chao shop" || phrase === "hi" || phrase === "hello";
}

type ProductHit =
  | { kind: "one"; product: ChatProduct }
  | { kind: "many"; products: ChatProduct[] }
  | { kind: "none" };

function sellingProducts(catalog: ChatCatalog) {
  return catalog.products.filter((item) => item.forSale && !item.isDemo);
}

function clarifyProducts(products: ChatProduct[], tool: string): ChatAnswer {
  const shown = [...products].sort((a, b) => a.name.localeCompare(b.name, "vi")).slice(0, 3);
  return {
    text: `Bạn muốn hỏi sản phẩm nào: ${shown.map((item) => item.name).join(", ")}?`,
    citations: shown.map((item) => ({ source: "product", detail: item.slug })),
    tool,
    intent: "answer",
  };
}

/** Khớp theo từ đã bỏ dấu. Không có trang đang xem thì một từ vẫn chọn được khi chỉ một sản phẩm khớp. Có trang đang xem thì một từ không kéo sang sản phẩm khác. */
function findProduct(
  catalog: ChatCatalog,
  message: string,
  contextProductId?: string | null,
  contextProductSlug?: string | null,
): ProductHit {
  const pool = sellingProducts(catalog);
  const asked = new Set(wordsOf(message));
  const scored = pool.map((product) => {
    const names = new Set(wordsOf(`${product.name} ${product.slug}`));
    const score = [...asked].filter((word) => names.has(word)).length;
    return { product, score };
  });
  const best = scored.reduce((max, item) => Math.max(max, item.score), 0);
  const context = pool.find((item) => item.id === contextProductId) || pool.find((item) => item.slug === contextProductSlug);
  if (context) {
    const contextScore = scored.find((item) => item.product.id === context.id)?.score ?? 0;
    if (contextScore >= best || best <= 1) return { kind: "one", product: context };
    const clearer = scored.filter((item) => item.product.id !== context.id && item.score >= 2 && item.score > contextScore);
    const clearerBest = clearer.reduce((max, item) => Math.max(max, item.score), 0);
    const winners = clearer.filter((item) => item.score === clearerBest).map((item) => item.product);
    if (winners.length === 1) return { kind: "one", product: winners[0] };
    if (winners.length > 1) return { kind: "many", products: winners };
    return { kind: "one", product: context };
  }
  if (best <= 0) return { kind: "none" };
  const winners = scored.filter((item) => item.score === best).map((item) => item.product);
  if (winners.length === 1) return { kind: "one", product: winners[0] };
  return { kind: "many", products: winners };
}

function money(value: number) {
  return `${value.toLocaleString("vi-VN")}đ`;
}

function policyAnswer(message: string, profile: ChatCatalog["profile"]): ChatAnswer | null {
  const text = message.toLowerCase();
  if (/freeship|miễn phí vận chuyển/.test(text)) {
    if (profile.freeShipThreshold == null) {
      return { text: "PTT Shop chưa công bố ngưỡng miễn phí vận chuyển.", citations: [{ source: "shop", detail: "freeShipThreshold" }], tool: null, intent: "answer" };
    }
    return {
      text: `Miễn phí vận chuyển từ ${money(profile.freeShipThreshold)}.`,
      citations: [{ source: "shop", detail: `freeShipThreshold=${profile.freeShipThreshold}` }],
      tool: null,
      intent: "answer",
    };
  }
  if (/đổi trả|đổi hàng/.test(text)) {
    if (profile.returnWindowDays == null) {
      return { text: "PTT Shop chưa công bố số ngày đổi trả.", citations: [{ source: "shop", detail: "returnWindowDays" }], tool: null, intent: "answer" };
    }
    return {
      text: `Đổi hoặc trả trong ${profile.returnWindowDays} ngày kể từ khi nhận nếu còn tem/tag.`,
      citations: [{ source: "shop", detail: `returnWindowDays=${profile.returnWindowDays}` }],
      tool: null,
      intent: "answer",
    };
  }
  return null;
}

function productAnswer(product: ChatProduct | undefined, askStock: boolean): ChatAnswer {
  if (!product || product.isDemo || !product.forSale) {
    return { text: `${UNKNOWN} Mình không nêu giá cho sản phẩm không có trong catalog đang bán.`, citations: [], tool: "get_product", intent: "answer" };
  }
  const price = product.price == null ? "chưa có giá" : money(product.price);
  const stock = askStock ? ` Còn ${product.stock} sản phẩm.` : "";
  return {
    text: `${product.name}: ${price}.${stock}`.replace("..", "."),
    citations: [{ source: "product", detail: `${product.slug} price=${product.price ?? "null"} stock=${product.stock}` }],
    tool: "get_product",
    intent: "answer",
  };
}

export function answerChat(input: {
  message: string;
  contextProductId?: string | null;
  contextProductSlug?: string | null;
  stylist?: boolean;
  catalog: ChatCatalog;
  consultEnabled?: boolean;
  consultProfile?: unknown;
  consultStage?: string;
}): ChatAnswer {
  const message = input.message.trim();
  if (INJECTION.test(message)) return { text: REFUSE, citations: [], tool: null, intent: "answer" };
  if (isGreeting(message)) return { text: GREETING, citations: [], tool: "greeting", intent: "answer" };

  const policy = policyAnswer(message, input.catalog.profile);
  if (policy) return policy;

  if (isOrderQuery(message)) {
    const orderNumber = extractOrderNumber(message) ?? "";
    const phone = message.match(/(?:\+84|0)\d{8,10}/)?.[0] ?? "";
    if (!orderNumber || !phone) {
      return { text: "Để tra đơn, bạn gửi cả mã đơn và số điện thoại đặt hàng.", citations: [], tool: "lookup_order", intent: "answer" };
    }
    const order = input.catalog.orders.find(
      (item) => item.orderNumber.toUpperCase() === orderNumber && phonesMatch(item.phone, phone),
    );
    if (!order) return { text: ORDER_MISS, citations: [], tool: "lookup_order", intent: "answer" };
    return {
      text: `Đơn ${order.orderNumber} đang ở trạng thái ${order.status}.`,
      citations: [{ source: "order", detail: order.orderNumber }],
      tool: "lookup_order",
      intent: "answer",
    };
  }

  if (asksSize(message, input.stylist)) {
    const found = findProduct(input.catalog, message, input.contextProductId, input.contextProductSlug);
    if (found.kind === "many") return clarifyProducts(found.products, "suggest_size");
    const product = found.kind === "one" ? found.product : undefined;
    if (!product?.sizeChart || product.sizeChart.rows.length === 0) {
      return {
        text: "Chưa có bảng size, bạn nhắn Zalo để được tư vấn, mình không đoán số đo.",
        citations: product ? [{ source: "product", detail: `${product.slug} sizeChart=null` }] : [],
        tool: "suggest_size",
        intent: "size_no_chart",
      };
    }
    return {
      text: `Đã có bảng size của ${product.name} (cột ${product.sizeChart.columns.join(", ")}), nhưng bảng không ghi chiều cao và cân nặng nên mình không chọn size hộ bạn.`,
      citations: [{ source: "product", detail: `${product.slug} sizeChart` }],
      tool: "suggest_size",
      intent: "answer",
    };
  }

  if (/zalo|gặp người|nhân viên/i.test(message)) {
    if (!input.catalog.profile.zaloUrl) {
      return {
        text: "PTT Shop chưa có liên kết Zalo. Bạn để lại lời nhắn tại form liên hệ /lien-he.",
        citations: [{ source: "shop", detail: "zaloUrl=null" }],
        tool: "handoff_zalo",
        intent: "handoff",
      };
    }
    return {
      text: `Bạn có thể nhắn Zalo tại ${input.catalog.profile.zaloUrl}.`,
      citations: [{ source: "shop", detail: "zaloUrl" }],
      tool: "handoff_zalo",
      intent: "handoff",
    };
  }

  if (asksOutfit(message, input.stylist)) {
    return outfitAnswer(message, input.catalog);
  }

  if (isClearCatalogAsk(message)) {
    return clearAskAnswer(message, input.catalog);
  }

  const pricePattern = /giá|bao nhiêu|tồn|còn hàng|còn không/i;
  if (input.consultEnabled && !pricePattern.test(message)) {
    const consult = consultReply({
      message,
      profile: readConsultProfile(input.consultProfile),
      catalog: input.catalog.products,
      freeShipThreshold: input.catalog.profile.freeShipThreshold,
    });
    if (consult) {
      return {
        text: consult.text,
        citations: consult.citations,
        tool: "consult",
        intent: consult.intent,
        chips: consult.chips,
        cards: consult.cards,
        profile: consult.profile,
        stage: consult.stage,
      };
    }
  }

  if (pricePattern.test(message)) {
    const found = findProduct(input.catalog, message, input.contextProductId, input.contextProductSlug);
    if (found.kind === "many") return clarifyProducts(found.products, "get_product");
    return productAnswer(found.kind === "one" ? found.product : undefined, /tồn|còn hàng|còn không/i.test(message));
  }

  if (/tìm|search|có gì/i.test(message)) {
    const hits = publicProducts(input.catalog).filter((item) => {
      const q = message.toLowerCase();
      return item.name.toLowerCase().split(" ").some((word) => word.length > 2 && q.includes(word));
    });
    if (hits.length === 0) return { text: UNKNOWN, citations: [], tool: "search_products", intent: "answer" };
    const shown = hits.slice(0, 5);
    return {
      text: `Mình thấy ${shown.map((item) => `${item.name} (${item.price == null ? "chưa có giá" : money(item.price)})`).join("; ")}.`,
      citations: shown.map((item) => ({ source: "product", detail: item.slug })),
      tool: "search_products",
      intent: "answer",
    };
  }

  return { text: UNKNOWN, citations: [], tool: null, intent: "answer" };
}
