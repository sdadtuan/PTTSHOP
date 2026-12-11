import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { recordAudit } from "@/lib/admin-audit";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";
import { parseEmbedUrl, parseShopUrl } from "@/lib/ugc/policy";

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const [live, embeds] = await Promise.all([
      prisma.liveLinkSettings.findUnique({ where: { id: "default" } }),
      prisma.ugcEmbed.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    return jsonOk({
      live: live || { enabled: false, url: "", label: "", manualLive: false, liveUntil: null },
      embeds,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const liveSchema = z.object({
  enabled: z.boolean(),
  url: z.string().max(500),
  label: z.string().max(80),
  manualLive: z.boolean(),
  liveUntil: z.string().datetime().nullable(),
});

export async function PUT(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = liveSchema.parse(await req.json());
    if (body.url.trim() && !parseShopUrl(body.url)) return jsonError("URL gian hàng không hợp lệ.", 400);
    const live = await prisma.liveLinkSettings.upsert({
      where: { id: "default" },
      create: {
        id: "default",
        enabled: body.enabled,
        url: body.url.trim(),
        label: body.label.trim(),
        manualLive: body.manualLive,
        liveUntil: body.liveUntil ? new Date(body.liveUntil) : null,
      },
      update: {
        enabled: body.enabled,
        url: body.url.trim(),
        label: body.label.trim(),
        manualLive: body.manualLive,
        liveUntil: body.liveUntil ? new Date(body.liveUntil) : null,
      },
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "UGC_LIVE",
      entityType: "LiveLinkSettings",
      entityId: "default",
      after: { enabled: live.enabled, manualLive: live.manualLive, hasUrl: Boolean(live.url) },
      req,
    });
    return jsonOk({ live });
  } catch (error) {
    return handleApiError(error);
  }
}

const embedSchema = z.object({
  url: z.string().min(1),
  productId: z.string().min(1),
  rightsNote: z.string().max(500),
  posterUrl: z.string().max(500),
  status: z.enum(["draft", "published"]),
});

export async function POST(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = embedSchema.parse(await req.json());
    const parsed = parseEmbedUrl(body.url);
    if (!parsed) return jsonError("Chỉ nhận URL TikTok hoặc Instagram.", 400);
    const embed = await prisma.ugcEmbed.create({
      data: {
        platform: parsed.platform,
        url: parsed.url,
        productId: body.productId,
        status: body.status,
        rightsNote: body.rightsNote.trim(),
        posterUrl: body.posterUrl.trim(),
      },
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "UGC_EMBED",
      entityType: "UgcEmbed",
      entityId: embed.id,
      after: { status: embed.status, platform: embed.platform, hasRights: Boolean(embed.rightsNote) },
      req,
    });
    return jsonOk({ embed });
  } catch (error) {
    return handleApiError(error);
  }
}
