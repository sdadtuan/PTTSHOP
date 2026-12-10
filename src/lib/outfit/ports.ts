import type { CatalogItem, Slot } from "./types";

export type CatalogQuery = { slots: Slot[]; now: string };

export type CatalogPort = {
  listCandidates(query: CatalogQuery): Promise<CatalogItem[]>;
};

export type InventoryPort = {
  available(skus: string[]): Promise<Map<string, number>>;
};

export type RulesPort = {
  activeRules(): Promise<import("./rules").OutfitRule[]>;
};
