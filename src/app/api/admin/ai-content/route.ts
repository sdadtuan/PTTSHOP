import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { recordAudit } from "@/lib/admin-audit";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";
import { createDrafts, reviewArtifact } from "@/lib/ai-content/service";

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const [settings, artifacts] = await Promise.all([
      prisma.aiContentSettings.findUnique({ where: { id: "default" } }),
      prisma.aiArtifact.findMany({ orderBy: { createdAt: "desc" }, take: 50 }),
    ]);
    return jsonOk({
      settings: settings || { enabled: false, imageLabel: "ảnh dựng AI" },
      artifacts,
    });
  } catch (error) {
    return handleApiError(error);
  }
}

const settingsSchema = z.object({
  enabled: z.boolean(),
  imageLabel: z.string().trim().min(1).max(80),
});

export async function PUT(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = settingsSchema.parse(await req.json());
    const settings = await prisma.aiContentSettings.upsert({
      where: { id: "default" },
      create: { id: "default", ...body },
      update: body,
    });
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "AI_CONTENT_SETTINGS",
      entityType: "AiContentSettings",
      entityId: "default",
      after: { enabled: settings.enabled, imageLabel: settings.imageLabel },
      req,
    });
    return jsonOk({ settings });
  } catch (error) {
    return handleApiError(error);
  }
}

const draftSchema = z.object({ productId: z.string().min(1) });

export async function POST(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = draftSchema.parse(await req.json());
    const created = await createDrafts(body.productId);
    if (!created.ok) return jsonError(created.error, 400);
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "AI_CONTENT_DRAFT",
      entityType: "AiArtifact",
      entityId: body.productId,
      after: { count: created.count },
      req,
    });
    return jsonOk(created);
  } catch (error) {
    return handleApiError(error);
  }
}

const reviewSchema = z.object({
  id: z.string().min(1),
  decision: z.enum(["rejected", "published"]),
});

export async function PATCH(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = reviewSchema.parse(await req.json());
    const reviewed = await reviewArtifact(body.id, body.decision, session.user.id);
    if (!reviewed.ok) return jsonError(reviewed.error, 400);
    await recordAudit({
      access: session.access,
      actorId: session.user.id,
      actorEmail: session.user.email,
      action: "AI_CONTENT_REVIEW",
      entityType: "AiArtifact",
      entityId: body.id,
      after: { status: reviewed.artifact.status, reviewedBy: reviewed.artifact.reviewedBy },
      req,
    });
    return jsonOk(reviewed);
  } catch (error) {
    return handleApiError(error);
  }
}
