import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  row: { id: "default", enabled: true, provider: "mock", sessionTokenBudget: null as number | null, dailyTokenBudget: null as number | null, dailyCostCapUsdCents: null as number | null, stylistButtonEnabled: true, consultEnabled: true },
}));

vi.mock("next/server", () => ({ NextResponse: { json: (data: unknown, init?: { status?: number }) => ({ data, status: init?.status ?? 200 }) } }));
vi.mock("@/lib/rbac-access", () => ({ enforceAdmin: async () => undefined }));
vi.mock("@/lib/prisma", () => ({
  prisma: {
    chatSettings: {
      findUnique: async () => db.row,
      upsert: async (args: { update: Partial<typeof db.row> }) => {
        db.row = { ...db.row, ...args.update };
        return db.row;
      },
    },
  },
}));

import { PUT } from "@/app/api/admin/chat-settings/route";

function put(body: Record<string, unknown>) {
  return PUT(new Request("http://local/api/admin/chat-settings", { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }));
}

describe("PUT chat settings: hai cờ độc lập", () => {
  beforeEach(() => {
    db.row = { ...db.row, enabled: true, provider: "mock", stylistButtonEnabled: true, consultEnabled: true };
  });

  it("thiếu cả hai cờ thì cả hai giữ nguyên", async () => {
    await put({ enabled: true, provider: "mock" });
    expect(db.row.stylistButtonEnabled).toBe(true);
    expect(db.row.consultEnabled).toBe(true);
  });

  it("tắt một cờ không đổi cờ kia", async () => {
    await put({ enabled: true, provider: "mock", consultEnabled: false });
    expect(db.row.consultEnabled).toBe(false);
    expect(db.row.stylistButtonEnabled).toBe(true);
    await put({ enabled: true, provider: "mock", consultEnabled: true, stylistButtonEnabled: false });
    expect(db.row.consultEnabled).toBe(true);
    expect(db.row.stylistButtonEnabled).toBe(false);
  });

  it("giá trị không phải boolean thì 400 và không ghi", async () => {
    const res = await put({ enabled: true, provider: "mock", consultEnabled: "yes" }) as unknown as { status: number };
    expect(res.status).toBe(400);
    expect(db.row.consultEnabled).toBe(true);
  });
});
