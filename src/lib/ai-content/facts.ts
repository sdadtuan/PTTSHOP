export type ProductFacts = {
  name: string;
  material: string | null;
  fit: string | null;
  thickness: string | null;
  origin: string | null;
  stretch: boolean;
  description: string | null;
};

const FABRIC = [
  "nỉ",
  "ni",
  "cotton",
  "lụa",
  "lua",
  "polyester",
  "len",
  "denim",
  "kaki",
  "voan",
  "thun",
  "jeans",
  "silk",
  "wool",
  "linen",
  "nylon",
  "spandex",
  "kate",
  "lanh",
  "bamboo",
  "modal",
  "rayon",
  "viscose",
  "acrylic",
  "fleece",
  "cashmere",
  "da",
];

const TEMPLATE = new Set([
  "tên",
  "form",
  "xuất",
  "xứ",
  "độ",
  "dày",
  "chất",
  "liệu",
  "co",
  "giãn",
  "có",
  "không",
]);

export function tokens(text: string): string[] {
  return text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

export function factText(facts: ProductFacts) {
  return [facts.name, facts.material, facts.fit, facts.thickness, facts.origin, facts.description]
    .filter((value): value is string => Boolean(value && value.trim()))
    .join(" ");
}

export function validateCopy(body: string, facts: ProductFacts) {
  const source = new Set<string>(tokens(factText(facts)));
  const used = tokens(body);
  const fabricHit = FABRIC.filter((word) => used.includes(word) && !source.has(word));
  if (fabricHit.length) {
    return { ok: false as const, error: `Chặn chất liệu không có trong thuộc tính: ${fabricHit.join(", ")}` };
  }
  const unknown = used.filter((word) => !source.has(word) && !TEMPLATE.has(word) && !FABRIC.includes(word));
  if (unknown.length) {
    return { ok: false as const, error: `Chặn từ lạ: ${unknown.join(", ")}` };
  }
  return { ok: true as const };
}

/** Chỉ ghép thuộc tính đang có. Không gọi mạng. Không đổi mô tả sản phẩm. */
export function draftCopy(facts: ProductFacts) {
  const parts = [`Tên: ${facts.name}.`];
  if (facts.fit) parts.push(`Form: ${facts.fit}.`);
  if (facts.origin) parts.push(`Xuất xứ: ${facts.origin}.`);
  if (facts.thickness) parts.push(`Độ dày: ${facts.thickness}.`);
  if (facts.material) parts.push(`Chất liệu: ${facts.material}.`);
  if (facts.stretch) parts.push("Co giãn: có.");
  const body = parts.join(" ");
  const verdict = validateCopy(body, facts);
  if (!verdict.ok) return verdict;
  return { ok: true as const, title: facts.name, body };
}
