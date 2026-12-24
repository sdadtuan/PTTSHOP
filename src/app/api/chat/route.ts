import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { answerChat, maskChatText, widgetVisible, type ChatProduct } from "@/lib/chat/answer";
import { extractOrderNumber } from "@/lib/chat/order-intent";
import { chatUsageDay } from "@/lib/chat/day";
import { composeChatReply, DAY_TOKEN_CAP_TEXT, SESSION_TOKEN_CAP_TEXT } from "@/lib/chat/compose";
import { providerReady } from "@/lib/chat/llm";
import { clientKey, rateLimit } from "@/lib/rate-limit";
import { prisma } from "@/lib/prisma";
import { publicCatalogWhere } from "@/lib/catalog-visibility";
import { phonesMatch } from "@/lib/phone";
import { getShopProfile } from "@/lib/shop/load";
import { advisoryForChat } from "@/lib/catalog/advisory";

const bodySchema = z.object({
  sessionId: z.string().min(8).max(80).nullish(),
  message: z.string().trim().min(1).max(500),
  contextProductSlug: z.string().trim().max(120).nullish(),
  stylist: z.boolean().optional(),
});

function chartOf(raw: string | null) {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { columns?: string[]; rows?: string[][] };
    if (!parsed.columns?.length || !parsed.rows?.length) return null;
    return { columns: parsed.columns, rows: parsed.rows };
  } catch {
    return null;
  }
}

export async function POST(req: Request) {
  try {
    const settings = await prisma.chatSettings.findUnique({ where: { id: "default" } });
    const provider = settings?.provider || "";
    const keyConfigured = providerReady(provider);
    if (!widgetVisible({ enabled: settings?.enabled === true, provider, keyConfigured })) {
      if (settings?.enabled === true && provider.trim() && provider !== "mock") {
        console.warn(`[chat] ẩn widget vì provider ${provider} chưa có key`);
      }
      return jsonOk({ hidden: true });
    }
    const limit = rateLimit(clientKey(req, "chat"), 12, 60_000);
    if (!limit.ok) return jsonError("Bạn gửi hơi nhanh. Thử lại sau một lát.", 429);

    const body = bodySchema.parse(await req.json());
    const day = chatUsageDay();
    const usage = await prisma.chatUsageDay.findUnique({ where: { day } });

    const [products, profile] = await Promise.all([
      prisma.product.findMany({
        where: publicCatalogWhere,
        take: 40,
        select: {
          id: true,
          name: true,
          slug: true,
          isDemo: true,
          saleStatus: true,
          sizeChartJson: true,
          attributes: {
            select: {
              status: true,
              occasions: true,
              styles: true,
              fit: true,
              materials: true,
              gender: true,
              seasons: true,
            },
          },
          images: {
            where: { isHidden: false, type: "image" },
            orderBy: { sortOrder: "asc" },
            take: 1,
            select: { url: true },
          },
          variants: { select: { color: true, size: true, price: true, stock: true, isPurchasable: true } },
        },
      }),
      getShopProfile(),
    ]);
    const mapped: ChatProduct[] = products.map((product) => ({
      id: product.id,
      name: product.name,
      slug: product.slug,
      price: product.variants.length ? Math.min(...product.variants.map((item) => item.price)) : null,
      stock: product.variants.reduce((sum, item) => sum + item.stock, 0),
      isDemo: product.isDemo,
      forSale: product.saleStatus === "SELLING" && !product.isDemo,
      sizeChart: chartOf(product.sizeChartJson),
      advisory: advisoryForChat(product.attributes),
      imageUrl: product.images[0]?.url || null,
      variants: product.variants.map((item) => ({
        color: item.color,
        size: item.size,
        price: item.price,
        stock: item.stock,
        purchasable: item.isPurchasable,
      })),
      advisoryDetail: product.attributes?.status === "approved" ? {
        status: "approved",
        occasions: product.attributes.occasions,
        styles: product.attributes.styles,
        materials: product.attributes.materials,
        fit: product.attributes.fit,
        gender: product.attributes.gender,
        seasons: product.attributes.seasons,
      } : null,
    }));
    const orderNumber = extractOrderNumber(body.message);
    const phone = body.message.match(/(?:\+84|0)\d{8,10}/)?.[0];
    const found = orderNumber
      ? await prisma.order.findUnique({ where: { orderNumber: orderNumber.toUpperCase() }, select: { orderNumber: true, customerPhone: true, status: true } })
      : null;
    const orders = found && phone && phonesMatch(found.customerPhone, phone)
      ? [{ orderNumber: found.orderNumber, phone: found.customerPhone, status: found.status }]
      : [];
    const requestedSlug = body.contextProductSlug?.trim() || "";
    const contextProduct = mapped.find((item) => item.slug === requestedSlug && item.forSale && !item.isDemo);
    const ttlDays = settings?.ttlDays && settings.ttlDays > 0 ? settings.ttlDays : 30;
    const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000);
    const session = body.sessionId
      ? await prisma.chatSession.findFirst({ where: { id: body.sessionId, deletedAt: null, expiresAt: { gt: new Date() } } })
      : null;
    const answer = answerChat({
      message: body.message,
      contextProductSlug: contextProduct?.slug ?? null,
      stylist: body.stylist === true,
      catalog: { products: mapped, orders, profile },
      consultEnabled: settings?.consultEnabled === true,
      consultProfile: session?.profile,
      consultStage: session?.stage,
    });
    const composed = await composeChatReply({
      message: body.message,
      grounded: answer,
      catalog: { products: mapped, orders, profile },
      provider,
      zaloUrl: profile.zaloUrl,
      sessionExists: Boolean(session),
      sessionTokensUsed: session?.tokenCount ?? 0,
      dayTokensUsed: usage?.tokens ?? 0,
      dayCostNanoUsd: usage?.costNanoUsd ?? 0,
      sessionTokenBudget: settings?.sessionTokenBudget ?? null,
      dailyTokenBudget: settings?.dailyTokenBudget ?? null,
      dailyCostCapUsdCents: settings?.dailyCostCapUsdCents ?? null,
    });
    if (composed.source === "day_cap") return jsonError(DAY_TOKEN_CAP_TEXT, 429);
    if (composed.source === "session_cap") return jsonError(SESSION_TOKEN_CAP_TEXT, 429);
    if (composed.source === "busy") {
      return jsonOk({ text: composed.text, citations: composed.citations, intent: composed.intent, chips: [], cards: [], busy: true });
    }
    if (composed.source === "llm" || composed.reasoningTokens > 0 || composed.costNanoUsd > 0) {
      console.info(`[chat] source=${composed.source} tokens=${composed.tokens} reasoning_tokens=${composed.reasoningTokens} cost_nano_usd=${composed.costNanoUsd}`);
    }
    const tokens = composed.tokens;
    const profileUpdate = composed.profile ? { profile: composed.profile, stage: composed.stage || "explore" } : {};
    const saved = session
      ? await prisma.chatSession.update({ where: { id: session.id }, data: { tokenCount: { increment: tokens }, ...profileUpdate } })
      : await prisma.chatSession.create({ data: { tokenCount: tokens, expiresAt, ...profileUpdate } });
    await prisma.chatMessage.createMany({
      data: [
        { sessionId: saved.id, role: "user", content: maskChatText(body.message) },
        { sessionId: saved.id, role: "assistant", content: maskChatText(composed.text), citationsJson: JSON.stringify(composed.citations) },
      ],
    });
    await prisma.chatUsageDay.upsert({
      where: { day },
      create: { day, tokens, costNanoUsd: composed.costNanoUsd },
      update: { tokens: { increment: tokens }, costNanoUsd: { increment: composed.costNanoUsd } },
    });
    return jsonOk({
      sessionId: saved.id,
      text: composed.text,
      citations: composed.citations,
      intent: composed.intent,
      chips: composed.chips ?? [],
      cards: composed.cards ?? [],
    });
  } catch (err) {
    return handleApiError(err);
  }
}

const deleteSchema = z.object({ sessionId: z.string().min(8).max(80) });

export async function DELETE(req: Request) {
  try {
    const body = deleteSchema.parse(await req.json());
    await prisma.chatMessage.deleteMany({ where: { sessionId: body.sessionId } });
    await prisma.chatSession.updateMany({ where: { id: body.sessionId }, data: { deletedAt: new Date(), tokenCount: 0 } });
    return jsonOk({ deleted: true });
  } catch (err) {
    return handleApiError(err);
  }
}
