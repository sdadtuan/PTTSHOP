/** PTT rồi ít nhất một chữ số, không dính chữ bên cạnh. Không khớp PTT Shop hay PTTSHOP. */
export const ORDER_NUMBER_RE = /(?<![\p{L}\p{N}])PTT\d+(?![\p{L}\p{N}])/iu;

const ORDER_PHRASE_RE = new RegExp(
  [
    String.raw`tra\s+cứu\s+đơn`,
    String.raw`tra\s+đơn`,
    String.raw`kiểm\s+tra\s+đơn`,
    String.raw`mã\s+đơn`,
    String.raw`đơn\s+hàng`,
    String.raw`đơn\s+của\s+(?:mình|tôi|em|anh|chị)`,
    String.raw`đơn\s+(?:mình|tôi|em)\s+(?:đâu|tới\s+đâu|giao\s+chưa|sao\s+rồi)`,
    String.raw`giao\s+đơn`,
    String.raw`tình\s+trạng\s+đơn`,
    String.raw`theo\s+dõi\s+đơn`,
    String.raw`đơn\s+(?:đã\s+)?giao\s+chưa`,
  ].map((body) => `(?<![\\p{L}\\p{N}])(?:${body})(?![\\p{L}\\p{N}])`).join("|"),
  "iu",
);

export function extractOrderNumber(text: string) {
  const found = text.normalize("NFC").match(ORDER_NUMBER_RE);
  return found ? found[0].toUpperCase() : null;
}

/** Có mã đơn, hoặc cụm nói rõ về đơn hàng. "đơn giản" không tính. */
export function isOrderQuery(text: string) {
  const normalized = text.normalize("NFC");
  return extractOrderNumber(normalized) !== null || ORDER_PHRASE_RE.test(normalized);
}
