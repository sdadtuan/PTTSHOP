import { createHash } from "node:crypto";
import { OUTFIT_CONFIG_V0, type OutfitConfig } from "./config";
import { attachAlternatives, composeCore, isSizeUnknown, rescore, type BuiltOutfit } from "./compose";
import { labelOutfits } from "./diversify";
import { outfitComposerEnabled } from "./flag";
import { compareCode, skuKey } from "./key";
import { needInfoQuestions, parseOutfitInput } from "./schema";
import type { CatalogPort, InventoryPort, RulesPort } from "./ports";
import type { OutfitRule } from "./rules";
import type { CatalogItem, Confidence, Outfit, OutfitInput, OutfitResult, OutfitStatus } from "./types";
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
  const externalMs = Math.min(config.externalCallTimeoutMs ?? PROPOSED_EXTERNAL_MS, config.totalDeadlineMs ?? PROPOSED_TOTAL_MS);
  try {
    const items = await withTimeout(deps.catalog.listCandidates({ slots: [...SLOTS], now: deps.now }), externalMs, "CATALOG_ERROR");
    const stock = await withTimeout(deps.inventory.available(items.map((item) => item.sku)), externalMs, "INVENTORY_ERROR");
    const rules = await deps.rules.activeRules();
    if (input.anchor_sku && !anchorSellable(input.anchor_sku, items, stock)) {
      return { ...base(input.request_id, "ANCHOR_UNAVAILABLE", config, deps.now), rules_version: "none", catalog_snapshot: "unavailable" };
    }
    const core = composeCore(input, items, stock, rules, config);
    let outfits = core.outfits.map((outfit) => attachAlternatives(outfit, items, stock, input, budgetMax));
    const live = await withTimeout(deps.inventory.available(skusOf(outfits, items)), externalMs, "INVENTORY_ERROR");
    outfits = reconcile(outfits, core.pool, items, live, input, rules, config, budgetMax, core.confidence);
    labelOutfits(outfits, config.notableOccasionMin, (outfit) => outfit.harmony, (outfit) => outfit.accents, (outfit) => outfit.occasionScore);
    const snapshot = createHash("sha256").update(skuKey(items.map((item) => item.sku))).digest("hex").slice(0, 16);
    const status: OutfitStatus = outfits.length > 0 ? "OK" : "NO_MATCH";
    return {
      ...base(input.request_id, status, config, deps.now),
      outfits: outfits.map(publicOutfit),
      flags: flagsFor(input, core.sizeUnknown),
      relaxations: core.relaxations,
      follow_up: core.sizeUnknown && outfits.length > 0 ? ["ASK_SIZE"] : [],
      hints: status === "NO_MATCH" ? { min_budget_needed: core.minBudget, relax_options: core.relaxations } : null,
      rules_version: rulesVersion(rules),
      catalog_snapshot: snapshot,
      stats: { evaluations: core.evaluations },
    };
  } catch (error) {
    const reason = error instanceof PortFailure ? error.reason : "INTERNAL";
    return { ...base(input.request_id, "FALLBACK", config, deps.now), fallback: { reason } };
  }
}

function reconcile(selected: BuiltOutfit[], pool: BuiltOutfit[], items: CatalogItem[], live: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  const lookup = new Map(items.map((item) => [item.sku, item]));
  const used = new Set<string>();
  const ready: BuiltOutfit[] = [];
  const queue = [...selected.filter((outfit) => !outfit.over_budget), ...pool];
  for (const outfit of queue) {
    const key = skuKey(outfit.items.map((item) => item.sku));
    if (used.has(key)) continue;
    const swapped = swapOutfit(outfit, lookup, live, input, rules, config, budgetMax, confidence);
    if (!swapped) continue;
    const swappedKey = skuKey(swapped.items.map((item) => item.sku));
    if (used.has(swappedKey)) continue;
    if (ready.some((current) => current.items.filter((item) => item.slot === "top" || item.slot === "bottom" || item.slot === "dress").filter((item) => swapped.items.some((other) => other.sku === item.sku)).length > config.maxSharedMain)) continue;
    used.add(swappedKey);
    ready.push(swapped);
    if (ready.filter((row) => !row.over_budget).length >= input.n_outfits) break;
  }
  const upgrade = selected.find((outfit) => outfit.over_budget);
  if (upgrade && config.upgradeEnabled) {
    const swapped = swapOutfit(upgrade, lookup, live, input, rules, config, upgradeCap(budgetMax, config), confidence);
    if (swapped && swapped.total_price > budgetMax && swapped.total_price <= upgradeCap(budgetMax, config)) ready.push({ ...swapped, label: "NANG_CAP", over_budget: true, over_budget_vnd: swapped.total_price - budgetMax });
  }
  return ready;
}

function swapOutfit(outfit: BuiltOutfit, lookup: Map<string, CatalogItem>, live: Map<string, number>, input: OutfitInput, rules: OutfitRule[], config: OutfitConfig, budgetMax: number, confidence: Confidence) {
  let source = outfit.source.map((item) => lookup.get(item.sku) ?? item);
  for (let index = 0; index < source.length; index += 1) {
    const item = source[index];
    if ((live.get(item.sku) ?? 0) >= 1) continue;
    const altSku = outfit.items[index]?.alternatives.flatMap((group) => group.items).map((alt) => alt.sku).find((sku) => (live.get(sku) ?? 0) >= 1);
    const alt = altSku ? lookup.get(altSku) : undefined;
    if (!alt) return null;
    const next = source.slice();
    next[index] = alt;
    const total = next.reduce((sum, row) => sum + row.price, 0);
    if (total > budgetMax) return null;
    source = next;
  }
  const rebuilt = rescore(source, input, rules, config, budgetMax, confidence);
  return rebuilt ? attachAlternatives(rebuilt, [...lookup.values()], live, input, budgetMax) : null;
}

function skusOf(outfits: BuiltOutfit[], items: CatalogItem[]) {
  const skus = new Set<string>(items.map((item) => item.sku));
  for (const outfit of outfits) {
    for (const item of outfit.items) {
      skus.add(item.sku);
      for (const group of item.alternatives) for (const alt of group.items) skus.add(alt.sku);
    }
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
    alternatives: outfit.alternatives,
  };
}

function flagsFor(input: OutfitInput, sizeUnknown: boolean) {
  const flags: string[] = [];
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
    stats: { evaluations: 0 },
  };
}

function requestId(raw: unknown) {
  if (!raw || typeof raw !== "object") return "";
  const value = (raw as { request_id?: unknown }).request_id;
  return typeof value === "string" && value.length <= 64 ? value : "";
}

class PortFailure extends Error {
  constructor(readonly reason: "CATALOG_ERROR" | "INVENTORY_ERROR" | "TIMEOUT") {
    super(reason);
  }
}

async function withTimeout<T>(work: Promise<T>, ms: number, reason: "CATALOG_ERROR" | "INVENTORY_ERROR") {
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
