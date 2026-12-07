import type { OutfitConfig } from "./config";
import { OUTFIT_CONFIG_V0 } from "./config";
import { clamp01 } from "./key";
import type { CatalogItem, Confidence, Fit } from "./types";

export function colorHarmony(colors: (string | null)[], config: OutfitConfig = OUTFIT_CONFIG_V0): { value: number; reason: string | null } {
  if (colors.length === 0 || colors.some((color) => !color)) return { value: 0, reason: null };
  const accents = new Set(colors.filter((color) => color && !config.neutralFamilies.includes(color)));
  if (accents.size >= 3) return { value: config.colorHarmony.manyAccents, reason: "COLOR_MIXED" };
  if (accents.size === 2) return { value: config.colorHarmony.twoAccents, reason: "COLOR_MIXED" };
  if (accents.size === 1) return { value: config.colorHarmony.oneAccent, reason: "COLOR_ONE_ACCENT" };
  return { value: config.colorHarmony.neutral, reason: "COLOR_NEUTRAL" };
}

export function accentCount(colors: (string | null)[], config: OutfitConfig = OUTFIT_CONFIG_V0) {
  return new Set(colors.filter((color): color is string => !!color && !config.neutralFamilies.includes(color))).size;
}

export function formBalance(upper: Fit | null, lower: Fit | null, config: OutfitConfig = OUTFIT_CONFIG_V0) {
  if (!upper || !lower) return 0;
  return config.fitMatrix[`${upper}|${lower}`] ?? 0;
}

export function occasionMatch(items: Pick<CatalogItem, "occasions" | "styles">[], occasion: string | undefined, styleTags: string[], config: OutfitConfig = OUTFIT_CONFIG_V0) {
  if (items.length === 0) return 0;
  const scores = items.map((item) => {
    const occasionScore = !occasion || item.occasions.length === 0 ? 0 : item.occasions.includes(occasion) ? 1 : 0;
    const styleScore = styleTags.length === 0 || item.styles.length === 0
      ? 0
      : styleTags.filter((tag) => item.styles.includes(tag)).length / styleTags.length;
    return clamp01(config.occasionWeight * occasionScore + config.styleWeight * styleScore);
  });
  return scores.reduce((sum, value) => sum + value, 0) / scores.length;
}

export function budgetFit(total: number, budgetMin: number | undefined, budgetMax: number) {
  const lo = budgetMin ?? budgetMax;
  if (lo <= 0) return 0;
  return clamp01(total / lo);
}

export function sizeConfidence(levels: Confidence[], config: OutfitConfig = OUTFIT_CONFIG_V0) {
  if (levels.length === 0) return 0;
  return Math.min(...levels.map((level) => config.confidenceScore[level]));
}

export function businessBoost(items: (Pick<CatalogItem, "campaign"> & { available?: number })[], config: OutfitConfig = OUTFIT_CONFIG_V0) {
  if (items.length === 0) return 0;
  const scores: number[] = items.map((item) => {
    if (item.campaign) return 1;
    if (config.overstockThreshold == null) return 0;
    return (item.available ?? 0) >= config.overstockThreshold ? 1 : 0;
  });
  return scores.reduce((sum, value) => sum + value, 0) / scores.length;
}

export function scoreOutfit(input: {
  items: CatalogItem[];
  occasion?: string;
  styleTags: string[];
  budgetMin?: number;
  budgetMax: number;
  confidence: Confidence;
  config?: OutfitConfig;
  penalty?: number;
}) {
  const config = input.config ?? OUTFIT_CONFIG_V0;
  const upper = input.items.find((item) => item.slot === "top" || item.slot === "dress");
  const lower = input.items.find((item) => item.slot === "bottom");
  const terms = {
    color: colorHarmony(input.items.map((item) => item.colorFamily), config).value,
    form: formBalance(upper?.fit ?? null, lower?.fit ?? (upper?.slot === "dress" ? upper.fit : null), config),
    occasion: occasionMatch(input.items, input.occasion, input.styleTags, config),
    budget: budgetFit(input.items.reduce((sum, item) => sum + item.price, 0), input.budgetMin, input.budgetMax),
    size: sizeConfidence(input.items.map(() => input.confidence), config),
    business: businessBoost(input.items, config),
  };
  const raw = config.weights.color * terms.color
    + config.weights.form * terms.form
    + config.weights.occasion * terms.occasion
    + config.weights.budget * terms.budget
    + config.weights.size * terms.size
    + config.weights.business * terms.business
    - (input.penalty ?? 0);
  return { terms, score: clamp01(raw) };
}
