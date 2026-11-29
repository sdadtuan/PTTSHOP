import { z } from "zod";
import { handleApiError, jsonOk } from "@/lib/api";
import { recordAudit } from "@/lib/admin-audit";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";
import { mockChannelPull } from "@/lib/channel/sync";

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const [settings, unmapped] = await Promise.all([
      prisma.channelSyncSettings.findUnique({ where: { id: "default" } }),
      prisma.inventorySyncJob.findMany({ orderBy: { createdAt: "desc" }, take: 20 }),
    ]);
    return jsonOk({
      settings: settings || { enabled: false, stockSource: "ledger" },
      jobs: unmapped,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  stockSource: z.enum(["ledger", "buffer"]),
});

export async function PUT(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = settingsSchema.parse(await req.json());
    const settings = await prisma.channelSyncSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...body },
      update: body,
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "CHANNEL_SYNC_SETTINGS",
      entityType: "ChannelSyncSettings",
      entityId: "default",
      after: { enabled: settings.enabled, stockSource: settings.stockSource },
      req,
    });
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    await enforceAdmin(req);
    const body = z.object({ channel: z.enum(["shopee", "tiktok_shop"]) }).parse(await req.json());
    const pulled = await mockChannelPull(body.channel);
    return jsonOk(pulled);
  } catch (error) {
    return handleApiError(error);
  }
}
