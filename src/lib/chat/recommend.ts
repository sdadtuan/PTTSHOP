import type { ChatCatalog, ChatProduct } from "@/lib/chat/answer";
import type { ConsultCard } from "@/lib/chat/consult";

export type AskedGender = "male" | "female";

export function foldChat(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/gi, "d").toLowerCase();
}

export function askedGender(message: string): AskedGender | null {
  const text = foldChat(message);
  const male = /\bnam\b/.test(text);
  const female = /\bnu\b/.test(text);
  if (male && !female) return "male";
  if (female && !male) return "female";
  return null;
}

export function productGender(product: ChatProduct): "male" | "female" | "unisex" | null {
  const approved = product.advisoryDetail?.status === "approved" ? product.advisoryDetail.gender : null;
  if (approved === "male" || approved === "female" || approved === "unisex") return approved;
  const name = foldChat(product.name);
  if (/\bnu\b/.test(name)) return "female";
  if (/\bnam\b/.test(name)) return "male";
  return null;
}

export function genderFits(product: ChatProduct, asked: AskedGender | null) {
  if (!asked) return true;
  const gender = productGender(product);
  if (!gender || gender === "unisex") return true;
  return gender === asked;
}

export function asksOutfit(message: string, stylist?: boolean) {
  if (stylist === true) return true;
  return /phối|outfit|mặc cùng/i.test(message);
}

export function asksSizeChoice(message: string) {
  return /\bsize\b/i.test(message) || /chọn size|chon size/i.test(foldChat(message));
}

export function isClearCatalogAsk(message: string) {
  const text = foldChat(message);
  if (/gia|bao nhieu|ton|con hang|con khong/.test(text)) return false;
  const asksHave = /shop co|\bco\b.+\bkhong\b/.test(text);
  const garment = /so mi|ao thun|polo|hoodie|\bquan\b|ao khoac/.test(text);
  return asksHave && garment;
}

function garmentNeedles(message: string) {
  const text = foldChat(message);
  const needles: string[] = [];
  if (/so mi/.test(text)) needles.push("so mi");
  if (/ao thun/.test(text)) needles.push("ao thun");
  if (/polo/.test(text)) needles.push("polo");
  if (/hoodie/.test(text)) needles.push("hoodie");
  if (/\bquan\b/.test(text)) needles.push("quan");
  if (/ao khoac|bomber|varsity/.test(text)) needles.push("khoac", "bomber", "varsity");
  return needles;
}

function selling(catalog: ChatCatalog) {
  return catalog.products.filter((item) => item.forSale && !item.isDemo && item.stock > 0 && !item.name.startsWith("[DEMO]") && !item.slug.startsWith("demo-"));
}

function occasionOf(message: string) {
  const text = foldChat(message);
  if (/di lam/.test(text)) return "work";
  if (/di choi/.test(text)) return "play";
  if (/\btap\b|the thao/.test(text)) return "sport";
  if (/o nha/.test(text)) return "home";
  return null;
}

function cardOf(product: ChatProduct, reason: string): ConsultCard | null {
  if (product.price == null) return null;
  const sizes = [...new Set((product.variants || []).filter((item) => item.stock > 0 && item.purchasable !== false).map((item) => item.size.toUpperCase()))];
  return {
    slug: product.slug,
    name: product.name,
    price: product.price,
    imageUrl: product.imageUrl || null,
    sizes,
    href: `/san-pham/${product.slug}`,
    reason,
  };
}

function scoreProduct(product: ChatProduct, message: string, outfit: boolean) {
  const text = foldChat(message);
  const name = foldChat(`${product.name} ${product.slug}`);
  let score = 0;
  for (const needle of garmentNeedles(message)) {
    if (name.includes(needle)) score += outfit ? 1 : 6;
  }
  const occasion = occasionOf(message);
  const approved = product.advisoryDetail?.status === "approved" ? product.advisoryDetail : null;
  if (occasion && approved?.occasions.includes(occasion)) score += 4;
  if (outfit && /phoi|outfit|mac cung/.test(text) && /quan|khoac|polo|kaki|cargo/.test(name) && /ao thun/.test(text)) score += 3;
  if (name.split(/[^a-z0-9]+/).some((word) => word.length > 2 && text.includes(word))) score += 1;
  return score;
}

/** Chọn tối đa 4 sản phẩm đang bán. Giới tính lấy từ thuộc tính đã duyệt, không có thì từ tên. */
export function recommendProducts(message: string, catalog: ChatCatalog, options?: { outfit?: boolean; limit?: number }) {
  const asked = askedGender(message);
  const outfit = options?.outfit === true;
  const limit = options?.limit ?? 4;
  const needles = garmentNeedles(message);
  const text = foldChat(message);
  const ranked = selling(catalog)
    .filter((product) => genderFits(product, asked))
    .filter((product) => !(outfit && text.includes(foldChat(product.name))))
    .map((product) => ({ product, score: scoreProduct(product, message, outfit) }))
    .filter((row) => {
      if (!outfit && needles.length > 0) {
        const name = foldChat(`${row.product.name} ${row.product.slug}`);
        return needles.some((needle) => name.includes(needle));
      }
      return row.score > 0 || outfit;
    })
    .sort((a, b) => b.score - a.score || (a.product.price ?? 0) - (b.product.price ?? 0));
  const positive = ranked.filter((row) => row.score > 0);
  const picked = (positive.length > 0 ? positive : ranked).slice(0, limit);
  return picked
    .map((row) => cardOf(row.product, outfit ? "Gợi ý phối từ sản phẩm đang bán." : "Khớp câu hỏi từ sản phẩm đang bán."))
    .filter((card): card is ConsultCard => Boolean(card));
}

export function cardsForSlugs(slugs: string[], catalog: ChatCatalog, message: string) {
  const asked = askedGender(message);
  const bySlug = new Map(selling(catalog).map((product) => [product.slug, product]));
  const cards: ConsultCard[] = [];
  for (const slug of slugs) {
    const product = bySlug.get(slug);
    if (!product || !genderFits(product, asked)) continue;
    const card = cardOf(product, "Sản phẩm đang bán.");
    if (card) cards.push(card);
    if (cards.length >= 4) break;
  }
  return cards;
}

/** Danh mục gửi cho LLM. Thuộc tính chỉ đưa khi đã duyệt. */
export function catalogLinesForLlm(catalog: ChatCatalog) {
  return selling(catalog).map((product) => {
    const approved = product.advisoryDetail?.status === "approved" ? product.advisoryDetail : null;
    return {
      slug: product.slug,
      name: product.name,
      price: product.price,
      stock: product.stock,
      gender: approved?.gender || null,
      occasions: approved?.occasions || [],
      styles: approved?.styles || [],
      fit: approved?.fit || null,
      materials: approved?.materials || [],
      seasons: approved?.seasons || [],
    };
  });
}
