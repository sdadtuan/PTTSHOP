import { z } from "zod";
import { handleApiError, jsonOk } from "@/lib/api";
import { recordAudit } from "@/lib/admin-audit";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";
import { isTryOnProvider } from "@/lib/try-on/policy";
import { purgeExpiredTryOns } from "@/lib/try-on/purge";
import { removeJobFiles } from "@/lib/try-on/files";

const settingsSchema = z.object({
  enabled: z.boolean(),
  provider: z.string().refine(isTryOnProvider),
  dailyLimit: z.number().int().min(0).max(100),
  ttlMinutes: z.number().int().min(1).max(10_080),
});

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const [settings, usage] = await Promise.all([
      prisma.tryOnSettings.findUnique({ where: { id: "default" } }),
      prisma.tryOnJob.count(),
    ]);
    return jsonOk({
      settings: settings || { enabled: false, provider: "mock", dailyLimit: 3, ttlMinutes: 15 },
      jobs: usage,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function PUT(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = settingsSchema.parse(await req.json());
    const settings = await prisma.tryOnSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...body },
      update: body,
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "TRY_ON_SETTINGS",
      entityType: "TryOnSettings",
      entityId: "default",
      after: { enabled: settings.enabled, provider: settings.provider, dailyLimit: settings.dailyLimit, ttlMinutes: settings.ttlMinutes },
      req,
    });
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

const cleanSchema = z.object({ productId: z.string().min(1), tryOnClean: z.boolean() });

export async function PATCH(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = cleanSchema.parse(await req.json());
    const product = await prisma.product.update({
      where: { id: body.productId },
      data: { tryOnClean: body.tryOnClean },
      select: { id: true, tryOnClean: true },
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "TRY_ON_CLEAN",
      entityType: "Product",
      entityId: product.id,
      after: { tryOnClean: product.tryOnClean },
      req,
    });
    return jsonOk({ product });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function DELETE(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const id = new URL(req.url).searchParams.get("id") || "";
    const job = await prisma.tryOnJob.findUnique({ where: { id }, select: { id: true } });
    if (!job) return jsonOk({ deleted: false });
    await removeJobFiles(job.id);
    await prisma.tryOnJob.delete({ where: { id: job.id } });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "TRY_ON_DELETE",
      entityType: "TryOnJob",
      entityId: job.id,
      req,
    });
    return jsonOk({ deleted: true });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: Request) {
  try {
    await enforceAdmin(req);
    const ids = await purgeExpiredTryOns();
    return jsonOk({ purged: ids });
  } catch (error) {
    return handleApiError(error);
  }
}
