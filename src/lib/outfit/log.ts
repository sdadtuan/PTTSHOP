import { createHmac } from "node:crypto";
import type { OutfitResult } from "./types";

export function hashSessionRef(sessionId: string, key: string) {
  if (!key) throw new Error("OUTFIT_LOG_HMAC_KEY trống");
  return createHmac("sha256", key).update(sessionId).digest("hex");
}

export function buildOutfitLogRecord(result: OutfitResult, meta: {
  session_ref: string;
  occasion?: string;
  style_tags?: string[];
  color_prefs?: string[];
  color_avoid?: string[];
  candidate_count: number;
  latency_ms: number;
}) {
  return {
    request_id: result.request_id,
    session_ref: meta.session_ref,
    status: result.status,
    occasion: meta.occasion ?? null,
    style_tags: meta.style_tags ?? [],
    color_prefs: meta.color_prefs ?? [],
    color_avoid: meta.color_avoid ?? [],
    candidate_count: meta.candidate_count,
    skus: result.outfits.flatMap((outfit) => outfit.items.map((item) => item.sku)),
    scores: result.outfits.map((outfit) => outfit.score),
    relaxations: result.relaxations,
    latency_ms: meta.latency_ms,
    config_version: result.config_version,
    rules_version: result.rules_version,
    catalog_snapshot: result.catalog_snapshot,
  };
}
