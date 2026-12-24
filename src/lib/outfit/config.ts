import type { Occasion, Slot } from "./types";

/** ĐỀ XUẤT, chưa hiệu chỉnh. Số nào chưa chốt để null và hành vi tương ứng tắt. */
export const OUTFIT_CONFIG_V0 = {
  config_version: "v0",
  weights: { color: 0.3, form: 0.25, occasion: 0.2, budget: 0.1, size: 0.1, business: 0.05 },
  topK: 30,
  beamWidth: 200,
  /** Áo/quần/khoác/phụ kiện là ví dụ ĐỀ XUẤT. Đầm và set đã chốt null = tắt, không bịa trần. */
  budgetSplit: { top: 35, bottom: 35, outer: 20, accessory: 10, dress: null, set: null } as Record<Slot, number | null>,
  upgradeMaxOverPct: 10,
  upgradeEnabled: false,
  maxSharedMain: 1,
  confidenceScore: { high: 1, medium: 0.7, low: 0.4, unknown: 0.5 },
  /** Họ màu trung tính. ĐỀ XUẤT, merchandiser duyệt sau. */
  neutralFamilies: ["black", "white", "gray", "beige", "navy"],
  colorHarmony: { neutral: 0.8, oneAccent: 1, twoAccents: 0.5, manyAccents: 0.2 },
  /** Ô vừa+ôm là ĐỀ XUẤT vì SRS không ghi ô này. */
  fitMatrix: {
    "loose|regular": 1,
    "loose|slim": 1,
    "regular|loose": 1,
    "slim|loose": 1,
    "regular|regular": 0.8,
    "slim|slim": 0.7,
    "loose|loose": 0.3,
    "regular|slim": 0.8,
    "slim|regular": 0.8,
  } as Record<string, number>,
  occasionWeight: 0.6,
  styleWeight: 0.4,
  /** null = chưa chốt. size_unknown khi đó yêu cầu ít nhất 1 size còn bán. */
  minSizesWhenUnknown: null as number | null,
  overstockThreshold: null as number | null,
  /** null = không gán nhãn NOI_BAT. */
  notableOccasionMin: null as number | null,
  sizeOrder: ["XS", "S", "M", "L", "XL", "XXL"],
  /** null trong lõi. Lúc chạy, run.ts dùng 500 ms và 1500 ms. ĐỀ XUẤT từ SRS 12.12. */
  externalCallTimeoutMs: null as number | null,
  totalDeadlineMs: null as number | null,
  /** Đã chốt null. Không bịa khung theo dịp. Test được tiêm khung. */
  frames: null as Partial<Record<Occasion, Slot[][] | null>> | null,
  /** ĐỀ XUẤT. Trừ điểm khi luật mềm deny. */
  softPenalty: 0.1,
};

export function evaluationCap(config: { topK: number; beamWidth: number }, slotCount: number) {
  if (slotCount <= 0) return 0;
  const layers = Math.max(0, slotCount - 1);
  return config.topK + config.beamWidth * config.topK * layers;
}

export type OutfitConfig = typeof OUTFIT_CONFIG_V0;

export function weightSum(config: OutfitConfig = OUTFIT_CONFIG_V0) {
  return Object.values(config.weights).reduce((sum, value) => sum + value, 0);
}
