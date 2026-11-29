import { prisma } from "@/lib/prisma";
import { draftCopy, type ProductFacts } from "@/lib/ai-content/facts";
import { imageLabel } from "@/lib/ai-content/public";

/**
 * Mock. Không gọi API trả phí. Không đăng mạng xã hội.
 * Không ghi đè Product.description.
 */

export async function createDrafts(productId: string, fetchImpl: typeof fetch = fetch) {
  void fetchImpl;
  const product = await prisma.product.findUnique({
    where: { id: productId },
    select: {
      id: true,
      name: true,
      description: true,
      material: true,
      fit: true,
      thickness: true,
      origin: true,
      stretch: true,
    },
  });
  if (!product) return { ok: false as const, error: "Không tìm thấy sản phẩm." };
  const before = product.description;
  const facts: ProductFacts = product;
  const copy = draftCopy(facts);
  if (!copy.ok) return copy;
  const settings = await prisma.aiContentSettings.findUnique({ where: { id: "default" } });
  const label = imageLabel(settings);
  const created = await prisma.aiArtifact.createMany({
    data: [
      { productId, kind: "copy", status: "draft", title: copy.title, body: copy.body },
      { productId, kind: "image", status: "draft", title: label, body: label },
      { productId, kind: "post", status: "draft", title: copy.title, body: copy.body },
    ],
  });
  const after = await prisma.product.findUnique({ where: { id: productId }, select: { description: true } });
  if (after?.description !== before) {
    await prisma.product.update({ where: { id: productId }, data: { description: before } });
    return { ok: false as const, error: "Nháp không được đổi mô tả đang có." };
  }
  return { ok: true as const, count: created.count, label };
}

export async function reviewArtifact(id: string, decision: "rejected" | "published", reviewerId: string) {
  if (!reviewerId.trim()) return { ok: false as const, error: "Cần người duyệt trước khi xuất bản." };
  if (decision === "published") {
    const row = await prisma.aiArtifact.update({
      where: { id },
      data: { status: "published", reviewedBy: reviewerId, reviewedAt: new Date() },
    });
    if (!row.reviewedBy) return { ok: false as const, error: "Cần người duyệt trước khi xuất bản." };
    return { ok: true as const, artifact: row };
  }
  const row = await prisma.aiArtifact.update({
    where: { id },
    data: { status: "rejected", reviewedBy: reviewerId, reviewedAt: new Date() },
  });
  return { ok: true as const, artifact: row };
}
