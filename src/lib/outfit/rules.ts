import { OUTFIT_CONFIG_V0, type OutfitConfig } from "./config";
import type { CatalogItem } from "./types";

export type RuleConstraint = {
  type: string;
  severity: "hard" | "soft";
  effect: "deny" | "allow";
  color?: string;
  style?: string;
  occasion?: string;
  pattern?: "bold";
  max?: number;
};

export type OutfitRule = {
  id: string;
  priority: number;
  active: boolean;
  constraints: RuleConstraint[];
};

export function evaluateRules(items: CatalogItem[], rules: OutfitRule[], input: { colorAvoid: string[]; exclude: string[] }, config: OutfitConfig = OUTFIT_CONFIG_V0) {
  const slots = items.map((item) => item.slot);
  if (new Set(slots).size !== slots.length) return { hard: true, penalty: 0 };
  if (items.some((item) => input.exclude.includes(item.sku))) return { hard: true, penalty: 0 };
  if (items.some((item) => item.colorFamily && input.colorAvoid.includes(item.colorFamily))) return { hard: true, penalty: 0 };

  const grouped = new Map<string, { rule: OutfitRule; constraint: RuleConstraint }[]>();
  for (const rule of rules) {
    if (!rule.active) continue;
    for (const constraint of rule.constraints) {
      const list = grouped.get(constraint.type) ?? [];
      list.push({ rule, constraint });
      grouped.set(constraint.type, list);
    }
  }

  let hard = false;
  let penalty = 0;
  for (const entries of grouped.values()) {
    const hitting = entries.filter((entry) => constraintHits(entry.constraint, items));
    if (hitting.length === 0) continue;
    const denies = hitting.filter((entry) => entry.constraint.effect === "deny");
    const chosen = (denies.length ? denies : hitting).slice().sort((a, b) => b.rule.priority - a.rule.priority || compareId(a.rule.id, b.rule.id))[0];
    if (chosen.constraint.effect !== "deny") continue;
    if (chosen.constraint.severity === "hard") hard = true;
    else penalty += config.softPenalty;
  }
  return { hard, penalty };
}

function compareId(a: string, b: string) {
  if (a < b) return -1;
  if (a > b) return 1;
  return 0;
}

function constraintHits(constraint: RuleConstraint, items: CatalogItem[]) {
  if (constraint.color) return items.some((item) => item.colorFamily === constraint.color);
  if (constraint.style) return items.some((item) => item.styles.includes(constraint.style!));
  if (constraint.occasion) return items.some((item) => item.occasions.includes(constraint.occasion!));
  if (constraint.pattern === "bold") {
    const max = constraint.max ?? 1;
    return items.filter((item) => item.patternLevel === "bold").length > max;
  }
  return false;
}
