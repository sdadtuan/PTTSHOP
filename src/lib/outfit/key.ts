import { createHash } from "node:crypto";

export function compareCode(a: string, b: string) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

export function skuKey(skus: string[]) {
  return [...skus].sort(compareCode).join("|");
}

export function outfitId(keys: string[]) {
  return createHash("sha256").update(skuKey(keys)).digest("hex").slice(0, 16);
}

export function itemIdentity(item: { sku: string | null; product_key?: string; color_family?: string | null }) {
  return item.sku ?? `${item.product_key ?? ""}#${item.color_family ?? ""}`;
}

export function round6(value: number) {
  return Math.round(value * 1_000_000) / 1_000_000;
}

export function clamp01(value: number) {
  if (!Number.isFinite(value)) return 0;
  return Math.min(1, Math.max(0, value));
}
