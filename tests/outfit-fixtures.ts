import { OUTFIT_CONFIG_V0, type OutfitConfig } from "@/lib/outfit/config";
import type { CatalogItem, Occasion, Slot } from "@/lib/outfit/types";
import type { OutfitDeps } from "@/lib/outfit/run";
import type { OutfitRule } from "@/lib/outfit/rules";

export const SESSION = "ab".repeat(32);

export function framed(frame: Slot[][] = [["top", "bottom"]], occasion: Occasion = "play"): OutfitConfig {
  return { ...OUTFIT_CONFIG_V0, frames: { [occasion]: frame } };
}

export function mulberry32(seed: number) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let next = state;
    next = Math.imul(next ^ (next >>> 15), next | 1);
    next ^= next + Math.imul(next ^ (next >>> 7), next | 61);
    return ((next ^ (next >>> 14)) >>> 0) / 4294967296;
  };
}

export function shuffle<T>(rand: () => number, list: T[]) {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(rand() * (index + 1));
    const current = copy[index];
    copy[index] = copy[swap];
    copy[swap] = current;
  }
  return copy;
}

export function item(partial: Partial<CatalogItem> & Pick<CatalogItem, "sku" | "slot">): CatalogItem {
  return {
    productKey: partial.productKey ?? partial.sku,
    price: 150000,
    colorFamily: "black",
    patternLevel: "plain",
    fit: "regular",
    occasions: ["play"],
    styles: ["basic"],
    sizeRun: "sized",
    size: partial.slot === "accessory" ? null : "M",
    approved: true,
    isDemo: false,
    saleStatus: "SELLING",
    campaign: false,
    imageUrl: null,
    url: "/san-pham/thu-nghiem",
    ...partial,
  };
}

export function pair(prefix = "TEST"): CatalogItem[] {
  return [
    item({ sku: `${prefix}-TOP-001`, slot: "top", productKey: `${prefix}-TOP`, colorFamily: "black", fit: "regular" }),
    item({ sku: `${prefix}-BOTTOM-001`, slot: "bottom", productKey: `${prefix}-BOTTOM`, colorFamily: "beige", fit: "regular" }),
  ];
}

export function stocked(items: CatalogItem[], extra: Record<string, number> = {}) {
  const map = new Map(items.map((row) => [row.sku, extra[row.sku] ?? 2]));
  return map;
}

export function deps(items: CatalogItem[], options: { stock?: Map<string, number>; rules?: OutfitRule[]; inventory?: OutfitDeps["inventory"]; catalog?: OutfitDeps["catalog"]; env?: { OUTFIT_COMPOSER_ENABLED?: string }; config?: OutfitConfig } = {}): OutfitDeps {
  return {
    now: "2026-12-07T08:00:00.000Z",
    catalog: options.catalog ?? { async listCandidates() { return items; } },
    inventory: options.inventory ?? { async available() { return options.stock ?? stocked(items); } },
    rules: { async activeRules() { return options.rules ?? []; } },
    config: options.config ?? framed(),
    env: options.env ?? { OUTFIT_COMPOSER_ENABLED: "1" },
  };
}

export function request(partial: Record<string, unknown> = {}) {
  return {
    request_id: "req-1",
    session_ref: SESSION,
    occasion: "play",
    budget_max: 500000,
    size_profile: { top: "M", bottom: "M", confidence: "high" },
    ...partial,
  };
}

export function grid(slot: Slot, count: number, price: number) {
  return Array.from({ length: count }, (_value, index) => item({
    sku: `TEST-${slot.toUpperCase()}-${String(index + 1).padStart(3, "0")}`,
    slot,
    productKey: `TEST-${slot}-${index + 1}`,
    price,
    colorFamily: index % 2 === 0 ? "black" : "white",
  }));
}
