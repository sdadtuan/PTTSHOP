import { evaluationCap, type OutfitConfig } from "./config";
import { OUTFIT_CONFIG_V0 } from "./config";
import { compareRank, labelOutfits, selectDiverse } from "./diversify";
import { compareCode, outfitId, round6 } from "./key";
import { relaxPasses, type RelaxPass } from "./relax";
import { evaluateRules, type OutfitRule } from "./rules";
import { accentCount, colorHarmony, scoreOutfit } from "./score";
import type { CatalogItem, Confidence, Outfit, OutfitInput, OutfitItem, Slot } from "./types";

export type Piece = {
  identity: string;
  sku: string | null;
  productKey: string;
  colorFamily: string | null;
  slot: Slot;
  price: number;
  priceMax: number | null;
  size: string | null;
  sizeStatus: "exact" | "near" | "unknown" | "reject";
  sizeRequested?: string;
  sizeOffered?: string;
  availableSizes: string[];
  members: CatalogItem[];
  item: CatalogItem;
};

export type BuiltOutfit = Outfit & {
  source: CatalogItem[];
  pieces: Piece[];
  harmony: number;
  accents: number;
  occasionScore: number;
  colorReason: string | null;
};

export type ComposeCore = {
  outfits: BuiltOutfit[];
  pool: BuiltOutfit[];
  pieces: Piece[];
  relaxations: string[];
  tried: string[];
  evaluations: number;
  truncated: boolean;
  minBudget: number | null;
  sizeUnknown: boolean;
  confidence: Confidence;
  unconfigured: boolean;
};

export function composeCore(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, rules: OutfitRule[], config: OutfitConfig = OUTFIT_CONFIG_V0): ComposeCore {
  const budgetMax = input.budget_max ?? 0;
  const sizeUnknown = isSizeUnknown(input);
  const confidence: Confidence = sizeUnknown ? "unknown" : input.size_profile?.confidence ?? "unknown";
  const frames = framesFor(input, items, config);
  const empty: ComposeCore = {
    outfits: [],
    pool: [],
    pieces: [],
    relaxations: [],
    tried: [],
    evaluations: 0,
    truncated: false,
    minBudget: null,
    sizeUnknown,
    confidence,
    unconfigured: frames.length === 0,
  };
  if (frames.length === 0) return empty;
  const cap = evaluationCap(config, Math.max(...frames.map((frame) => frame.length)));
  const stats = { evaluations: 0, truncated: false };
  const allow = () => {
    if (stats.evaluations >= cap) {
      stats.truncated = true;
      return false;
    }
    stats.evaluations += 1;
    if (stats.evaluations >= cap) stats.truncated = true;
    return true;
  };
  let chosen: { outfits: BuiltOutfit[]; pool: BuiltOutfit[]; pieces: Piece[]; relaxations: string[] } | null = null;
  const tried: string[] = [];
  const passes = relaxPasses({ colorPrefs: input.color_prefs, styleTags: input.style_tags }).filter((pass) => pass.useBudget);
  for (const pass of passes) {
    for (const code of pass.relaxations) if (!tried.includes(code)) tried.push(code);
    const found = searchPass(input, items, stock, rules, config, frames, pass, budgetMax, sizeUnknown, confidence, allow);
    if (found.outfits.length > 0) {
      chosen = found;
      break;
    }
  }
  const minBudget = cheapest(input, items, stock, rules, config, frames, sizeUnknown);
  return {
    outfits: chosen?.outfits ?? [],
    pool: chosen?.pool ?? [],
    pieces: chosen?.pieces ?? [],
    relaxations: chosen?.relaxations ?? tried,
    tried,
    evaluations: stats.evaluations,
    truncated: stats.truncated,
    minBudget,
    sizeUnknown,
    confidence,
    unconfigured: false,
  };
}

export function framesFor(input: OutfitInput, items: CatalogItem[], config: OutfitConfig): Slot[][] {
  const table = config.frames;
  if (!table) return [];
  const listed = input.occasion ? table[input.occasion] ?? [] : Object.values(table).flatMap((frame) => frame ?? []);
  if (!listed || listed.length === 0) return [];
  if (!input.anchor_sku) return listed.map((frame) => frame.slice());
  const anchor = items.find((item) => item.sku === input.anchor_sku);
  if (!anchor) return [];
  return listed.filter((frame) => frame.includes(anchor.slot)).map((frame) => frame.slice());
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
  const pieces: Piece[] = [];
  for (const frame of frames) {
    const caps = pass.useSplit ? slotCaps(budgetMax, frame, config) : null;
    const bySlot = new Map<Slot, Piece[]>();
    for (const slot of frame) {
      const eligible = prepareSlot(input, items, stock, slot, caps?.get(slot) ?? null, pass, sizeUnknown, config, false);
      const listed = prepareSlot(input, items, stock, slot, caps?.get(slot) ?? null, pass, sizeUnknown, config, true);
      for (const piece of listed) if (!pieces.some((row) => row.identity === piece.identity)) pieces.push(piece);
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
  const selected = selectDiverse(unique, input.n_outfits, config.maxSharedMain).map((outfit) => attachAlternatives({ ...outfit, items: outfit.items.map((item) => ({ ...item })) }, pieces, stock, input, rules, config, budgetMax));
  const upgrade = config.upgradeEnabled ? pool.filter((outfit) => outfit.over_budget).sort(compareRank)[0] : undefined;
  const outfits = upgrade ? [...selected, attachAlternatives({ ...upgrade, label: "NANG_CAP" as const, items: upgrade.items.map((item) => ({ ...item })) }, pieces, stock, input, rules, config, upgradeCap(budgetMax, config))] : selected;
  labelOutfits(outfits, config.notableOccasionMin, (outfit) => outfit.accents, (outfit) => outfit.harmony, (outfit) => outfit.occasionScore);
  return { outfits, pool: unique, pieces, relaxations: pass.relaxations };
}

function prepareSlot(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, slot: Slot, cap: number | null, pass: RelaxPass, sizeUnknown: boolean, config: OutfitConfig, includeInvalid = false) {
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
  if (input.gift) rows = rows.filter((item) => item.slot === "accessory" || item.sizeRun === "freesize");
  const pieces = sizeUnknown
    ? groupUnknown(rows, stock, slot, config)
    : rows.flatMap((item) => {
      const ok = sizeKnownOk(input, item, items, stock, config);
      if (!ok && !includeInvalid) return [];
      const piece = sizedPiece(item, input, items, stock, config);
      if (!ok) piece.sizeStatus = "reject";
      return [piece];
    });
  pieces.sort((a, b) => prelim(b.item, input) - prelim(a.item, input) || compareCode(a.identity, b.identity));
  return pieces;
}

function groupUnknown(rows: CatalogItem[], stock: Map<string, number>, slot: Slot, config: OutfitConfig) {
  const loose = rows.filter((item) => item.slot === "accessory" || item.sizeRun === "freesize");
  const grouped = new Map<string, CatalogItem[]>();
  for (const item of rows) {
    if (item.slot === "accessory" || item.sizeRun === "freesize") continue;
    const key = `${item.productKey}|${item.colorFamily ?? ""}`;
    const list = grouped.get(key) ?? [];
    list.push(item);
    grouped.set(key, list);
  }
  const needed = config.minSizesWhenUnknown ?? 1;
  const pieces: Piece[] = [];
  for (const members of grouped.values()) {
    const live = members.filter((item) => sellable(item, stock) && item.size);
    const sizes = sortSizes(live.map((item) => item.size ?? ""), config);
    if (sizes.length < needed) continue;
    const cheapest = [...live].sort((a, b) => a.price - b.price || compareCode(a.sku, b.sku))[0];
    const prices = live.map((item) => item.price);
    const max = Math.max(...prices);
    pieces.push({
      identity: `${cheapest.productKey}|${cheapest.colorFamily ?? ""}`,
      sku: null,
      productKey: cheapest.productKey,
      colorFamily: cheapest.colorFamily,
      slot,
      price: cheapest.price,
      priceMax: max === cheapest.price ? null : max,
      size: null,
      sizeStatus: "unknown",
      availableSizes: sizes,
      members: live,
      item: cheapest,
    });
  }
  for (const item of loose) pieces.push(sizedPiece(item, { size_profile: { confidence: "unknown" }, style_tags: [], color_prefs: [], color_avoid: [], exclude_skus: [], gift: false, n_outfits: 1, request_id: "", session_ref: "" }, rows, stock, config));
  return pieces;
}

function sizedPiece(item: CatalogItem, input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, config: OutfitConfig): Piece {
  const unknown = item.slot === "accessory" || item.sizeRun === "freesize" || isSizeUnknown(input);
  const requested = requestedSize(input, item.slot);
  const near = !unknown && !!requested && item.size !== requested && isNear(item.size, requested, config) && !hasExact(item, requested, items, stock);
  return {
    identity: item.sku,
    sku: item.sku,
    productKey: item.productKey,
    colorFamily: item.colorFamily,
    slot: item.slot,
    price: item.price,
    priceMax: null,
    size: unknown ? null : item.size,
    sizeStatus: unknown ? "unknown" : near ? "near" : "exact",
    ...(near && requested && item.size ? { sizeRequested: requested, sizeOffered: item.size } : {}),
    availableSizes: unknown && item.sizeRun !== "freesize" && item.slot !== "accessory" ? sortSizes([item.size ?? ""], config) : [],
    members: [item],
    item,
  };
}

function sizeKnownOk(input: OutfitInput, item: CatalogItem, items: CatalogItem[], stock: Map<string, number>, config: OutfitConfig) {
  if (item.slot === "accessory" || item.sizeRun === "freesize") return true;
  const requested = requestedSize(input, item.slot);
  if (!requested || !item.size) return false;
  if (item.size === requested) return true;
  return isNear(item.size, requested, config) && !hasExact(item, requested, items, stock);
}

function hasExact(item: CatalogItem, requested: string, items: CatalogItem[], stock: Map<string, number>) {
  return items.some((row) => row.productKey === item.productKey && row.slot === item.slot && row.size === requested && sellable(row, stock));
}

function sortSizes(sizes: string[], config: OutfitConfig) {
  const unique = [...new Set(sizes.filter(Boolean))];
  return unique.sort((a, b) => {
    const left = config.sizeOrder.indexOf(a);
    const right = config.sizeOrder.indexOf(b);
    if (left >= 0 && right >= 0 && left !== right) return left - right;
    if (left >= 0 && right < 0) return -1;
    if (left < 0 && right >= 0) return 1;
    return compareCode(a, b);
  });
}

export function sellable(item: CatalogItem, stock: Map<string, number>) {
  return item.approved && !item.isDemo && item.saleStatus === "SELLING" && (stock.get(item.sku) ?? 0) >= 1;
}

function requestedSize(input: OutfitInput, slot: Slot) {
  if (slot === "bottom") return input.size_profile?.bottom;
  if (slot === "accessory") return undefined;
  return input.size_profile?.top;
}

function isNear(offered: string | null, requested: string, config: OutfitConfig) {
  const left = config.sizeOrder.indexOf(offered ?? "");
  const right = config.sizeOrder.indexOf(requested);
  if (left < 0 || right < 0) return false;
  return Math.abs(left - right) === 1;
}

function prelim(item: CatalogItem, input: OutfitInput) {
  const occasion = !input.occasion || item.occasions.length === 0 ? 0 : item.occasions.includes(input.occasion) ? 1 : 0;
  const style = input.style_tags.length === 0 || item.styles.length === 0 ? 0 : item.styles.some((tag) => input.style_tags.includes(tag)) ? 1 : 0;
  return occasion * 2 + style;
}

function beamSearch(frame: Slot[], bySlot: Map<Slot, Piece[]>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, pass: RelaxPass, allow: () => boolean) {
  let beam: Piece[][] = [[]];
  for (const slot of frame) {
    const next: { combo: Piece[]; score: number; price: number; key: string }[] = [];
    const candidates = bySlot.get(slot) ?? [];
    for (const partial of beam) {
      for (const item of candidates) {
        if (!allow()) return complete(beam, frame);
        const combo = [...partial, item];
        const total = combo.reduce((sum, row) => sum + row.price, 0);
        if (pass.useBudget && total > budgetMax) continue;
        if (evaluateRules(combo.map((row) => row.item), rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }, config).hard) continue;
        const scored = scoreOutfit({
          items: combo.map((row) => row.item),
          occasion: input.occasion,
          styleTags: input.style_tags,
          budgetMin: input.budget_min,
          budgetMax,
          confidence: isSizeUnknown(input) ? "unknown" : input.size_profile?.confidence ?? "unknown",
          config,
        });
        next.push({ combo, score: round6(scored.score), price: total, key: combo.map((row) => row.identity).sort(compareCode).join("|") });
      }
    }
    next.sort((a, b) => b.score - a.score || a.price - b.price || compareCode(a.key, b.key));
    beam = next.slice(0, config.beamWidth).map((row) => row.combo);
  }
  return complete(beam, frame);
}

function complete(beam: Piece[][], frame: Slot[]) {
  return beam.filter((combo) => combo.length === frame.length);
}

function buildOutfit(pieces: Piece[], input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence, upgrade: boolean): BuiltOutfit | null {
  const verdict = evaluateRules(pieces.map((piece) => piece.item), rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }, config);
  if (verdict.hard) return null;
  const scored = scoreOutfit({
    items: pieces.map((piece) => piece.item),
    occasion: input.occasion,
    styleTags: input.style_tags,
    budgetMin: input.budget_min,
    budgetMax,
    confidence,
    config,
    penalty: verdict.penalty,
  });
  const harmony = colorHarmony(pieces.map((piece) => piece.colorFamily), config);
  const total = pieces.reduce((sum, item) => sum + item.price, 0);
  const over = upgrade && total > budgetMax;
  const upper = pieces.find((item) => item.slot === "top" || item.slot === "dress");
  const lower = pieces.find((item) => item.slot === "bottom");
  const outfitItems = pieces.map((piece) => toItem(piece));
  return {
    id: outfitId(pieces.map((piece) => piece.identity)),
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
    reasons: reasonsFor(harmony.reason, scored.terms, input, upper?.item, lower?.item),
    confidence_size: confidence,
    alternatives: [],
    source: pieces.map((piece) => piece.item),
    pieces,
    harmony: round6(scored.terms.color + scored.terms.form),
    accents: accentCount(pieces.map((piece) => piece.colorFamily), config),
    occasionScore: round6(scored.terms.occasion),
    colorReason: harmony.reason,
  };
}

function toItem(piece: Piece): OutfitItem {
  return {
    sku: piece.sku,
    product_key: piece.productKey,
    color_family: piece.colorFamily,
    slot: piece.slot,
    size: piece.size,
    size_status: piece.sizeStatus === "reject" ? "unknown" : piece.sizeStatus,
    ...(piece.sizeRequested && piece.sizeOffered ? { size_requested: piece.sizeRequested, size_offered: piece.sizeOffered } : {}),
    available_sizes: piece.availableSizes,
    price: piece.price,
    ...(piece.priceMax != null ? { price_max: piece.priceMax } : {}),
    image_url: piece.item.imageUrl,
    url: piece.item.url,
    alternatives: [],
  };
}

function reasonsFor(colorReason: string | null, terms: { form: number; occasion: number }, input: OutfitInput, upper?: CatalogItem, lower?: CatalogItem) {
  const reasons: { code: string; params?: Record<string, string | number> }[] = [];
  if (colorReason) reasons.push({ code: colorReason });
  if (terms.form > 0 && upper?.fit && lower?.fit) reasons.push({ code: "FIT_BALANCED", params: { upper: upper.fit, lower: lower.fit } });
  if (terms.occasion > 0 && input.occasion) reasons.push({ code: "OCCASION_MATCH", params: { occasion: input.occasion } });
  return reasons;
}

function cheapest(input: OutfitInput, items: CatalogItem[], stock: Map<string, number>, rules: OutfitRule[], config: OutfitConfig, frames: Slot[][], sizeUnknown: boolean) {
  let best: number | null = null;
  const pass: RelaxPass = { relaxations: [], useSplit: false, useColorPrefs: false, useStyle: false, useBudget: false };
  for (const frame of frames) {
    const lists = frame.map((slot) => prepareSlot(input, items, stock, slot, null, pass, sizeUnknown, config).sort((a, b) => a.price - b.price || compareCode(a.identity, b.identity)).slice(0, 8));
    if (lists.some((list) => list.length === 0)) continue;
    const combo = lists.map((list) => list[0]);
    if (evaluateRules(combo.map((piece) => piece.item), rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }, config).hard) continue;
    const total = combo.reduce((sum, item) => sum + item.price, 0);
    if (best == null || total < best) best = total;
  }
  return best;
}

function slotCaps(budgetMax: number, frame: Slot[], config: OutfitConfig) {
  if (frame.some((slot) => config.budgetSplit[slot] == null)) return null;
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
    if (seen.has(outfit.id)) continue;
    seen.add(outfit.id);
    rows.push(outfit);
  }
  return rows;
}

export function isSizeUnknown(input: OutfitInput) {
  if (!input.size_profile || input.size_profile.confidence === "unknown") return true;
  return !input.size_profile.top && !input.size_profile.bottom;
}

export function attachAlternatives(outfit: BuiltOutfit, pool: Piece[], stock: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number) {
  const next: BuiltOutfit = { ...outfit, items: outfit.items.map((item) => ({ ...item, alternatives: [] })), pieces: outfit.pieces.slice(), alternatives: [] };
  next.items = next.items.map((item, index) => {
    const current = next.pieces[index];
    if (!current) return item;
    if (input.anchor_sku && current.members.some((member) => member.sku === input.anchor_sku)) return item;
    const options = pool.filter((row) => row.slot === current.slot && row.identity !== current.identity && pieceLive(row, stock, config));
    const alts = options.filter((row) => {
      // Phòng thủ kép với sizeChoiceOk: bỏ riêng một chốt thì test size vẫn xanh.
      if (row.sizeStatus === "reject") return false;
      if (input.gift && row.slot !== "accessory" && row.item.sizeRun !== "freesize") return false;
      if (input.exclude_skus.some((sku) => row.members.some((member) => member.sku === sku))) return false;
      if (row.colorFamily && input.color_avoid.includes(row.colorFamily)) return false;
      if (!sizeChoiceOk(input, row)) return false;
      const replaced = next.pieces.slice();
      replaced[index] = row;
      const total = replaced.reduce((sum, piece) => sum + piece.price, 0);
      if (total > budgetMax) return false;
      return !evaluateRules(replaced.map((piece) => piece.item), rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }, config).hard;
    }).sort((a, b) => a.price - b.price || compareCode(a.identity, b.identity)).slice(0, 3);
    const alternatives = alts.length > 0 ? [{ slot: item.slot, items: alts.map((row) => ({ sku: row.sku, product_key: row.productKey, color_family: row.colorFamily, price_delta: row.price - item.price })) }] : [];
    return { ...item, alternatives };
  });
  next.alternatives = next.items.flatMap((item) => item.alternatives);
  return next;
}

function sizeChoiceOk(input: OutfitInput, row: Piece) {
  if (input.gift || isSizeUnknown(input) || row.slot === "accessory" || row.item.sizeRun === "freesize") return true;
  // Phòng thủ kép với chốt reject trong attachAlternatives.
  if (row.sizeStatus === "reject") return false;
  const requested = requestedSize(input, row.slot);
  if (!requested) return false;
  if (row.size === requested) return true;
  return row.sizeStatus === "near";
}

export function refreshPiece(piece: Piece, stock: Map<string, number>, config: OutfitConfig): Piece | null {
  if (piece.sizeStatus === "reject") return null;
  if (piece.sku) return (stock.get(piece.sku) ?? 0) >= 1 ? piece : null;
  const needed = config.minSizesWhenUnknown ?? 1;
  const members = piece.members.filter((member) => member.size && (stock.get(member.sku) ?? 0) >= 1);
  const sizes = sortSizes(members.map((member) => member.size ?? ""), config);
  if (sizes.length < needed || !members.length) return null;
  const cheapest = [...members].sort((a, b) => a.price - b.price || compareCode(a.sku, b.sku))[0];
  const max = Math.max(...members.map((member) => member.price));
  return {
    ...piece,
    members,
    item: cheapest,
    price: cheapest.price,
    priceMax: max === cheapest.price ? null : max,
    size: null,
    sizeStatus: "unknown",
    availableSizes: sizes,
  };
}

export function pieceLive(piece: Piece, stock: Map<string, number>, config: OutfitConfig) {
  if (piece.sku) return (stock.get(piece.sku) ?? 0) >= 1;
  const needed = config.minSizesWhenUnknown ?? 1;
  return piece.members.filter((member) => (stock.get(member.sku) ?? 0) >= 1).length >= needed;
}

export function rescore(pieces: Piece[], input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  return buildOutfit(pieces, input, rules, config, budgetMax, confidence, pieces.reduce((sum, item) => sum + item.price, 0) > budgetMax);
}
