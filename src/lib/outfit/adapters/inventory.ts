import type { PrismaClient } from "@prisma/client";
import { publicCatalogWhere, variantIsForSale } from "@/lib/catalog-visibility";
import { sellableTotals } from "@/lib/dropship/service";
import type { InventoryPort } from "../ports";

/** Chỉ đọc. Dùng đúng tồn khả dụng của giỏ hàng. */
export function createInventoryPort(db: PrismaClient): InventoryPort {
  return {
    async available(skus: string[]) {
      const unique = [...new Set(skus)];
      const rows = await db.productVariant.findMany({
        where: { sku: { in: unique }, product: publicCatalogWhere },
        select: { id: true, sku: true, product: { select: { isDemo: true, saleStatus: true } } },
      });
      const totals = await sellableTotals(db, rows.map((row) => row.id));
      const available = new Map<string, number>();
      for (const sku of unique) available.set(sku, 0);
      for (const row of rows) {
        if (!variantIsForSale(row.product)) continue;
        available.set(row.sku, totals.get(row.id) ?? 0);
      }
      return available;
    },
  };
}
