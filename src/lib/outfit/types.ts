export const OCCASIONS = ["work", "play", "party", "sport", "home"] as const;
export const STYLE_TAGS = ["basic", "relaxed", "active", "formal", "street"] as const;
export const SLOTS = ["top", "bottom", "dress", "outer", "accessory", "set"] as const;
export const FITS = ["slim", "regular", "loose"] as const;
export const CONFIDENCE = ["high", "medium", "low", "unknown"] as const;
export const MAIN_SLOTS = ["top", "bottom", "dress"] as const;

export type Occasion = (typeof OCCASIONS)[number];
export type StyleTag = (typeof STYLE_TAGS)[number];
export type Slot = (typeof SLOTS)[number];
export type Fit = (typeof FITS)[number];
export type Confidence = (typeof CONFIDENCE)[number];
export type SizeRun = "freesize" | "sized";
export type PatternLevel = "plain" | "bold";

export type CatalogItem = {
  sku: string;
  productKey: string;
  slot: Slot;
  price: number;
  colorFamily: string | null;
  patternLevel: PatternLevel | null;
  fit: Fit | null;
  occasions: string[];
  styles: string[];
  sizeRun: SizeRun | null;
  size: string | null;
  approved: boolean;
  isDemo: boolean;
  saleStatus: string;
  campaign: boolean;
  imageUrl: string | null;
  url: string;
};

export type OutfitInput = {
  request_id: string;
  session_ref: string;
  occasion?: Occasion;
  budget_min?: number;
  budget_max?: number;
  size_profile?: { top?: string; bottom?: string; confidence?: Confidence };
  style_tags: string[];
  color_prefs: string[];
  color_avoid: string[];
  anchor_sku?: string;
  exclude_skus: string[];
  gift: boolean;
  n_outfits: number;
  now?: string;
};

export type Reason = { code: string; params?: Record<string, string | number> };

export type OutfitAlt = {
  sku: string | null;
  product_key?: string;
  color_family?: string | null;
  price_delta: number;
};

export type OutfitItem = {
  sku: string | null;
  product_key: string;
  color_family: string | null;
  slot: Slot;
  size: string | null;
  size_status: "exact" | "near" | "unknown";
  size_requested?: string;
  size_offered?: string;
  available_sizes: string[];
  price: number;
  price_max?: number;
  image_url: string | null;
  url: string;
  alternatives: { slot: Slot; items: OutfitAlt[] }[];
};

export type Outfit = {
  id: string;
  label: "AN_TOAN" | "NOI_BAT" | "TIET_KIEM" | "NANG_CAP" | null;
  items: OutfitItem[];
  total_price: number;
  over_budget: boolean;
  over_budget_vnd: number;
  score: number;
  score_breakdown: Record<string, number>;
  reasons: Reason[];
  confidence_size: Confidence;
  alternatives: OutfitItem["alternatives"];
};

export type OutfitIssue = { path: string; code: string };

export type OutfitStatus = "OK" | "NEED_INFO" | "NO_MATCH" | "FALLBACK" | "ANCHOR_UNAVAILABLE" | "INVALID_INPUT" | "DISABLED";

export type OutfitResult = {
  status: OutfitStatus;
  request_id: string;
  outfits: Outfit[];
  flags: string[];
  relaxations: string[];
  follow_up: string[];
  questions: ("ASK_BUDGET" | "ASK_OCCASION")[];
  hints: { min_budget_needed: number | null; relax_options: string[] } | null;
  fallback: { reason: "CATALOG_ERROR" | "INVENTORY_ERROR" | "TIMEOUT" | "INTERNAL" } | null;
  issues?: OutfitIssue[];
  checked_at: string | null;
  config_version: string;
  rules_version: string;
  catalog_snapshot: string;
  stats: { evaluations: number; truncated: boolean };
};
