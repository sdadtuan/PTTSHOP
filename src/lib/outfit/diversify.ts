import { compareCode, itemIdentity } from "./key";
import type { CatalogItem, Outfit } from "./types";
import { MAIN_SLOTS } from "./types";

export function sharedMain(a: { sku: string | null; slot: string; product_key?: string; color_family?: string | null }[], b: { sku: string | null; slot: string; product_key?: string; color_family?: string | null }[]) {
  const left = new Set(a.filter((item) => (MAIN_SLOTS as readonly string[]).includes(item.slot)).map((item) => itemIdentity(item)));
  return b.filter((item) => (MAIN_SLOTS as readonly string[]).includes(item.slot) && left.has(itemIdentity(item))).length;
}

export function selectDiverse<T extends { items: { sku: string | null; slot: string; product_key?: string; color_family?: string | null }[] }>(ranked: T[], count: number, maxSharedMain: number) {
  const picked: T[] = [];
  for (const outfit of ranked) {
    if (picked.length >= count) break;
    if (picked.some((current) => sharedMain(current.items, outfit.items) > maxSharedMain)) continue;
    picked.push(outfit);
  }
  return picked;
}

export function compareRank(a: { score: number; total_price: number; items: { sku: string | null; product_key?: string; color_family?: string | null }[] }, b: { score: number; total_price: number; items: { sku: string | null; product_key?: string; color_family?: string | null }[] }) {
  if (a.score !== b.score) return b.score - a.score;
  if (a.total_price !== b.total_price) return a.total_price - b.total_price;
  const left = a.items.map((item) => itemIdentity(item)).sort(compareCode).join("|");
  const right = b.items.map((item) => itemIdentity(item)).sort(compareCode).join("|");
  return compareCode(left, right);
}

export function labelOutfits<T extends { label: Outfit["label"]; over_budget: boolean; total_price: number }>(outfits: T[], notableMin: number | null, accentOf: (outfit: T) => number, harmonyOf: (outfit: T) => number, occasionOf: (outfit: T) => number) {
  const open = () => outfits.filter((outfit) => outfit.label == null && !outfit.over_budget);
  const mark = (choice: T | undefined, label: Outfit["label"]) => {
    if (choice) choice.label = label;
  };
  mark(best(open(), (outfit) => harmonyOf(outfit)), "AN_TOAN");
  mark(best(open(), (outfit) => -outfit.total_price), "TIET_KIEM");
  if (notableMin != null) {
    const notable = open().filter((outfit) => occasionOf(outfit) >= notableMin);
    mark(best(notable, (outfit) => accentOf(outfit)), "NOI_BAT");
  }
}

function best<T>(list: T[], score: (item: T) => number) {
  let choice: T | undefined;
  let high = -Infinity;
  for (const item of list) {
    const value = score(item);
    if (value > high) {
      high = value;
      choice = item;
    }
  }
  return choice;
}

export type { CatalogItem };
