import type { OutfitConfig } from "./config";
import { OUTFIT_CONFIG_V0 } from "./config";
import { compareRank, labelOutfits, selectDiverse } from "./diversify";
import { compareCode, outfitId, round6, skuKey } from "./key";
import { relaxPasses, type RelaxPass } from "./relax";
import { evaluateRules, type OutfitRule } from "./rules";
import { accentCount, scoreOutfit } from "./score";
import type { CatalogItem, Confidence, Outfit, OutfitInput, Slot } from "./types";

export type BuiltOutfit = Outfit & { source: CatalogItem[]; harmony: number; accents: number; occasionScore: number };

export type ComposeCore = {
  outfits: BuiltOutfit[];
  pool: BuiltOutfit[];
  relaxations: string[];
  evaluations: number;
  minBudget: number | null;
  sizeUnknown: boolean;
  confidence: Confidence;
};

export function composeCore(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, rules: OutfitRule[], config: OutfitConfig = OUTFIT_CONFIG_V0): ComposeCore {
  const budgetMax = input.budget_max ?? 0;
  const sizeUnknown = isSizeUnknown(input);
  const confidence: Confidence = sizeUnknown ? "unknown" : input.size_profile?.confidence ?? "unknown";
  const frames = framesFor(input, items, config);
  let evaluations = 0;
  let chosen: { outfits: BuiltOutfit[]; pool: BuiltOutfit[]; relaxations: string[] } | null = null;
  const passes = relaxPasses({ colorPrefs: input.color_prefs, styleTags: input.style_tags }).filter((pass) => pass.useBudget);
  for (const pass of passes) {
    const found = searchPass(input, items, stock, rules, config, frames, pass, budgetMax, sizeUnknown, confidence, () => {
      if (evaluations >= config.maxEvaluations) return false;
      evaluations += 1;
      return true;
    });
    if (found.outfits.length > 0) {
      chosen = found;
      break;
    }
  }
  const minBudget = cheapest(input, items, stock, rules, config, frames, sizeUnknown);
  return {
    outfits: chosen?.outfits ?? [],
    pool: chosen?.pool ?? [],
    relaxations: chosen?.relaxations ?? [],
    evaluations,
    minBudget,
    sizeUnknown,
    confidence,
  };
}

function framesFor(input: OutfitInput, items: CatalogItem[], config: OutfitConfig) {
  const listed = input.occasion ? config.frames[input.occasion] : [fallbackFrame(input, items)];
  if (!input.anchor_sku) return listed;
  const anchor = items.find((item) => item.sku === input.anchor_sku);
  if (!anchor) return listed;
  const matched = listed.filter((frame) => frame.includes(anchor.slot));
  return matched.length > 0 ? matched : [fallbackFrame(input, items)];
}

function fallbackFrame(input: OutfitInput, items: CatalogItem[]): Slot[] {
  const anchor = input.anchor_sku ? items.find((item) => item.sku === input.anchor_sku) : undefined;
  const slot = anchor?.slot;
  if (slot === "dress") return ["dress", "accessory"];
  if (slot === "outer") return ["top", "bottom", "outer"];
  if (slot === "accessory") return ["top", "bottom", "accessory"];
  if (slot === "set") return ["set", "accessory"];
  if (slot === "bottom" || slot === "top") return ["top", "bottom"];
  return ["top", "bottom"];
}

function searchPass(
  input: OutfitInput,
  items: CatalogItem[],
  stock: Map<string, number>,
  rules: OutfitRule[],
  config: OutfitConfig,
  frames: Slot[][],
  pass: RelaxPass,
  budgetMax: number,
  sizeUnknown: boolean,
  confidence: Confidence,
  allow: () => boolean,
) {
  const pool: BuiltOutfit[] = [];
  for (const frame of frames) {
    const caps = pass.useSplit ? slotCaps(budgetMax, frame, config) : null;
    const bySlot = new Map<Slot, CatalogItem[]>();
    for (const slot of frame) {
      const eligible = prepareSlot(input, items, stock, slot, caps?.get(slot) ?? null, pass, sizeUnknown);
      bySlot.set(slot, eligible.slice(0, config.topK));
    }
    const beam = beamSearch(frame, bySlot, input, rules, config, budgetMax, pass, allow);
    for (const partial of beam) {
      const built = buildOutfit(partial, input, rules, config, budgetMax, confidence, false);
      if (built) pool.push(built);
    }
    if (config.upgradeEnabled) {
      const upgradeBeam = beamSearch(frame, bySlot, input, rules, config, upgradeCap(budgetMax, config), { ...pass, useSplit: false }, allow);
      for (const partial of upgradeBeam) {
        const total = partial.reduce((sum, item) => sum + item.price, 0);
        if (total <= budgetMax) continue;
        const built = buildOutfit(partial, input, rules, config, budgetMax, confidence, true);
        if (built) pool.push(built);
      }
    }
  }
  const mains = pool.filter((outfit) => !outfit.over_budget).sort(compareRank);
  const unique = dedupe(mains);
  const selected = selectDiverse(unique, input.n_outfits, config.maxSharedMain);
  const upgrade = config.upgradeEnabled
    ? pool.filter((outfit) => outfit.over_budget).sort(compareRank)[0]
    : undefined;
  const outfits = upgrade ? [...selected, { ...upgrade, label: "NANG_CAP" as const }] : selected;
  labelOutfits(outfits, config.notableOccasionMin, (outfit) => outfit.accents, (outfit) => outfit.harmony, (outfit) => outfit.occasionScore);
  return { outfits, pool: unique, relaxations: pass.relaxations };
}

function prepareSlot(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, slot: Slot, cap: number | null, pass: RelaxPass, sizeUnknown: boolean) {
  const anchor = input.anchor_sku ? items.find((item) => item.sku === input.anchor_sku && item.slot === slot) : undefined;
  let rows = items.filter((item) => item.slot === slot && sellable(item, stock));
  if (anchor) rows = rows.filter((item) => item.sku === anchor.sku);
  rows = rows.filter((item) => !input.exclude_skus.includes(item.sku));
  rows = rows.filter((item) => !item.colorFamily || !input.color_avoid.includes(item.colorFamily));
  if (pass.useColorPrefs && input.color_prefs.length > 0) {
    rows = rows.filter((item) => item.colorFamily != null && input.color_prefs.includes(item.colorFamily));
  }
  if (pass.useStyle && input.style_tags.length > 0) {
    rows = rows.filter((item) => item.styles.some((style) => input.style_tags.includes(style)));
  }
  if (cap != null) rows = rows.filter((item) => item.price <= cap);
  rows = rows.filter((item) => sizeOk(input, item, items, stock, sizeUnknown));
  if (input.gift) {
    rows = rows.filter((item) => item.slot === "accessory" || item.sizeRun === "freesize");
  }
  rows.sort((a, b) => prelim(b, input) - prelim(a, input) || compareCode(a.sku, b.sku));
  return rows;
}

function sellable(item: CatalogItem, stock: Map<string, number>) {
  return item.approved && !item.isDemo && item.saleStatus === "SELLING" && (stock.get(item.sku) ?? 0) >= 1;
}

function sizeOk(input: OutfitInput, item: CatalogItem, items: CatalogItem[], stock: Map<string, number>, sizeUnknown: boolean) {
  if (item.slot === "accessory" || item.sizeRun === "freesize") return true;
  if (sizeUnknown) {
    const siblings = items.filter((row) => row.productKey === item.productKey && row.slot === item.slot && sellable(row, stock));
    const sizes = new Set(siblings.map((row) => row.size).filter(Boolean));
    const needed = input.gift ? 1 : (OUTFIT_CONFIG_V0.minSizesWhenUnknown ?? 1);
    if (sizes.size < needed && siblings.length < needed) return false;
    const cheapest = [...siblings].sort((a, b) => a.price - b.price || compareCode(a.sku, b.sku))[0];
    return item.sku === cheapest?.sku;
  }
  const requested = requestedSize(input, item.slot);
  if (!requested) return false;
  if (item.size === requested) return true;
  return isNear(item.size, requested) && !items.some((row) => row.productKey === item.productKey && row.slot === item.slot && row.size === requested && sellable(row, stock));
}

function requestedSize(input: OutfitInput, slot: Slot) {
  if (slot === "bottom") return input.size_profile?.bottom;
  return input.size_profile?.top;
}

function isNear(offered: string | null, requested: string) {
  const order = OUTFIT_CONFIG_V0.sizeOrder;
  const left = order.indexOf(offered ?? "");
  const right = order.indexOf(requested);
  if (left < 0 || right < 0) return false;
  return Math.abs(left - right) === 1;
}

function prelim(item: CatalogItem, input: OutfitInput) {
  const occasion = !input.occasion || item.occasions.length === 0 ? 0 : item.occasions.includes(input.occasion) ? 1 : 0;
  const style = input.style_tags.length === 0 || item.styles.length === 0 ? 0 : item.styles.some((tag) => input.style_tags.includes(tag)) ? 1 : 0;
  return occasion * 2 + style;
}

function beamSearch(frame: Slot[], bySlot: Map<Slot, CatalogItem[]>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, pass: RelaxPass, allow: () => boolean) {
  let beam: CatalogItem[][] = [[]];
  for (const slot of frame) {
    const next: CatalogItem[][] = [];
    const candidates = bySlot.get(slot) ?? [];
    for (const partial of beam) {
      for (const item of candidates) {
        if (!allow()) return complete(beam, frame);
        const combo = [...partial, item];
        const total = combo.reduce((sum, row) => sum + row.price, 0);
        if (pass.useBudget && total > budgetMax) continue;
        if (evaluateRules(combo, rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }).hard) continue;
        next.push(combo);
      }
    }
    next.sort((a, b) => compareCode(skuKey(a.map((item) => item.sku)), skuKey(b.map((item) => item.sku))));
    beam = next.slice(0, config.beamWidth);
  }
  return complete(beam, frame);
}

function complete(beam: CatalogItem[][], frame: Slot[]) {
  return beam.filter((combo) => combo.length === frame.length);
}

function buildOutfit(items: CatalogItem[], input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence, upgrade: boolean): BuiltOutfit | null {
  const verdict = evaluateRules(items, rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus });
  if (verdict.hard) return null;
  const scored = scoreOutfit({
    items,
    occasion: input.occasion,
    styleTags: input.style_tags,
    budgetMin: input.budget_min,
    budgetMax,
    confidence,
    config,
    penalty: verdict.penalty,
  });
  const total = items.reduce((sum, item) => sum + item.price, 0);
  const over = upgrade && total > budgetMax;
  const upper = items.find((item) => item.slot === "top" || item.slot === "dress");
  const lower = items.find((item) => item.slot === "bottom");
  const outfitItems = items.map((item) => toItem(item, input));
  const alternatives = outfitItems.flatMap((item) => item.alternatives);
  return {
    id: outfitId(items.map((item) => item.sku)),
    label: over ? "NANG_CAP" : null,
    items: outfitItems,
    total_price: total,
    over_budget: over,
    over_budget_vnd: over ? total - budgetMax : 0,
    score: round6(scored.score),
    score_breakdown: {
      color: round6(scored.terms.color),
      form: round6(scored.terms.form),
      occasion: round6(scored.terms.occasion),
      budget: round6(scored.terms.budget),
      size: round6(scored.terms.size),
      business: round6(scored.terms.business),
    },
    reasons: reasonsFor(scored.terms, input, upper, lower),
    confidence_size: confidence,
    alternatives,
    source: items,
    harmony: round6(scored.terms.color + scored.terms.form),
    accents: accentCount(items.map((item) => item.colorFamily), config),
    occasionScore: round6(scored.terms.occasion),
  };
}

function toItem(item: CatalogItem, input: OutfitInput) {
  const unknown = isSizeUnknown(input) || item.slot === "accessory" || item.sizeRun === "freesize";
  const requested = requestedSize(input, item.slot);
  const near = !unknown && item.size !== requested && isNear(item.size, requested ?? "");
  return {
    sku: item.sku,
    slot: item.slot,
    size: unknown ? null : item.size,
    size_status: unknown ? "unknown" as const : near ? "near" as const : "exact" as const,
    ...(near && requested && item.size ? { size_requested: requested, size_offered: item.size } : {}),
    price: item.price,
    image_url: item.imageUrl,
    url: item.url,
    alternatives: [] as { slot: Slot; items: { sku: string; price_delta: number }[] }[],
  };
}

function reasonsFor(terms: { color: number; form: number; occasion: number }, input: OutfitInput, upper?: CatalogItem, lower?: CatalogItem) {
  const reasons: { code: string; params?: Record<string, string | number> }[] = [];
  if (terms.color === OUTFIT_CONFIG_V0.colorHarmony.neutral) reasons.push({ code: "COLOR_NEUTRAL" });
  else if (terms.color === OUTFIT_CONFIG_V0.colorHarmony.oneAccent) reasons.push({ code: "COLOR_ONE_ACCENT" });
  else if (terms.color > 0) reasons.push({ code: "COLOR_MIXED" });
  if (terms.form > 0 && upper?.fit && lower?.fit) reasons.push({ code: "FIT_BALANCED", params: { upper: upper.fit, lower: lower.fit } });
  if (terms.occasion > 0 && input.occasion) reasons.push({ code: "OCCASION_MATCH", params: { occasion: input.occasion } });
  return reasons;
}

function cheapest(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, rules: OutfitRule[], config: OutfitConfig, frames: Slot[][], sizeUnknown: boolean) {
  let best: number | null = null;
  const pass: RelaxPass = { relaxations: [], useSplit: false, useColorPrefs: false, useStyle: false, useBudget: false };
  for (const frame of frames) {
    const lists = frame.map((slot) => prepareSlot(input, items, stock, slot, null, pass, sizeUnknown).sort((a, b) => a.price - b.price || compareCode(a.sku, b.sku)).slice(0, 8));
    if (lists.some((list) => list.length === 0)) continue;
    const combo = lists.map((list) => list[0]);
    if (evaluateRules(combo, rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }).hard) continue;
    const total = combo.reduce((sum, item) => sum + item.price, 0);
    if (best == null || total < best) best = total;
  }
  return best;
}

function slotCaps(budgetMax: number, frame: Slot[], config: OutfitConfig) {
  const weights = frame.map((slot) => config.budgetSplit[slot] ?? 0);
  const sum = weights.reduce((total, value) => total + value, 0) || 1;
  const caps = weights.map((weight) => Math.floor((budgetMax * weight) / sum));
  const used = caps.reduce((total, value) => total + value, 0);
  caps[0] += budgetMax - used;
  const out = new Map<Slot, number>();
  frame.forEach((slot, index) => out.set(slot, caps[index]));
  return out;
}

function upgradeCap(budgetMax: number, config: OutfitConfig) {
  return Math.floor(budgetMax * (1 + config.upgradeMaxOverPct / 100));
}

function dedupe(outfits: BuiltOutfit[]) {
  const seen = new Set<string>();
  const rows: BuiltOutfit[] = [];
  for (const outfit of outfits) {
    const key = skuKey(outfit.items.map((item) => item.sku));
    if (seen.has(key)) continue;
    seen.add(key);
    rows.push(outfit);
  }
  return rows;
}

export function isSizeUnknown(input: OutfitInput) {
  if (!input.size_profile || input.size_profile.confidence === "unknown") return true;
  return !input.size_profile.top && !input.size_profile.bottom;
}

export function attachAlternatives(outfit: BuiltOutfit, poolItems: CatalogItem[], stock: Map<string, number>, input: OutfitInput, budgetMax: number) {
  outfit.items = outfit.items.map((item) => {
    const current = poolItems.find((row) => row.sku === item.sku);
    const options = poolItems.filter((row) => row.slot === item.slot && row.sku !== item.sku && (stock.get(row.sku) ?? 0) >= 1 && !input.exclude_skus.includes(row.sku) && (!row.colorFamily || !input.color_avoid.includes(row.colorFamily)));
    const alts = options.filter((row) => {
      const next = outfit.total_price - item.price + row.price;
      return next <= budgetMax;
    }).sort((a, b) => a.price - b.price || compareCode(a.sku, b.sku)).slice(0, 3).map((row) => ({ sku: row.sku, price_delta: row.price - item.price }));
    const alternatives: { slot: Slot; items: { sku: string; price_delta: number }[] }[] = alts.length > 0 && current ? [{ slot: item.slot, items: alts }] : [];
    return { ...item, alternatives };
  });
  outfit.alternatives = outfit.items.flatMap((item) => item.alternatives);
  return outfit;
}

export function rescore(items: CatalogItem[], input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  return buildOutfit(items, input, rules, config, budgetMax, confidence, items.reduce((sum, item) => sum + item.price, 0) > budgetMax);
}

