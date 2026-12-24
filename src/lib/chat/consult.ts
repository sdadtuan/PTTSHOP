import { FITS, OCCASIONS, STYLES } from "@/lib/catalog/advisory";

export type ConsultProduct = {
  name: string;
  slug: string;
  isDemo: boolean;
  forSale: boolean;
  imageUrl?: string | null;
  variants?: { color: string; size: string; price: number; stock: number; purchasable?: boolean }[];
  advisoryDetail?: {
    status: string;
    occasions: string[];
    styles: string[];
    materials: string[];
    fit?: string | null;
    gender?: string | null;
    seasons?: string[];
  } | null;
};

export type ConsultProfile = {
  recipient?: "self" | "gift";
  occasion?: string;
  style?: string;
  color?: string;
  budgetMin?: number;
  budgetMax?: number;
  size?: string;
  gender?: "male" | "female";
  asks?: number;
  lastPrice?: number;
};

export type ConsultCard = {
  slug: string;
  name: string;
  price: number;
  imageUrl: string | null;
  sizes: string[];
  href: string;
  reason: string;
};

export type ConsultResult = {
  text: string;
  intent: "consult_ask" | "consult_recommend" | "consult_none" | "consult_price";
  chips: string[];
  cards: ConsultCard[];
  profile: ConsultProfile;
  stage: "explore" | "recommend";
  citations: { source: string; detail: string }[];
};

const SLOT_ORDER = ["recipient", "occasion", "style", "color", "budget", "size"] as const;

const QUESTIONS: Record<(typeof SLOT_ORDER)[number], { prompt: string; chips: string[] }> = {
  recipient: { prompt: "Bạn mua cho ai?", chips: ["Cho mình", "Làm quà"] },
  occasion: { prompt: "Mặc vào dịp nào?", chips: ["Đi làm", "Đi chơi", "Tập", "Ở nhà"] },
  style: { prompt: "Bạn thích phong cách nào?", chips: ["Basic", "Form rộng", "Năng động", "Lịch sự"] },
  color: { prompt: "Bạn thích màu nào?", chips: ["Đen", "Trắng", "Be", "Không quan trọng"] },
  budget: { prompt: "Ngân sách khoảng bao nhiêu?", chips: ["Dưới 300k", "300–500k", "500k–1tr", "Trên 1tr"] },
  size: { prompt: "Bạn thường mặc size nào?", chips: ["Mình mặc S", "Mình mặc M", "Mình mặc L", "Mình mặc XL"] },
};

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

function money(value: number) {
  return `${value.toLocaleString("vi-VN")}đ`;
}

export function readConsultProfile(value: unknown): ConsultProfile {
  if (!value || typeof value !== "object") return {};
  const raw = value as Record<string, unknown>;
  const profile: ConsultProfile = {};
  if (raw.recipient === "self" || raw.recipient === "gift") profile.recipient = raw.recipient;
  if (typeof raw.occasion === "string" && OCCASIONS.some((item) => item.value === raw.occasion)) profile.occasion = raw.occasion;
  if (typeof raw.style === "string" && STYLES.some((item) => item.value === raw.style)) profile.style = raw.style;
  if (typeof raw.color === "string" && raw.color.trim()) profile.color = raw.color.trim().slice(0, 40);
  if (typeof raw.budgetMin === "number") profile.budgetMin = raw.budgetMin;
  if (typeof raw.budgetMax === "number") profile.budgetMax = raw.budgetMax;
  if (typeof raw.size === "string" && /^(XXL|XL|XS|S|M|L)$/.test(raw.size)) profile.size = raw.size;
  if (raw.gender === "male" || raw.gender === "female") profile.gender = raw.gender;
  if (typeof raw.asks === "number" && raw.asks >= 0) profile.asks = Math.floor(raw.asks);
  if (typeof raw.lastPrice === "number") profile.lastPrice = raw.lastPrice;
  return profile;
}

function extract(message: string): Partial<ConsultProfile> {
  const text = fold(message);
  const next: Partial<ConsultProfile> = {};
  if (/lam qua|tang qua|\btang\b/.test(text)) next.recipient = "gift";
  else if (/cho minh|cho toi/.test(text)) next.recipient = "self";
  if (/\bnam\b/.test(text) && !/\bnu\b/.test(text)) next.gender = "male";
  else if (/\bnu\b/.test(text) && !/\bnam\b/.test(text)) next.gender = "female";
  if (/di lam/.test(text)) next.occasion = "work";
  else if (/di choi/.test(text)) next.occasion = "play";
  else if (/\btap\b|the thao/.test(text)) next.occasion = "sport";
  else if (/o nha/.test(text)) next.occasion = "home";
  else if (/tiec/.test(text)) next.occasion = "party";
  if (/form rong|oversize/.test(text)) next.style = "relaxed";
  else if (/nang dong/.test(text)) next.style = "active";
  else if (/lich su/.test(text)) next.style = "formal";
  else if (/duong pho/.test(text)) next.style = "street";
  else if (/\bbasic\b/.test(text)) next.style = "basic";
  if (/khong quan trong/.test(text)) next.color = "any";
  else if (/\bden\b/.test(text)) next.color = "đen";
  else if (/\btrang\b/.test(text)) next.color = "trắng";
  else if (/\bbe\b|\bkem\b/.test(text)) next.color = "be";
  if (/duoi\s*300/.test(text)) next.budgetMax = 300_000;
  else if (/300\s*[-–]\s*500/.test(text)) {
    next.budgetMin = 300_000;
    next.budgetMax = 500000;
  } else if (/500\s*k?\s*[-–]\s*1/.test(text)) {
    next.budgetMin = 500000;
    next.budgetMax = 1_000_000;
  } else if (/tren\s*1/.test(text)) next.budgetMin = 1_000_000;
  const size = text.match(/\b(?:mac|size|co)\s*(xxl|xl|xs|s|m|l)\b/);
  if (size) next.size = size[1].toUpperCase();
  return next;
}

function missing(profile: ConsultProfile) {
  return SLOT_ORDER.filter((slot) => {
    if (slot === "budget") return profile.budgetMin == null && profile.budgetMax == null;
    return profile[slot] == null || profile[slot] === "";
  });
}

export function eligibleConsultProduct(product: ConsultProduct) {
  if (!product.forSale || product.isDemo) return false;
  if (product.name.startsWith("[DEMO]")) return false;
  if (product.slug.startsWith("demo-")) return false;
  if (!product.advisoryDetail || product.advisoryDetail.status !== "approved") return false;
  return true;
}

function variantOk(product: ConsultProduct, profile: ConsultProfile, ignoreBudget: boolean) {
  const variants = (product.variants || []).filter((item) => item.stock > 0 && item.purchasable !== false);
  if (variants.length === 0) return null;
  const color = profile.color && profile.color !== "any" ? fold(profile.color) : "";
  const sized = variants.filter((item) => {
    if (color && fold(item.color) !== color) return false;
    if (profile.size && item.size.toUpperCase() !== profile.size) return false;
    return true;
  });
  if (sized.length === 0) return null;
  const price = Math.min(...sized.map((item) => item.price));
  if (!ignoreBudget) {
    if (profile.budgetMin != null && price < profile.budgetMin) return null;
    if (profile.budgetMax != null && price > profile.budgetMax) return null;
  }
  return { variants: sized, price };
}

function optionLabel(list: readonly { value: string; label: string }[], value: string | null | undefined) {
  return list.find((item) => item.value === value)?.label || "";
}

function reasonOf(product: ConsultProduct, profile: ConsultProfile, extra: boolean) {
  const detail = product.advisoryDetail;
  if (!detail) return extra ? "Gợi ý thêm. Đang bán và còn hàng." : "Đang bán và còn hàng.";
  const matched: string[] = [];
  if (profile.occasion && detail.occasions.includes(profile.occasion)) {
    const label = optionLabel(OCCASIONS, profile.occasion);
    if (label) matched.push(label);
  }
  if (profile.style && detail.styles.includes(profile.style)) {
    const label = optionLabel(STYLES, profile.style);
    if (label) matched.push(label);
  }
  const fit = optionLabel(FITS, detail.fit);
  if (fit && matched.length > 0) matched.push(`form ${fit}`);
  const lead = matched.length ? `Khớp ${matched.join(", ")}.` : "Đang bán và còn hàng.";
  const material = detail.materials[0] ? `Chất liệu ${detail.materials[0]}.` : "";
  const body = [lead, material].filter(Boolean).join(" ");
  return extra ? `Gợi ý thêm. ${body}` : body;
}

function rank(catalog: ConsultProduct[], profile: ConsultProfile, cheaperThan?: number) {
  const rows = catalog.flatMap((product) => {
    if (!eligibleConsultProduct(product)) return [];
    const matched = variantOk(product, profile, cheaperThan != null);
    if (!matched) return [];
    if (cheaperThan != null && matched.price >= cheaperThan) return [];
    const detail = product.advisoryDetail;
    let score = 0;
    let full = true;
    if (profile.occasion) {
      if (detail?.occasions.includes(profile.occasion)) score += 4;
      else full = false;
    }
    if (profile.style) {
      if (detail?.styles.includes(profile.style)) score += 3;
      else full = false;
    }
    if (profile.color && profile.color !== "any") score += 2;
    if (profile.size) score += 2;
    if (profile.gender) {
      const gender = product.advisoryDetail?.status === "approved" ? product.advisoryDetail.gender : null;
      const named = fold(product.name);
      const inferred = gender === "male" || gender === "female" || gender === "unisex"
        ? gender
        : /\bnu\b/.test(named) ? "female" : /\bnam\b/.test(named) ? "male" : null;
      if (inferred && inferred !== "unisex" && inferred !== profile.gender) return [];
    }
    return [{ product, ...matched, score, full }];
  });
  const byRank = (a: { score: number; price: number }, b: { score: number; price: number }) => b.score - a.score || a.price - b.price;
  const full = rows.filter((row) => row.full).sort(byRank);
  const partial = rows.filter((row) => !row.full).sort(byRank);
  const picked = full.length >= 3 ? full.slice(0, 3) : [...full, ...partial.slice(0, 3 - full.length)];
  return picked.map((row) => ({
    slug: row.product.slug,
    name: row.product.name,
    price: row.price,
    imageUrl: row.product.imageUrl || null,
    sizes: [...new Set(row.variants.map((item) => item.size.toUpperCase()))],
    href: `/san-pham/${row.product.slug}`,
    reason: reasonOf(row.product, profile, !row.full),
  }));
}

function wantsNow(message: string) {
  return /xem luon|goi y luon|xem san pham/.test(fold(message));
}

function tooExpensive(message: string) {
  return /dat qua|mac qua|dat vay/.test(fold(message));
}

function startsConsult(message: string) {
  return /tu van giup|goi y do|mac gi|tim do/.test(fold(message));
}

export function consultReply(input: {
  message: string;
  profile: ConsultProfile;
  catalog: ConsultProduct[];
  freeShipThreshold: number | null;
}): ConsultResult | null {
  const found = extract(input.message);
  const ready = wantsNow(input.message);
  const expensive = tooExpensive(input.message);
  const started = startsConsult(input.message);
  if (!ready && !expensive && !started && Object.keys(found).length === 0) return null;
  const profile: ConsultProfile = { ...input.profile, ...found };
  if (expensive) {
    const ceiling = profile.lastPrice ?? profile.budgetMax;
    const cards = ceiling == null ? [] : rank(input.catalog, { ...profile, budgetMin: undefined, budgetMax: undefined }, ceiling);
    const ship = input.freeShipThreshold == null ? "" : ` Miễn phí vận chuyển từ ${money(input.freeShipThreshold)}.`;
    const text = cards.length
      ? `Mình không giảm giá và không có mã khuyến mãi. Đây là mẫu rẻ hơn còn hàng.${ship}`
      : `Mình không giảm giá và không có mã khuyến mãi. Chưa có mẫu rẻ hơn khớp nhu cầu.${ship}`;
    return {
      text: text.trim(),
      intent: "consult_price",
      chips: ["Gặp nhân viên"],
      cards,
      profile: { ...profile, lastPrice: cards[0]?.price ?? profile.lastPrice },
      stage: "recommend",
      citations: [
        ...cards.map((card) => ({ source: "product", detail: `${card.slug} price=${card.price}` })),
        ...(input.freeShipThreshold == null ? [] : [{ source: "shop", detail: `freeShipThreshold=${input.freeShipThreshold}` }]),
      ],
    };
  }
  const gaps = missing(profile);
  const asks = profile.asks || 0;
  if (!ready && gaps.length > 0 && asks < 4) {
    const ask = gaps.slice(0, 2);
    return {
      text: ask.map((slot) => QUESTIONS[slot].prompt).join(" "),
      intent: "consult_ask",
      chips: [...ask.flatMap((slot) => QUESTIONS[slot].chips), "Xem luôn"],
      cards: [],
      profile: { ...profile, asks: asks + 1 },
      stage: "explore",
      citations: [],
    };
  }
  const cards = rank(input.catalog, profile);
  if (cards.length === 0) {
    return {
      text: "Mình chưa thấy sản phẩm đang bán khớp nhu cầu này. Bạn có thể nới tiêu chí hoặc gặp nhân viên.",
      intent: "consult_none",
      chips: ["Gặp nhân viên", "Xem luôn"],
      cards: [],
      profile,
      stage: "recommend",
      citations: [],
    };
  }
  const exact = cards.filter((card) => !card.reason.startsWith("Gợi ý thêm")).length;
  const text = exact === 0
    ? "Mình chưa thấy mẫu khớp nhu cầu này. Đây là gợi ý thêm còn hàng. Bạn có thể nới tiêu chí hoặc gặp nhân viên."
    : exact === 1 ? "Mình thấy 1 mẫu đang bán khớp nhu cầu." : `Mình thấy ${exact} mẫu đang bán khớp nhu cầu.`;
  return {
    text,
    intent: "consult_recommend",
    chips: ["Đắt quá", "Gặp nhân viên"],
    cards,
    profile: { ...profile, lastPrice: Math.min(...cards.map((card) => card.price)) },
    stage: "recommend",
    citations: cards.map((card) => ({ source: "product", detail: `${card.slug} price=${card.price} reason=${card.reason}` })),
  };
}
