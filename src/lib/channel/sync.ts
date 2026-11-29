import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

export const CHANNELS = ["shopee", "tiktok_shop"] as const;

export function outboundQty(realSellable: number, source: string, buffer: number | null) {
  const real = Number.isFinite(realSellable) ? Math.max(0, Math.floor(realSellable)) : 0;
  if (source === "buffer") {
    const cap = Number.isFinite(buffer) ? Math.max(0, Math.floor(buffer || 0)) : 0;
    return Math.min(real, cap);
  }
  return real;
}

export function redactSecrets(text: string) {
  return text.replace(/(token|access_token|secret)([=:]\s*)\S+/gi, "$1$2[redacted]");
}

export function retryDelayMs(attempt: number) {
  const step = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  return Math.min(60_000, 1000 * 2 ** step);
}

/** Adapter mock. Không gọi API sàn, kể cả khi có token trong env. */
export async function mockChannelPull(channel: string, fetchImpl: typeof fetch = fetch) {
  void fetchImpl;
  if (!CHANNELS.includes(channel as (typeof CHANNELS)[number])) {
    return { ok: false as const, warning: "Kênh không hỗ trợ.", checkoutOpen: true };
  }
  return { ok: true as const, orders: [] as { sku: string; externalOrderId: string; quantity: number }[], checkoutOpen: true };
}

export async function findMappedVariant(channel: string, channelSku: string) {
  const listing = await prisma.channelListing.findUnique({
    where: { channel_channelSku: { channel, channelSku } },
    select: { variantId: true },
  });
  if (!listing) return { variantId: null, warning: `SKU chưa map: ${channelSku}` };
  return { variantId: listing.variantId, warning: null };
}

export async function receiveChannelOrder(input: {
  channel: string;
  externalOrderId: string;
  variantId: string;
  quantity: number;
}) {
  const quantity = Math.floor(input.quantity);
  if (quantity <= 0) return { applied: false as const, reason: "Số lượng không hợp lệ." };
  try {
    return await prisma.$transaction(async (tx) => {
      const existing = await tx.channelOrder.findUnique({
        where: { channel_externalOrderId: { channel: input.channel, externalOrderId: input.externalOrderId } },
        select: { id: true },
      });
      if (existing) return { applied: false as const, reason: "Đơn sàn đã nhận." };
      await tx.channelOrder.create({
        data: {
          channel: input.channel,
          externalOrderId: input.externalOrderId,
          variantId: input.variantId,
          quantity,
        },
      });
      const updated = await tx.productVariant.updateMany({
        where: { id: input.variantId, stock: { gte: quantity } },
        data: { stock: { decrement: quantity } },
      });
      if (updated.count !== 1) throw new Error("Không đủ tồn");
      return { applied: true as const };
    });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { applied: false as const, reason: "Đơn sàn đã nhận." };
    }
    if (error instanceof Error && error.message === "Không đủ tồn") {
      return { applied: false as const, reason: error.message };
    }
    throw error;
  }
}

export async function recordChannelFailure(channel: string, warning: string) {
  const safe = redactSecrets(warning).slice(0, 300);
  await prisma.inventorySyncJob.create({ data: { channel, status: "failed", warning: safe } });
  return { checkoutOpen: true, warning: safe };
}

export async function channelChoices() {
  const [listings, orders] = await Promise.all([
    prisma.channelListing.findMany({ distinct: ["channel"], select: { channel: true } }),
    prisma.channelOrder.findMany({ distinct: ["channel"], select: { channel: true } }),
  ]);
  const extra = new Set([...listings, ...orders].map((row) => row.channel));
  return ["web", ...CHANNELS.filter((channel) => extra.has(channel))];
}
