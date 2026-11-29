import { readFile } from "fs/promises";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { draftCopy, validateCopy, type ProductFacts } from "@/lib/ai-content/facts";
import { imageLabel, listPublicArtifacts, sitemapArtifactUrls, storefrontDescription } from "@/lib/ai-content/public";
import { createDrafts, reviewArtifact } from "@/lib/ai-content/service";
import { cleanDb, resetTestDb, seedMinimal } from "./helpers";

const empty: ProductFacts = {
  name: "Áo test",
  material: null,
  fit: null,
  thickness: null,
  origin: null,
  stretch: false,
  description: null,
};

describe("ai content rules", () => {
  it("không ghi chất liệu khi thuộc tính không có chất liệu", () => {
    const draft = draftCopy(empty);
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.body).not.toMatch(/nỉ|cotton|lụa|polyester|silk/i);
  });

  it("giữ chất liệu khi thuộc tính có thật", () => {
    const draft = draftCopy({ ...empty, material: "cotton" });
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.body).toContain("cotton");
  });

  it("chặn chất liệu lạ", () => {
    expect(validateCopy("Chất liệu: lụa.", empty).ok).toBe(false);
    expect(validateCopy("Chất liệu: nỉ.", empty).ok).toBe(false);
  });

  it("chặn từ lạ", () => {
    expect(validateCopy("Tên: Áo test qwertyui.", empty).ok).toBe(false);
  });

  it("nhãn ảnh lấy từ cấu hình", () => {
    expect(imageLabel(null)).toBe("ảnh dựng AI");
    expect(imageLabel({ imageLabel: "ảnh dựng AI" })).toBe("ảnh dựng AI");
  });

  it("không thêm form khi sản phẩm không có form", () => {
    const draft = draftCopy(empty);
    expect(draft.ok).toBe(true);
    if (!draft.ok) return;
    expect(draft.body).not.toMatch(/Form:/);
  });

  it("mô tả storefront không lấy nháp", () => {
    expect(storefrontDescription("mô tả thật")).toBe("mô tả thật");
    expect(storefrontDescription(null)).toBeNull();
  });

  it("trang PDP, sitemap và tin tức dùng cổng public", async () => {
    const page = await readFile(path.join(process.cwd(), "src/app/san-pham/[slug]/page.tsx"), "utf8");
    const sitemap = await readFile(path.join(process.cwd(), "src/app/sitemap.ts"), "utf8");
    const news = await readFile(path.join(process.cwd(), "src/app/tin-tuc/page.tsx"), "utf8");
    const api = await readFile(path.join(process.cwd(), "src/app/api/ai-content/route.ts"), "utf8");
    expect(page).toContain("storefrontDescription");
    expect(page).not.toContain("aiArtifact");
    expect(sitemap).toContain("sitemapArtifactUrls");
    expect(news).toContain("listPublicArtifacts");
    expect(api).toContain("listPublicArtifacts");
  });
});

describe("ai content records", () => {
  const prisma = new PrismaClient();

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("tạo nháp, không đổi mô tả, không gọi mạng, và không lộ khi tắt", async () => {
    resetTestDb();
    await cleanDb(prisma);
    const seeded = await seedMinimal(prisma);
    let called = 0;
    const fake = (async () => {
      called += 1;
      return new Response();
    }) as typeof fetch;
    const created = await createDrafts(seeded.product.id, fake);
    expect(created.ok).toBe(true);
    expect(called).toBe(0);
    const product = await prisma.product.findUnique({ where: { id: seeded.product.id } });
    expect(product?.description).toBe("Test");
    const rows = await prisma.aiArtifact.findMany({ where: { productId: seeded.product.id } });
    expect(rows.every((row) => row.status === "draft")).toBe(true);
    expect(rows.find((row) => row.kind === "image")?.title).toBe("ảnh dựng AI");
    expect(await listPublicArtifacts()).toEqual([]);
    expect(await sitemapArtifactUrls("https://pttshop.vn")).toEqual([]);
    const refused = await reviewArtifact(rows[0]!.id, "published", "");
    expect(refused.ok).toBe(false);
    expect((await prisma.aiArtifact.findUnique({ where: { id: rows[0]!.id } }))?.status).toBe("draft");
  });

  it("xuất bản bắt buộc có người duyệt và nháp vẫn ẩn", async () => {
    resetTestDb();
    await cleanDb(prisma);
    const seeded = await seedMinimal(prisma);
    await createDrafts(seeded.product.id);
    const draft = await prisma.aiArtifact.findFirstOrThrow({ where: { productId: seeded.product.id, kind: "post" } });
    const published = await reviewArtifact(draft.id, "published", seeded.admin.id);
    expect(published.ok).toBe(true);
    const row = await prisma.aiArtifact.findUniqueOrThrow({ where: { id: draft.id } });
    expect(row.reviewedBy).toBe(seeded.admin.id);
    expect(row.reviewedAt).toBeTruthy();
    expect(await listPublicArtifacts("post")).toEqual([]);
    await prisma.aiContentSettings.create({ data: { id: "default", enabled: true, imageLabel: "ảnh dựng AI" } });
    const visible = await listPublicArtifacts("post");
    expect(visible.map((item) => item.id)).toEqual([draft.id]);
    const urls = await sitemapArtifactUrls("https://pttshop.vn");
    expect(urls).toEqual([{ url: `https://pttshop.vn/tin-tuc#${draft.id}` }]);
    const rejected = await prisma.aiArtifact.create({
      data: { productId: seeded.product.id, kind: "post", status: "rejected", title: "Ẩn", body: "Ẩn" },
    });
    const again = await listPublicArtifacts("post");
    expect(again.map((item) => item.id)).not.toContain(rejected.id);
  });
});
