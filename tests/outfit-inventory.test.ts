import { PrismaClient } from "@prisma/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createInventoryPort } from "@/lib/outfit/adapters/inventory";
import { sellableTotals } from "@/lib/dropship/service";
import { cleanDb, resetTestDb } from "./helpers";
import { testPgUrl } from "./pg";

const db = new PrismaClient({ datasources: { db: { url: testPgUrl() } } });

describe("adapter tồn kho OutfitComposer", () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testPgUrl();
    resetTestDb();
    await cleanDb(db);
  }, 60_000);

  afterAll(async () => {
    await cleanDb(db);
    await db.$disconnect();
  });

  it("khớp sellableTotals, loại demo và hàng không bán, không ghi", async () => {
    const selling = await db.product.create({
      data: {
        name: "Áo thử nghiệm 01",
        slug: "ao-thu-nghiem-01",
        saleStatus: "SELLING",
        variants: { create: [
          { sku: "TEST-TOP-001", color: "Đen", size: "M", price: 150000, stock: 5, safetyStock: 2, isPurchasable: true },
          { sku: "TEST-TOP-LOCKED", color: "Đen", size: "L", price: 150000, stock: 4, safetyStock: 0, isPurchasable: false },
        ] },
      },
      include: { variants: true },
    });
    await db.product.create({
      data: {
        name: "Áo thử nghiệm demo",
        slug: "ao-thu-nghiem-demo",
        isDemo: true,
        variants: { create: { sku: "TEST-DEMO-001", color: "Đen", size: "M", price: 1000, stock: 9, isPurchasable: true } },
      },
    });
    await db.product.create({
      data: {
        name: "Áo thử nghiệm ẩn",
        slug: "ao-thu-nghiem-an",
        saleStatus: "HIDDEN",
        variants: { create: { sku: "TEST-HIDE-001", color: "Đen", size: "M", price: 1000, stock: 9, isPurchasable: true } },
      },
    });
    const spies = [
      vi.spyOn(db.product, "update"),
      vi.spyOn(db.product, "create"),
      vi.spyOn(db.product, "delete"),
      vi.spyOn(db.productVariant, "update"),
      vi.spyOn(db.productVariant, "create"),
      vi.spyOn(db.productVariant, "delete"),
    ];
    const port = createInventoryPort(db);
    const available = await port.available(["TEST-TOP-001", "TEST-TOP-LOCKED", "TEST-DEMO-001", "TEST-HIDE-001", "TEST-MISSING"]);
    const totals = await sellableTotals(db, selling.variants.map((row) => row.id));
    const open = selling.variants.find((row) => row.sku === "TEST-TOP-001");
    expect(available.get("TEST-TOP-001")).toBe(totals.get(open?.id ?? ""));
    expect(available.get("TEST-TOP-001")).toBe(3);
    expect(available.get("TEST-TOP-LOCKED")).toBe(0);
    expect(available.get("TEST-DEMO-001")).toBe(0);
    expect(available.get("TEST-HIDE-001")).toBe(0);
    expect(available.get("TEST-MISSING")).toBe(0);
    for (const spy of spies) expect(spy).not.toHaveBeenCalled();
  });
});
