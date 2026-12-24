export const OCCASIONS = [
  { value: "work", label: "đi làm" },
  { value: "play", label: "đi chơi" },
  { value: "sport", label: "tập" },
  { value: "home", label: "ở nhà" },
  { value: "party", label: "tiệc" },
] as const;

export const STYLES = [
  { value: "basic", label: "basic" },
  { value: "relaxed", label: "form rộng" },
  { value: "active", label: "năng động" },
  { value: "formal", label: "lịch sự" },
  { value: "street", label: "đường phố" },
] as const;

export const FITS = [
  { value: "slim", label: "ôm" },
  { value: "regular", label: "vừa" },
  { value: "loose", label: "rộng" },
] as const;

export const ADVISORY_GENDERS = [
  { value: "male", label: "nam" },
  { value: "female", label: "nữ" },
  { value: "unisex", label: "unisex" },
] as const;

export const SEASONS = [
  { value: "hot", label: "nóng" },
  { value: "cold", label: "lạnh" },
  { value: "all", label: "quanh năm" },
] as const;

export const MATERIAL_SUGGESTIONS = ["Cotton", "Nỉ", "Kaki", "Denim", "Len"];

type Option = { value: string; label: string };

export type AdvisoryDraft = {
  occasions: string[];
  styles: string[];
  fit: string | null;
  materials: string[];
  gender: string | null;
  seasons: string[];
  status: "draft";
};

export type AdvisoryRow = {
  status: string;
  occasions: string[];
  styles: string[];
  fit: string | null;
  materials: string[];
  gender: string | null;
  seasons: string[];
};

function pick(options: readonly Option[], values: string[]) {
  const allowed = new Set(options.map((item) => item.value));
  return [...new Set(values.filter((item) => allowed.has(item)))];
}

function one(options: readonly Option[], value: string | null | undefined) {
  if (!value) return null;
  return options.some((item) => item.value === value) ? value : null;
}

export function sanitizeAdvisory(input: Partial<AdvisoryRow>): Omit<AdvisoryDraft, "status"> {
  const materials = (input.materials || [])
    .map((item) => item.trim())
    .filter(Boolean)
    .slice(0, 8);
  return {
    occasions: pick(OCCASIONS, input.occasions || []),
    styles: pick(STYLES, input.styles || []),
    fit: one(FITS, input.fit),
    materials: [...new Set(materials)],
    gender: one(ADVISORY_GENDERS, input.gender),
    seasons: pick(SEASONS, input.seasons || []),
  };
}

function fold(value: string) {
  return value.normalize("NFD").replace(/\p{M}/gu, "").replace(/đ/g, "d").replace(/Đ/g, "D").toLowerCase();
}

function labelOf(options: readonly Option[], value: string) {
  return options.find((item) => item.value === value)?.label || null;
}

/** Trợ lý chỉ thấy thuộc tính đã duyệt. Nháp trả về rỗng. */
export function advisoryForChat(row: AdvisoryRow | null | undefined): string[] {
  if (!row || row.status !== "approved") return [];
  const labels = [
    ...row.occasions.map((item) => labelOf(OCCASIONS, item)),
    ...row.styles.map((item) => labelOf(STYLES, item)),
    labelOf(FITS, row.fit || ""),
    labelOf(ADVISORY_GENDERS, row.gender || ""),
    ...row.seasons.map((item) => labelOf(SEASONS, item)),
    ...row.materials,
  ];
  return labels.filter((item): item is string => Boolean(item));
}

export function mockAdvisoryDraft(input: {
  name: string;
  description?: string | null;
  category?: string | null;
  material?: string | null;
  gender?: string | null;
}): AdvisoryDraft {
  const text = fold(`${input.name} ${input.description || ""} ${input.category || ""}`);
  const styles = [
    /hoodie|oversize|form rong|rong/.test(text) ? "relaxed" : "",
    /polo|so mi|lich su/.test(text) ? "formal" : "",
    /basic/.test(text) ? "basic" : "",
    /tap|the thao|nang dong/.test(text) ? "active" : "",
    /duong pho|street/.test(text) ? "street" : "",
  ].filter(Boolean);
  const fit = /\bom\b/.test(text) ? "slim" : /vua/.test(text) ? "regular" : /rong|oversize|hoodie/.test(text) ? "loose" : null;
  const occasions = /cong so|di lam|polo/.test(text) ? ["work"] : /tap|the thao/.test(text) ? ["sport"] : ["play"];
  const seasons = /ni|hoodie|khoac|lanh/.test(text) ? ["cold"] : /thoang|cotton/.test(text) ? ["hot"] : ["all"];
  const gender = input.gender === "MALE" ? "male" : input.gender === "FEMALE" ? "female" : input.gender === "UNISEX" ? "unisex" : null;
  return {
    ...sanitizeAdvisory({
      occasions,
      styles: styles.length ? styles : ["basic"],
      fit,
      materials: input.material ? [input.material] : [],
      gender,
      seasons,
    }),
    status: "draft",
  };
}
