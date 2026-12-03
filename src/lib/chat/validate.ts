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
export function validateLlmReply(reply: string, allowed: string) {
  const text = maskChatText(reply).trim();
  if (!text) return { ok: false as const, reason: "empty" };
  if (leaks(text) || offersForbidden(text)) return { ok: false as const, reason: "policy" };
  const allowedNumbers = new Set(numbers(allowed));
  const extra = numbers(text).find((item) => !allowedNumbers.has(item));
  if (extra) return { ok: false as const, reason: "number" };
  const allowedSizes = new Set(sizes(allowed));
  const extraSize = sizes(text).find((item) => !allowedSizes.has(item));
  if (extraSize) return { ok: false as const, reason: "size" };
  return { ok: true as const, text };
}
