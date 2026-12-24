import { z } from "zod";
import { handleApiError, jsonError, jsonOk } from "@/lib/api";
import { enforceAdmin } from "@/lib/rbac-access";
import { prisma } from "@/lib/prisma";
import { resolveProductSlug, saveProductFull } from "@/lib/product-save";
import { assertSizeChartForWrite } from "@/lib/catalog/size-chart";
import { sizeChartToJson, type SizeChart } from "@/lib/pdp-tabs";

export async function GET(req: Request) {
  try {
    await enforceAdmin(req);
    const params = new URL(req.url).searchParams;
    const id = params.get("id");
    if (params.get("fields") === "slug") {
      // lightweight list for the editor's live "slug already used" hint
      const slugs = await prisma.product.findMany({ select: { id: true, slug: true } });
      return jsonOk({ slugs });
    }
    if (id) {
      const product = await prisma.product.findUnique({
        where: { id },
        include: {
          category: true,
          variants: { orderBy: { id: "asc" } },
          images: { orderBy: { sortOrder: "asc" } },
        },
      });
      if (!product) return jsonError("Không tìm thấy sản phẩm", 404);
      return jsonOk({ product });
    }
    const products = await prisma.product.findMany({
      include: {
        category: true,
        variants: true,
        images: { orderBy: { sortOrder: "asc" } },
      },
      orderBy: { updatedAt: "desc" },
    });
    return jsonOk({ products });
  } catch (err) {
    return handleApiError(err);
  }
}

const variantSchema = z.object({
  sku: z.string().min(1),
  color: z.string().min(1),
  colorHex: z.string().optional().nullable(),
  size: z.string().min(1),
  price: z.number().int().positive(),
  compareAt: z.number().int().positive().optional().nullable(),
  stock: z.number().int().nonnegative(),
});

const createSchema = z.object({
  name: z.string().min(2),
  slug: z.string().max(300).optional(),
  description: z.string().optional(),
  material: z.string().optional(),
  fit: z.string().optional(),
  gender: z.enum(["MALE", "FEMALE", "UNISEX"]).default("UNISEX"),
  categoryId: z.string().optional().nullable(),
  isFeatured: z.boolean().optional(),
  isNew: z.boolean().optional(),
  isBestSeller: z.boolean().optional(),
  sizeChart: z.unknown().optional(),
  images: z
    .array(
      z.object({
        url: z.string().min(1),
        alt: z.string().optional(),
        color: z.string().optional().nullable(),
        type: z.enum(["image", "video"]).optional().default("image"),
        posterUrl: z.string().optional().nullable(),
        sortOrder: z.number().int().optional(),
      }),
    )
    .min(1),
  variants: z.array(variantSchema).min(1),
});

export async function POST(req: Request) {
  try {
    await enforceAdmin(req);
    const body = createSchema.parse(await req.json());
    assertSizeChartForWrite(null, body.sizeChart, true);
    const slug = await resolveProductSlug(prisma, { slug: body.slug, name: body.name });

    const product = await prisma.product.create({
      data: {
        name: body.name,
        slug,
        description: body.description,
        material: body.material,
        fit: body.fit,
        gender: body.gender,
        categoryId: body.categoryId || null,
        isFeatured: body.isFeatured ?? false,
        isNew: body.isNew ?? false,
        isBestSeller: body.isBestSeller ?? false,
        sizeChartJson: sizeChartToJson(body.sizeChart as SizeChart),
        images: {
          create: body.images.map((img, i) => ({
            url: img.url,
            alt: img.alt || body.name,
            color: img.color || null,
            type: img.type || "image",
            posterUrl: img.posterUrl || null,
            sortOrder: img.sortOrder ?? i,
          })),
        },
        variants: {
          create: body.variants.map((v) => ({
            sku: v.sku,
            color: v.color,
            colorHex: v.colorHex || null,
            size: v.size,
            price: v.price,
            compareAt: v.compareAt || null,
            stock: v.stock,
          })),
        },
      },
      include: { variants: true, images: true },
    });
    return jsonOk({ product }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}

const patchSchema = z.object({
  id: z.string().min(1),
  name: z.string().min(2).optional(),
  description: z.string().optional().nullable(),
  categoryId: z.string().optional().nullable(),
  isFeatured: z.boolean().optional(),
  isNew: z.boolean().optional(),
  isBestSeller: z.boolean().optional(),
  gender: z.enum(["MALE", "FEMALE", "UNISEX"]).optional(),
  sizeChart: z.unknown().optional(),
});

export async function PATCH(req: Request) {
  try {
    await enforceAdmin(req);
    const body = patchSchema.parse(await req.json());
    const existing = await prisma.product.findUnique({ where: { id: body.id }, select: { sizeChartJson: true } });
    if (!existing) return jsonError("Không tìm thấy sản phẩm", 404);
    const provided = Object.prototype.hasOwnProperty.call(body, "sizeChart");
    assertSizeChartForWrite(existing.sizeChartJson, body.sizeChart, provided);
    const { id, sizeChart, ...data } = body;
    const product = await prisma.product.update({
      where: { id },
      data: {
        ...data,
        ...(provided ? { sizeChartJson: sizeChartToJson(sizeChart as SizeChart) } : {}),
      },
    });
    return jsonOk({ product });
  } catch (err) {
    return handleApiError(err);
  }
}

const deleteSchema = z.object({ id: z.string().min(1) });

export async function DELETE(req: Request) {
  try {
    await enforceAdmin(req);
    const { id } = deleteSchema.parse(await req.json());
    await prisma.product.delete({ where: { id } });
    return jsonOk({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Full save from the admin product editor: basic info + every image/video
 * (array order = display order) + every colour/size variant, in one transaction.
 * Works for create (no id) and edit (id). Removed variants that already have
 * orders are kept with stock 0 instead of being deleted.
 */
export async function PUT(req: Request) {
  try {
    await enforceAdmin(req);
    const raw = await req.json();
    const existing = raw && typeof raw === "object" && raw.id
      ? await prisma.product.findUnique({ where: { id: String(raw.id) }, select: { sizeChartJson: true } })
      : null;
    if (raw && typeof raw === "object" && raw.id && !existing) return jsonError("Không tìm thấy sản phẩm", 404);
    const provided = !raw?.id || Object.prototype.hasOwnProperty.call(raw, "sizeChart");
    assertSizeChartForWrite(existing?.sizeChartJson, raw?.sizeChart, Boolean(raw?.id) ? provided : true);
    const result = await saveProductFull(prisma, raw);
    const product = await prisma.product.findUnique({
      where: { id: result.productId },
      include: {
        category: true,
        variants: { orderBy: { id: "asc" } },
        images: { orderBy: { sortOrder: "asc" } },
      },
    });
    return jsonOk({ product, keptVariantIds: result.keptVariantIds });
  } catch (err) {
    return handleApiError(err);
  }
}
