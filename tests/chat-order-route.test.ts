import { beforeEach, describe, expect, it, vi } from "vitest";

const calls = vi.hoisted(() => ({ orders: [] as { orderNumber?: string }[] }));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (data: unknown, init?: { status?: number }) => ({ data, status: init?.status ?? 200 }),
  },
}));

vi.mock("@/lib/prisma", () => ({
  prisma: {
    chatSettings: {
      findUnique: async () => ({
        id: "default",
        enabled: true,
        provider: "mock",
        ttlDays: 30,
        sessionTokenBudget: null,
        dailyTokenBudget: null,
        dailyCostCapUsdCents: null,
      }),
    },
    chatUsageDay: {
      findUnique: async () => null,
      upsert: async () => ({}),
    },
    product: { findMany: async () => [] },
    order: {
      findUnique: async (args: { where?: { orderNumber?: string } }) => {
        calls.orders.push(args?.where ?? {});
        return null;
      },
    },
    chatSession: {
      findFirst: async () => null,
      create: async () => ({ id: "sess-route" }),
      update: async () => ({ id: "sess-route" }),
    },
    chatMessage: { createMany: async () => ({}) },
    siteSettings: { findUnique: async () => null },
    shippingSettings: { findUnique: async () => null },
    returnSettings: { findUnique: async () => null },
    paymentSettings: { findUnique: async () => null },
  },
}));

import { POST } from "@/app/api/chat/route";

function post(message: string) {
  return POST(new Request("http://local/api/chat", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ message }),
  }));
}

describe("route chat chỉ tra đơn khi có mã", () => {
  beforeEach(() => {
    calls.orders.length = 0;
  });

  it("PTT Shop không gọi prisma.order.findUnique", async () => {
    await post("PTT Shop có áo gì");
    expect(calls.orders).toHaveLength(0);
    await post("PTTSHOP");
    expect(calls.orders).toHaveLength(0);
  });

  it("mã PTT123 gọi findUnique đúng một lần", async () => {
    await post("Tra đơn PTT123 số 0901234567");
    expect(calls.orders).toEqual([{ orderNumber: "PTT123" }]);
  });
});
