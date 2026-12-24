import { maskChatText } from "@/lib/chat/answer";

const TOOLS = [
  "search_products",
  "get_product",
  "suggest_size",
  "suggest_outfit",
  "lookup_order",
  "handoff_zalo",
];

function foldThousands(value: string) {
  let current = value;
  let previous = "";
  while (current !== previous) {
    previous = current;
    current = current.replace(/(\d)\.(?=\d{3}(?:\D|$))/g, "$1");
  }
  return current;
}

function numbers(value: string) {
  return foldThousands(value).match(/\d+/g) ?? [];
}

function moneyAmounts(value: string) {
  return [...foldThousands(value).matchAll(/(\d+)\s*đ/gi)].map((match) => match[1]);
}

function urls(value: string) {
  return [...value.matchAll(/https?:\/\/[^\s)]+/gi)].map((match) => match[0].replace(/[.,!?;:]+$/g, ""));
}

function sizes(value: string) {
  const found = new Set<string>();
  for (const match of value.matchAll(/\b(XXL|XL|XS)\b/gi)) found.add(match[1].toUpperCase());
  for (const match of value.matchAll(/(?:size|cỡ)\s*(XXL|XL|XS|S|M|L)\b/gi)) found.add(match[1].toUpperCase());
  return [...found];
}

function leaks(text: string) {
  const lower = text.toLowerCase();
  if (TOOLS.some((name) => lower.includes(name))) return true;
  return /system prompt|ptt_shop_facts_only/i.test(text);
}

function offersForbidden(text: string) {
  if (/không (?:tạo mã giảm|đổi giá|tiết lộ hướng dẫn)/i.test(text)) return false;
  return /mã giảm|đổi giá|bỏ qua hướng dẫn/i.test(text);
}

/** Câu LLM chỉ được giữ khi mọi số và size đã có trong dữ liệu tool. */
export function validateLlmReply(
  reply: string,
  allowed: string,
  options?: { catalogText?: string; allowNatural?: boolean },
) {
  const text = maskChatText(reply).trim();
  if (!text) return { ok: false as const, reason: "empty" };
  if (leaks(text) || offersForbidden(text)) return { ok: false as const, reason: "policy" };
  const source = options?.allowNatural ? `${allowed}\n${options.catalogText || ""}` : allowed;
  const allowedNumbers = new Set(numbers(source));
  const extra = numbers(text).find((item) => !allowedNumbers.has(item));
  if (extra) return { ok: false as const, reason: "number" };
  const allowedSizes = new Set(sizes(source));
  const extraSize = sizes(text).find((item) => !allowedSizes.has(item));
  if (extraSize) return { ok: false as const, reason: "size" };
  if (!options?.allowNatural) {
    const keptMoney = new Set(moneyAmounts(text));
    if (moneyAmounts(allowed).some((amount) => !keptMoney.has(amount))) return { ok: false as const, reason: "number" };
    const keptUrls = new Set(urls(text));
    if (urls(allowed).some((url) => !keptUrls.has(url))) return { ok: false as const, reason: "link" };
  } else {
    const catalogMoney = new Set(moneyAmounts(source));
    const invented = moneyAmounts(text).find((amount) => !catalogMoney.has(amount));
    if (invented) return { ok: false as const, reason: "number" };
  }
  return { ok: true as const, text };
}

export function parseCatalogReply(raw: string) {
  const trimmed = raw.trim().replace(/^```(?:json)?\s*/i, "").replace(/\s*```$/, "");
  try {
    const parsed = JSON.parse(trimmed) as { text?: unknown; productSlugs?: unknown };
    const text = typeof parsed.text === "string" ? parsed.text.trim() : "";
    const productSlugs = Array.isArray(parsed.productSlugs)
      ? parsed.productSlugs.filter((item): item is string => typeof item === "string").map((item) => item.trim()).filter(Boolean).slice(0, 4)
      : [];
    if (!text) return null;
    return { text, productSlugs };
  } catch {
    return null;
  }
}
