import { createHash } from "node:crypto";
import { OUTFIT_CONFIG_V0, type OutfitConfig } from "./config";
import { attachAlternatives, composeCore, isSizeUnknown, refreshPiece, rescore, type BuiltOutfit, type Piece } from "./compose";
import { compareRank, labelOutfits } from "./diversify";
import { outfitComposerEnabled } from "./flag";
import { compareCode, itemIdentity, skuKey } from "./key";
import { evaluateRules, type OutfitRule } from "./rules";
import { needInfoQuestions, parseOutfitInput } from "./schema";
import type { CatalogPort, InventoryPort, RulesPort } from "./ports";
import type { CatalogItem, Confidence, Outfit, OutfitAlt, OutfitInput, OutfitResult, OutfitStatus } from "./types";
import { SLOTS } from "./types";

export type OutfitDeps = {
  now: string;
  catalog: CatalogPort;
  inventory: InventoryPort;
  rules: RulesPort;
  config?: OutfitConfig;
  env?: { OUTFIT_COMPOSER_ENABLED?: string };
};

const PROPOSED_EXTERNAL_MS = 500;
const PROPOSED_TOTAL_MS = 1500;

export async function runOutfitComposer(raw: unknown, deps: OutfitDeps): Promise<OutfitResult> {
  const config = deps.config ?? OUTFIT_CONFIG_V0;
  if (!outfitComposerEnabled(deps.env)) {
    return base(requestId(raw), "DISABLED", config, deps.now);
  }
  const parsed = parseOutfitInput(raw);
  if (!parsed.ok) {
    return { ...base(parsed.request_id, "INVALID_INPUT", config, deps.now), issues: parsed.issues };
  }
  const input = parsed.value;
  const questions = needInfoQuestions(input);
  if (questions.length > 0) {
    return { ...base(input.request_id, "NEED_INFO", config, deps.now), questions };
  }
  const budgetMax = input.budget_max ?? 0;
  if (!framesConfigured(input, config)) {
    return {
      ...base(input.request_id, "NO_MATCH", config, deps.now),
      flags: flagsFor(input, isSizeUnknown(input), true),
      hints: { min_budget_needed: null, relax_options: [] },
    };
  }
  const totalMs = config.totalDeadlineMs ?? PROPOSED_TOTAL_MS;
  const externalMs = Math.min(config.externalCallTimeoutMs ?? PROPOSED_EXTERNAL_MS, totalMs);
  let expired = false;
  const totalTimer = setTimeout(() => {
    expired = true;
  }, totalMs);
  try {
    const items = await withTimeout(deps.catalog.listCandidates({ slots: [...SLOTS], now: deps.now }), externalMs, "CATALOG_ERROR");
    if (expired) throw new PortFailure("TIMEOUT");
    const stock = await withTimeout(deps.inventory.available(items.map((item) => item.sku)), externalMs, "INVENTORY_ERROR");
    if (expired) throw new PortFailure("TIMEOUT");
    const rules = await withTimeout(deps.rules.activeRules(), externalMs, "INTERNAL");
    if (expired) throw new PortFailure("TIMEOUT");
    if (input.anchor_sku && !anchorSellable(input.anchor_sku, items, stock)) {
      return { ...base(input.request_id, "ANCHOR_UNAVAILABLE", config, deps.now), rules_version: "none", catalog_snapshot: "unavailable" };
    }
    const core = composeCore(input, items, stock, rules, config);
    const liveSkus = skusOf(core.outfits, core.pool, core.pieces);
    const live = liveSkus.length > 0 ? await withTimeout(deps.inventory.available(liveSkus), externalMs, "INVENTORY_ERROR") : stock;
    if (expired) throw new PortFailure("TIMEOUT");
    const outfits = reconcile(core.outfits, core.pool, core.pieces, live, input, rules, config, budgetMax, core.confidence);
    labelOutfits(outfits, config.notableOccasionMin, (outfit) => outfit.harmony, (outfit) => outfit.accents, (outfit) => outfit.occasionScore);
    const snapshot = createHash("sha256").update(skuKey(items.map((item) => item.sku))).digest("hex").slice(0, 16);
    const status: OutfitStatus = outfits.length > 0 ? "OK" : "NO_MATCH";
    return {
      ...base(input.request_id, status, config, deps.now),
      outfits: outfits.map(publicOutfit),
      flags: flagsFor(input, core.sizeUnknown, core.unconfigured),
      relaxations: core.unconfigured ? [] : core.relaxations,
      follow_up: core.sizeUnknown && outfits.length > 0 ? ["ASK_SIZE"] : [],
      hints: status === "NO_MATCH" ? { min_budget_needed: core.unconfigured ? null : core.minBudget, relax_options: core.unconfigured ? [] : core.tried } : null,
      rules_version: rulesVersion(rules),
      catalog_snapshot: snapshot,
      stats: { evaluations: core.evaluations, truncated: core.truncated },
    };
  } catch (error) {
    const reason = error instanceof PortFailure ? error.reason : "INTERNAL";
    return { ...base(input.request_id, "FALLBACK", config, deps.now), fallback: { reason } };
  } finally {
    clearTimeout(totalTimer);
  }
}

function reconcile(selected: BuiltOutfit[], pool: BuiltOutfit[], catalog: Piece[], live: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  const used = new Set<string>();
  const ready: BuiltOutfit[] = [];
  const queue = [...selected.filter((outfit) => !outfit.over_budget), ...pool];
  for (const outfit of queue) {
    if (used.has(outfit.id)) continue;
    const swapped = swapOutfit(outfit, catalog, live, input, rules, config, budgetMax, confidence);
    if (!swapped || used.has(swapped.id)) continue;
    const shared = ready.some((current) => current.items.filter((item) => item.slot === "top" || item.slot === "bottom" || item.slot === "dress").filter((item) => swapped.items.some((other) => itemIdentity(other) === itemIdentity(item))).length > config.maxSharedMain);
    if (shared) continue;
    used.add(swapped.id);
    ready.push(swapped);
    if (ready.filter((row) => !row.over_budget).length >= input.n_outfits) break;
  }
  const upgrade = selected.find((outfit) => outfit.over_budget);
  if (upgrade && config.upgradeEnabled) {
    const swapped = swapOutfit(upgrade, catalog, live, input, rules, config, upgradeCap(budgetMax, config), confidence);
    if (swapped && swapped.total_price > budgetMax && swapped.total_price <= upgradeCap(budgetMax, config)) ready.push({ ...swapped, label: "NANG_CAP", over_budget: true, over_budget_vnd: swapped.total_price - budgetMax });
  }
  // Chỉ sắp lại bộ đã chọn. Không kéo bộ ngoài top n_outfits vào thay bộ đã rơi điểm.
  const mains = ready.filter((outfit) => !outfit.over_budget).sort(compareRank);
  const upgrades = ready.filter((outfit) => outfit.over_budget);
  return [...mains, ...upgrades];
}

function swapOutfit(outfit: BuiltOutfit, catalog: Piece[], live: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  let pieces = outfit.pieces.map((piece) => refreshPiece(piece, live, config));
  for (let index = 0; index < pieces.length; index += 1) {
    if (pieces[index]) continue;
    const replacement = firstFit(outfit, pieces, index, catalog, live, input, rules, config, budgetMax);
    if (!replacement) return null;
    pieces = replacement;
  }
  if (pieces.some((piece) => !piece)) return null;
  let concrete = pieces as Piece[];
  if (totalOf(concrete) > budgetMax) {
    let relieved: Piece[] | null = null;
    for (let index = 0; index < concrete.length; index += 1) {
      const candidate = filled(firstFit(outfit, concrete, index, catalog, live, input, rules, config, budgetMax));
      if (candidate && totalOf(candidate) <= budgetMax) {
        relieved = candidate;
        break;
      }
    }
    if (!relieved) return null;
    concrete = relieved;
  }
  const rebuilt = rescore(concrete, input, rules, config, budgetMax, confidence);
  if (!rebuilt || rebuilt.total_price > budgetMax) return null;
  return attachAlternatives(rebuilt, catalog, live, input, rules, config, budgetMax);
}

function totalOf(pieces: Piece[]) {
  return pieces.reduce((sum, piece) => sum + piece.price, 0);
}

function filled(rows: (Piece | null)[] | null): Piece[] | null {
  if (!rows || rows.some((piece) => !piece)) return null;
  return rows as Piece[];
}

function firstFit(outfit: BuiltOutfit, pieces: (Piece | null)[], index: number, catalog: Piece[], live: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number) {
  const alts = outfit.items[index]?.alternatives.flatMap((group) => group.items) ?? [];
  for (const alt of alts) {
    const found = findPiece(alt, catalog);
    const nextPiece = found ? refreshPiece(found, live, config) : null;
    if (!nextPiece) continue;
    const next = pieces.slice();
    next[index] = nextPiece;
    if (next.some((piece) => !piece)) return next;
    const concrete = next as Piece[];
    if (totalOf(concrete) > budgetMax) continue;
    if (evaluateRules(concrete.map((piece) => piece.item), rules, { colorAvoid: input.color_avoid, exclude: input.exclude_skus }, config).hard) continue;
    return concrete;
  }
  return null;
}

function framesConfigured(input: OutfitInput, config: OutfitConfig) {
  const table = config.frames;
  if (!table) return false;
  const lists = input.occasion ? [table[input.occasion]] : Object.values(table);
  return lists.some((list) => Array.isArray(list) && list.length > 0);
}

function findPiece(alt: OutfitAlt, catalog: Piece[]) {
  if (alt.sku) return catalog.find((piece) => piece.sku === alt.sku);
  return catalog.find((piece) => piece.sku == null && piece.productKey === alt.product_key && piece.colorFamily === (alt.color_family ?? null));
}

function skusOf(selected: BuiltOutfit[], pool: BuiltOutfit[], catalog: Piece[]) {
  const ids = new Set<string>();
  for (const outfit of [...selected, ...pool]) {
    for (const piece of outfit.pieces) ids.add(piece.identity);
    for (const item of outfit.items) {
      for (const group of item.alternatives) {
        for (const alt of group.items) {
          const found = findPiece(alt, catalog);
          if (found) ids.add(found.identity);
        }
      }
    }
  }
  const skus = new Set<string>();
  for (const piece of catalog) {
    if (!ids.has(piece.identity)) continue;
    for (const member of piece.members) skus.add(member.sku);
  }
  return [...skus];
}

function anchorSellable(sku: string, items: CatalogItem[], stock: Map<string, number>) {
  const item = items.find((row) => row.sku === sku);
  return !!item && item.approved && !item.isDemo && item.saleStatus === "SELLING" && (stock.get(sku) ?? 0) >= 1;
}

function publicOutfit(outfit: BuiltOutfit): Outfit {
  return {
    id: outfit.id,
    label: outfit.label,
    items: outfit.items,
    total_price: outfit.total_price,
    over_budget: outfit.over_budget,
    over_budget_vnd: outfit.over_budget_vnd,
    score: outfit.score,
    score_breakdown: outfit.score_breakdown,
    reasons: outfit.reasons,
    confidence_size: outfit.confidence_size,
    alternatives: outfit.items.flatMap((item) => item.alternatives.map((group) => ({
      slot: group.slot,
      items: group.items.map((alt) => ({
        sku: alt.sku,
        price_delta: alt.price_delta,
        product_key: alt.product_key,
        color_family: alt.color_family ?? null,
      })),
    }))),
  };
}

function flagsFor(input: OutfitInput, sizeUnknown: boolean, unconfigured: boolean) {
  const flags: string[] = [];
  if (unconfigured) flags.push("FRAMES_UNCONFIGURED");
  if (sizeUnknown || isSizeUnknown(input)) flags.push("size_unknown");
  if (input.gift) flags.push("gift");
  return flags;
}

function rulesVersion(rules: OutfitRule[]) {
  const ids = rules.filter((rule) => rule.active).map((rule) => rule.id).sort(compareCode);
  if (ids.length === 0) return "none";
  return createHash("sha256").update(ids.join("|")).digest("hex").slice(0, 12);
}

function upgradeCap(budgetMax: number, config: OutfitConfig) {
  return Math.floor(budgetMax * (1 + config.upgradeMaxOverPct / 100));
}

function base(requestIdValue: string, status: OutfitStatus, config: OutfitConfig, now: string): OutfitResult {
  return {
    status,
    request_id: requestIdValue,
    outfits: [],
    flags: [],
    relaxations: [],
    follow_up: [],
    questions: [],
    hints: null,
    fallback: null,
    checked_at: now,
    config_version: config.config_version,
    rules_version: "none",
    catalog_snapshot: "none",
    stats: { evaluations: 0, truncated: false },
  };
}

function requestId(raw: unknown) {
  if (!raw || typeof raw !== "object") return "";
  const value = (raw as { request_id?: unknown }).request_id;
  return typeof value === "string" && value.length <= 64 ? value : "";
}

class PortFailure extends Error {
  constructor(readonly reason: "CATALOG_ERROR" | "INVENTORY_ERROR" | "TIMEOUT" | "INTERNAL") {
    super(reason);
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number, reason: "CATALOG_ERROR" | "INVENTORY_ERROR" | "INTERNAL") {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      work,
      new Promise<T>((_resolve, reject) => {
        timer = setTimeout(() => reject(new PortFailure("TIMEOUT")), ms);
      }),
    ]);
  } catch (error) {
    if (error instanceof PortFailure) throw error;
    throw new PortFailure(reason);
  } finally {
    if (timer) clearTimeout(timer);
  }
}
