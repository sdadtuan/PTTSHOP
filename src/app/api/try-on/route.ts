import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { getOptionalSession } from "@/lib/auth-guards";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { consentCopy } from "@/lib/try-on/policy";
import { createTryOn } from "@/lib/try-on/create";
import { prisma } from "@/lib/prisma";

export async function GET() {
  const settings = await prisma.tryOnSettings.findUnique({ where: { id: "default" } });
  if (!settings?.enabled) return jsonOk({ hidden: true });
  return jsonOk({
    hidden: false,
    provider: settings.provider,
    consent: consentCopy(settings.provider, settings.ttlMinutes),
    dailyLimit: settings.dailyLimit,
  });
}

export async function POST(req: Request) {
  try {
    const session = await getOptionalSession();
    if (!session?.user?.id) return jsonError("Đăng nhập để thử đồ.", 401);
    const limit = rateLimit(clientKey(req, `try-on:${session.user.id}`), 8, 10 * 60_000);
    if (!limit.ok) return jsonError("Bạn gửi hơi nhanh. Thử lại sau một lát.", 429);
    const form = await req.formData();
    const consent = form.get("consent") === "true";
    const productId = String(form.get("productId") || "");
    const variantId = String(form.get("variantId") || "");
    const file = form.get("file");
    if (!(file instanceof File)) return jsonError("Thiếu ảnh.", 400);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const result = await createTryOn({
      userId: session.user.id,
      productId,
      variantId,
      consent,
      bytes,
    });
    if (!result.ok) {
      if ("hidden" in result) return jsonOk({ hidden: true });
      return jsonError(result.error, result.status);
    }
    return jsonOk(result);
  } catch (error) {
    return handleApiError(error);
  }
}
