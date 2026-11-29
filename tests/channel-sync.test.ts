import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import {
  channelChoices,
  findMappedVariant,
  mockChannelPull,
  outboundQty,
  receiveChannelOrder,
  recordChannelFailure,
  redactSecrets,
  retryDelayMs,
} from "@/lib/channel/sync";
import { cleanDb, resetTestDb, seedMinimal } from "./helpers";

describe("channel stock rules", () => {
  it("không đẩy tồn lớn hơn tồn thật", () => {
    expect(outboundQty(4, "ledger", 9)).toBe(4);
    expect(outboundQty(4, "buffer", 2)).toBe(2);
    expect(outboundQty(4, "buffer", 9)).toBe(4);
  });

  it("mock không gọi mạng và lỗi sàn không khóa checkout", async () => {
    let called = 0;
    const fake = (async () => {
      called += 1;
      return new Response();
    }) as typeof fetch;
    const pulled = await mockChannelPull("shopee", fake);
    expect(pulled.ok).toBe(true);
    expect(pulled.checkoutOpen).toBe(true);
    expect(called).toBe(0);
    expect(await mockChannelPull("tiktok_shop", fake)).toMatchObject({ ok: true, checkoutOpen: true });
    expect(called).toBe(0);
  });

  it("che token và giãn cách retry", () => {
    expect(redactSecrets("token=abc.def access_token:zzz")).not.toContain("abc.def");
    expect(redactSecrets("token=abc.def")).toContain("[redacted]");
    expect(retryDelayMs(2)).toBe(4000);
    expect(retryDelayMs(1)).toBeLessThan(retryDelayMs(2));
  });
});

describe("channel stock ledger", () => {
  const prisma = new PrismaClient();

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("SKU chưa map thì cảnh báo, nhận đơn hai lần chỉ trừ một lần", async () => {
    resetTestDb();
    await cleanDb(prisma);
    const seeded = await seedMinimal(prisma);
    const missing = await findMappedVariant("shopee", seeded.product.name);
    expect(missing.variantId).toBeNull();
    expect(missing.warning).toMatch(/chưa map/);
    await prisma.channelListing.create({
      data: { channel: "shopee", channelSku: "SHOP-1", variantId: seeded.variant.id },
    });
    const mapped = await findMappedVariant("shopee", "SHOP-1");
    expect(mapped.variantId).toBe(seeded.variant.id);
    const first = await receiveChannelOrder({
      channel: "shopee",
      externalOrderId: "ORDER-1",
      variantId: seeded.variant.id,
      quantity: 2,
    });
    const second = await receiveChannelOrder({
      channel: "shopee",
      externalOrderId: "ORDER-1",
      variantId: seeded.variant.id,
      quantity: 2,
    });
    expect(first.applied).toBe(true);
    expect(second.applied).toBe(false);
    const variant = await prisma.productVariant.findUniqueOrThrow({ where: { id: seeded.variant.id } });
    expect(variant.stock).toBe(3);
    const tooMuch = await receiveChannelOrder({
      channel: "shopee",
      externalOrderId: "ORDER-2",
      variantId: seeded.variant.id,
      quantity: 99,
    });
    expect(tooMuch.applied).toBe(false);
    expect((await prisma.productVariant.findUniqueOrThrow({ where: { id: seeded.variant.id } })).stock).toBe(3);
    const failure = await recordChannelFailure("tiktok_shop", "token=super-secret");
    expect(failure.checkoutOpen).toBe(true);
    expect(failure.warning).not.toContain("super-secret");
    expect(await channelChoices()).toEqual(["web", "shopee"]);
  });
});
