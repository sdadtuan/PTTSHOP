import { beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  row: {
    id: "default",
    enabled: true,
    provider: "mock",
    sessionTokenBudget: null as number | null,
    dailyTokenBudget: null as number | null,
    dailyCostCapUsdCents: null as number | null,
    stylistButtonEnabled: true,
  },
}));

vi.mock("next/server", () => ({
  NextResponse: {
    json: (data: unknown, init?: { status?: number }) => ({ data, status: init?.status ?? 200 }),
  },
}));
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

import { GET, PUT } from "@/app/api/admin/chat-settings/route";

function put(body: Record<string, unknown>) {
  return PUT(new Request("http://local/api/admin/chat-settings", {
    method: "PUT",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  }));
}

describe("PUT chat settings giữ cờ nút phối đồ", () => {
  beforeEach(() => {
    db.row = { ...db.row, stylistButtonEnabled: true, enabled: true, provider: "mock" };
  });

  it("thiếu trường thì GET vẫn true, gửi false thì tắt", async () => {
    const kept = await put({ enabled: true, provider: "mock" }) as { data: { stylistButtonEnabled: boolean } };
    expect(kept.data.stylistButtonEnabled).toBe(true);
    const after = await GET(new Request("http://local/api/admin/chat-settings")) as { data: { stylistButtonEnabled: boolean } };
    expect(after.data.stylistButtonEnabled).toBe(true);
    const turnedOff = await put({ enabled: true, provider: "mock", stylistButtonEnabled: false }) as { data: { stylistButtonEnabled: boolean } };
    expect(turnedOff.data.stylistButtonEnabled).toBe(false);
    const read = await GET(new Request("http://local/api/admin/chat-settings")) as { data: { stylistButtonEnabled: boolean } };
    expect(read.data.stylistButtonEnabled).toBe(false);
  });

  it("giá trị không phải boolean thì từ chối và không đổi cờ", async () => {
    const rejected = await put({ enabled: true, provider: "mock", stylistButtonEnabled: "yes" }) as { status: number };
    expect(rejected.status).toBe(400);
    expect(db.row.stylistButtonEnabled).toBe(true);
  });
});
