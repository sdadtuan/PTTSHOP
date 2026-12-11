import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { advisoryForChat, mockAdvisoryDraft, sanitizeAdvisory } from "@/lib/catalog/advisory";
import { chatUsageDay } from "@/lib/chat/day";
import { usdCentsToNano } from "@/lib/chat/llm";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";

const draftSchema = z.object({
  productId: z.string().min(1),
  occasions: z.array(z.string()).optional(),
  styles: z.array(z.string()).optional(),
  fit: z.string().nullable().optional(),
  materials: z.array(z.string()).optional(),
  gender: z.string().nullable().optional(),
  seasons: z.array(z.string()).optional(),
});

async function settingsAndSpend() {
  const [settings, usage] = await Promise.all([
    prisma.chatSettings.findUnique({ where: { id: "default" } }),
    prisma.chatUsageDay.findUnique({ where: { day: chatUsageDay() } }),
  ]);
  const cap = settings?.dailyCostCapUsdCents && settings.dailyCostCapUsdCents > 0
    ? usdCentsToNano(settings.dailyCostCapUsdCents)
    : null;
  const spent = usage?.costNanoUsd ?? 0;
  return {
    provider: settings?.provider?.trim().toLowerCase() || "mock",
    capCents: settings?.dailyCostCapUsdCents ?? null,
    overCap: cap != null && spent >= cap,
  };
}

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const productId = new URL(req.url).searchParams.get("productId") || "";
    if (!productId) return jsonError("Thiếu sản phẩm", 400);
    const [row, gate] = await Promise.all([
      prisma.productAttributes.findUnique({ where: { productId } }),
      settingsAndSpend(),
    ]);
    return jsonOk({
      attributes: row,
      chatLabels: advisoryForChat(row),
      provider: gate.provider,
      dailyCostCapUsdCents: gate.capCents,
      overCap: gate.overCap,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request) {
  try {
    await enforceAdmin(req);
    const body = draftSchema.parse(await req.json());
    const product = await prisma.product.findUnique({ where: { id: body.productId }, select: { id: true } });
    if (!product) return jsonError("Không tìm thấy sản phẩm", 404);
    const clean = sanitizeAdvisory(body);
    const row = await prisma.productAttributes.upsert({
      where: { productId: body.productId },
      create: { productId: body.productId, ...clean, status: "draft", reviewedBy: null, reviewedAt: null },
      update: { ...clean, status: "draft", reviewedBy: null, reviewedAt: null },
    });
    return jsonOk({ attributes: row });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request) {
  try {
    const session = await enforceAdmin(req);
    const body = z.object({
      productId: z.string().min(1),
      action: z.enum(["suggest", "approve"]),
    }).parse(await req.json());
    const product = await prisma.product.findUnique({
      where: { id: body.productId },
      select: { id: true, name: true, description: true, material: true, gender: true, category: { select: { name: true } } },
    });
    if (!product) return jsonError("Không tìm thấy sản phẩm", 404);

    if (body.action === "approve") {
      const current = await prisma.productAttributes.findUnique({ where: { productId: product.id } });
      if (!current) return jsonError("Hãy nhập thuộc tính trước khi duyệt.", 400);
      const row = await prisma.productAttributes.update({
        where: { productId: product.id },
        data: { status: "approved", reviewedBy: session.user.id, reviewedAt: new Date() },
      });
      return jsonOk({ attributes: row });
    }

    const gate = await settingsAndSpend();
    if (gate.overCap) return jsonError("Hôm nay đã hết trần chi phí của trợ lý.", 429);
    if (gate.provider !== "mock") {
      return jsonError("Đề xuất thuộc tính chỉ chạy với nhà cung cấp mock. Chọn mock trong Trợ lý.", 400);
    }
    const draft = mockAdvisoryDraft({
      name: product.name,
      description: product.description,
      category: product.category?.name,
      material: product.material,
      gender: product.gender,
    });
    const row = await prisma.productAttributes.upsert({
      where: { productId: product.id },
      create: { productId: product.id, ...draft, reviewedBy: null, reviewedAt: null },
      update: { ...draft, reviewedBy: null, reviewedAt: null },
    });
    return jsonOk({ attributes: row, provider: gate.provider });
  } catch (err) {
    return handleApiError(err);
  }
}
