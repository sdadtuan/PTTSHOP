import { prisma } from "@/lib/prisma";
import { saigonDay } from "@/lib/revenue";
import { prepareCustomerImage } from "@/lib/try-on/image";
import { writeJobFiles } from "@/lib/try-on/files";
import { consentCopy, providerCanRender, providerPlan, quotaDecision } from "@/lib/try-on/policy";
import { renderTryOn } from "@/lib/try-on/render";
import { signTryOn, tryOnSecret } from "@/lib/try-on/sign";

function dayStart(now: Date) {
  return new Date(`${saigonDay(now)}T00:00:00+07:00`);
}

export async function createTryOn(input: {
  userId: string;
  productId: string;
  variantId: string;
  consent: boolean;
  bytes: Uint8Array;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const settings = await prisma.tryOnSettings.findUnique({ where: { id: "default" } });
  if (!settings?.enabled) return { ok: false as const, hidden: true, status: 200 };
  if (!input.consent) return { ok: false as const, error: "Cần đồng ý trước khi tải ảnh.", status: 400 };
  const product = await prisma.product.findFirst({
    where: { id: input.productId, tryOnClean: true, isDemo: false },
    select: { id: true, slug: true, name: true },
  });
  if (!product) return { ok: false as const, error: "Sản phẩm này chưa bật thử đồ.", status: 404 };
  const variant = await prisma.productVariant.findFirst({
    where: { id: input.variantId, productId: product.id },
    select: { id: true, color: true, size: true, price: true, productId: true },
  });
  if (!variant) return { ok: false as const, error: "Không tìm thấy mẫu cần thử.", status: 404 };
  const used = await prisma.tryOnJob.count({
    where: { userId: input.userId, createdAt: { gte: dayStart(now) } },
  });
  const quota = quotaDecision(used, settings.dailyLimit);
  if (!quota.ok) return { ok: false as const, error: quota.message, status: 429 };
  const image = prepareCustomerImage(input.bytes, settings.maxBytes);
  if (!image.ok) return { ok: false as const, error: image.error, status: 400 };
  const plan = providerPlan(settings.provider);
  if (!providerCanRender(plan)) {
    return { ok: false as const, error: "Nhà cung cấp thử đồ chưa được bật trên môi trường này.", status: 503 };
  }
  const rendered = await renderTryOn(plan);
  if (!rendered.ok) return { ok: false as const, error: rendered.error, status: 503 };
  const purgeAt = new Date(now.getTime() + settings.ttlMinutes * 60_000);
  const job = await prisma.tryOnJob.create({
    data: {
      userId: input.userId,
      productId: product.id,
      variantId: variant.id,
      provider: plan.kind,
      status: "done",
      consentVersion: settings.consentVersion,
      purgeAt,
    },
  });
  const names = await writeJobFiles(job.id, image.bytes, rendered.bytes);
  await prisma.tryOnJob.update({ where: { id: job.id }, data: names });
  const secret = tryOnSecret();
  const exp = Math.floor(purgeAt.getTime() / 1000);
  const token = secret ? signTryOn(job.id, exp, secret) : "";
  return {
    ok: true as const,
    jobId: job.id,
    disclaimer: "Ảnh minh họa. Màu và chất liệu thực tế có thể khác.",
    resultUrl: token ? `/api/try-on/file?token=${token}` : "",
    variant,
    slug: product.slug,
    name: product.name,
    consent: consentCopy(settings.provider, settings.ttlMinutes),
  };
}
