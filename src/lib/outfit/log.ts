import { createHmac } from "node:crypto";
import type { OutfitResult } from "./types";

export function hashSessionRef(sessionId: string, key: string) {
  if (!key) throw new Error("OUTFIT_LOG_HMAC_KEY trống");
  return createHmac("sha256", key).update(sessionId).digest("hex");
}

const SESSION_REF = /^[a-f0-9]{64}$/;
const COLOR_CODE = /^[a-z][a-z_]{0,31}$/;

export function buildOutfitLogRecord(result: OutfitResult, meta: {
  session_ref: string;
  occasion?: string;
  style_tags?: string[];
  color_prefs?: string[];
  color_avoid?: string[];
  candidate_count: number;
  latency_ms: number;
}) {
  if (!SESSION_REF.test(meta.session_ref)) throw new Error("session_ref không phải mã hex 64");
  const colors = [...(meta.color_prefs ?? []), ...(meta.color_avoid ?? [])];
  if (colors.some((color) => !COLOR_CODE.test(color))) throw new Error("mã màu không hợp lệ");
  return {
    request_id: result.request_id,
    session_ref: meta.session_ref,
    status: result.status,
    occasion: meta.occasion ?? null,
    style_tags: meta.style_tags ?? [],
    color_prefs: meta.color_prefs ?? [],
    color_avoid: meta.color_avoid ?? [],
    candidate_count: meta.candidate_count,
    skus: result.outfits.flatMap((outfit) => outfit.items.map((item) => item.sku).filter((sku): sku is string => !!sku)),
    scores: result.outfits.map((outfit) => outfit.score),
    relaxations: result.relaxations,
    latency_ms: meta.latency_ms,
    config_version: result.config_version,
    rules_version: result.rules_version,
    catalog_snapshot: result.catalog_snapshot,
  };
}
