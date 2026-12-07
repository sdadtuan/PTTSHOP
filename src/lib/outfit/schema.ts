import { z } from "zod";
import { CONFIDENCE, OCCASIONS, STYLE_TAGS, type OutfitInput, type OutfitIssue } from "./types";

const sizeCode = z.string().max(8);

export const outfitInputSchema = z.strictObject({
  request_id: z.string().min(1).max(64),
  session_ref: z.string().regex(/^[a-f0-9]{64}$/),
  occasion: z.enum(OCCASIONS).optional(),
  budget_min: z.number().int().min(0).optional(),
  budget_max: z.number().int().min(1).optional(),
  size_profile: z.strictObject({
    top: sizeCode.optional(),
    bottom: sizeCode.optional(),
    confidence: z.enum(CONFIDENCE).optional(),
  }).optional(),
  style_tags: z.array(z.enum(STYLE_TAGS)).max(5).optional(),
  color_prefs: z.array(z.string().regex(/^[a-z][a-z_]{0,31}$/)).max(5).optional(),
  color_avoid: z.array(z.string().regex(/^[a-z][a-z_]{0,31}$/)).max(5).optional(),
  anchor_sku: z.string().min(1).max(64).optional(),
  exclude_skus: z.array(z.string().min(1).max(64)).max(50).optional(),
  gift: z.boolean().optional(),
  n_outfits: z.number().int().min(1).max(5).optional(),
  now: z.string().max(40).optional(),
});

export function parseOutfitInput(raw: unknown): { ok: true; value: OutfitInput } | { ok: false; issues: OutfitIssue[]; request_id: string } {
  const request_id = requestIdOrBlank(raw);
  const parsed = outfitInputSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      ok: false,
      request_id,
      issues: parsed.error.issues.map((issue) => ({
        path: issue.path.join("."),
        code: issue.code,
      })),
    };
  }
  const value = parsed.data;
  if (value.budget_min != null && value.budget_max != null && value.budget_min > value.budget_max) {
    return { ok: false, request_id, issues: [{ path: "budget_min", code: "too_big" }] };
  }
  return {
    ok: true,
    value: {
      request_id: value.request_id,
      session_ref: value.session_ref,
      occasion: value.occasion,
      budget_min: value.budget_min,
      budget_max: value.budget_max,
      size_profile: value.size_profile,
      style_tags: value.style_tags ?? [],
      color_prefs: value.color_prefs ?? [],
      color_avoid: value.color_avoid ?? [],
      anchor_sku: value.anchor_sku,
      exclude_skus: value.exclude_skus ?? [],
      gift: value.gift === true,
      n_outfits: value.n_outfits ?? 3,
      now: value.now,
    },
  };
}

function requestIdOrBlank(raw: unknown) {
  if (!raw || typeof raw !== "object") return "";
  const value = (raw as { request_id?: unknown }).request_id;
  return typeof value === "string" && value.length > 0 && value.length <= 64 ? value : "";
}

export function needInfoQuestions(input: Pick<OutfitInput, "occasion" | "anchor_sku" | "budget_max">) {
  const questions: ("ASK_BUDGET" | "ASK_OCCASION")[] = [];
  if (input.budget_max == null) questions.push("ASK_BUDGET");
  if (!input.occasion && !input.anchor_sku) questions.push("ASK_OCCASION");
  return questions.slice(0, 2);
}
