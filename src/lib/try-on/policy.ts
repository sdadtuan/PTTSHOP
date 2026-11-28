/**
 * Ảnh khách chỉ dùng để render thử đồ trong TTL đã cấu hình.
 * Cấm dùng ảnh khách để train model. Không có nhánh đồng ý train.
 */

export const TRY_ON_PROVIDERS = ["mock", "comfyui", "third_party"] as const;
export type TryOnProviderName = (typeof TRY_ON_PROVIDERS)[number];

export function isTryOnProvider(value: string): value is TryOnProviderName {
  return (TRY_ON_PROVIDERS as readonly string[]).includes(value);
}

export function imageLeavesServer(provider: string) {
  return provider === "third_party";
}

export function consentCopy(provider: string, ttlMinutes: number) {
  const minutes = Number.isFinite(ttlMinutes) && ttlMinutes > 0 ? ttlMinutes : 15;
  const leaves = imageLeavesServer(provider);
  const place = leaves
    ? "Ảnh được gửi ra máy chủ bên ngoài để dựng thử đồ."
    : "Ảnh chỉ xử lý trên máy chủ của shop, không gửi ra nhà cung cấp bên ngoài.";
  return {
    leavesServer: leaves,
    trainForbidden: true,
    version: "try-on-1",
    text: `${place} Shop lưu ảnh tối đa ${minutes} phút rồi xóa. Ảnh không được dùng để train model. Không đồng ý thì shop không lưu file.`,
  };
}

export function quotaDecision(usedToday: number, dailyLimit: number) {
  const limit = Number.isFinite(dailyLimit) && dailyLimit > 0 ? dailyLimit : 0;
  if (limit <= 0 || usedToday >= limit) {
    return { ok: false as const, message: "Bạn đã hết lượt thử đồ hôm nay." };
  }
  return { ok: true as const, remaining: limit - usedToday };
}

export type ProviderPlan =
  | { kind: "mock" }
  | { kind: "comfyui"; url: string; workflow: string }
  | { kind: "third_party"; url: string }
  | { kind: "invalid" };

export function providerPlan(provider: string, env: Record<string, string | undefined> = process.env): ProviderPlan {
  if (provider === "mock") return { kind: "mock" };
  if (provider === "comfyui") {
    return { kind: "comfyui", url: (env.COMFYUI_URL || "").trim(), workflow: (env.COMFYUI_WORKFLOW || "").trim() };
  }
  if (provider === "third_party") return { kind: "third_party", url: (env.TRY_ON_PROVIDER_URL || "").trim() };
  return { kind: "invalid" };
}

/** Mock đọc ảnh mẫu trong repo. Provider kia không được gọi mạng ở batch này. */
export function providerCanRender(plan: ProviderPlan) {
  return plan.kind === "mock";
}
