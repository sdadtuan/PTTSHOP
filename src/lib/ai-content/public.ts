import { prisma } from "@/lib/prisma";

/** Nháp và bản từ chối không bao giờ ra storefront. */
export async function listPublicArtifacts(kind?: string) {
  const settings = await prisma.aiContentSettings.findUnique({ where: { id: "default" } });
  if (!settings?.enabled) return [];
  return prisma.aiArtifact.findMany({
    where: { status: "published", ...(kind ? { kind } : {}) },
    select: { id: true, productId: true, kind: true, title: true, body: true },
    orderBy: { createdAt: "desc" },
  });
}

export function storefrontDescription(description: string | null | undefined) {
  return description ?? null;
}

export async function sitemapArtifactUrls(base: string) {
  const posts = await listPublicArtifacts("post");
  return posts.map((post) => ({ url: `${base}/tin-tuc#${post.id}` }));
}

export function imageLabel(settings: { imageLabel?: string | null } | null) {
  const label = settings?.imageLabel?.trim();
  return label || "ảnh dựng AI";
}
