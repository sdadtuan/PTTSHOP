import { execSync } from "child_process";
import { readFileSync } from "fs";
import path from "path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { PrismaClient } from "@prisma/client";
import { advisoryForChat, mockAdvisoryDraft } from "@/lib/catalog/advisory";
import { SIZE_CHART_REQUIRED_MESSAGE, sizeChartIsValid, storedSizeChartIsValid } from "@/lib/catalog/size-chart";
import { answerChat } from "@/lib/chat/answer";
import { resolvePdpTabs } from "@/lib/pdp-tabs";
import { cleanDb, resetTestDb, seedMinimal } from "./helpers";
import { TEST_PG_HOST, TEST_PG_PORT, TEST_PG_USER, testPgUrl } from "./pg";

const authMock = vi.fn();
vi.mock("@/auth", () => ({ auth: () => authMock() }));

import { POST as suggestPost } from "@/app/api/admin/products/attributes/route";
import { saveProductFull } from "@/lib/product-save";

const prisma = new PrismaClient();
const migration = readFileSync(
  path.resolve("prisma/migrations/20261206170000_product_attributes/migration.sql"),
  "utf8",
);

const profile = {
  hotline: null,
  email: null,
  address: null,
  hours: null,
  zaloUrl: null,
  freeShipThreshold: null,
  returnWindowDays: null,
};

describe("thuộc tính tư vấn", () => {
  it("migration chỉ tạo bảng mới", () => {
    expect(migration).toContain('CREATE TABLE "ProductAttributes"');
    const statements = migration.split(";").map((item) => item.trim()).filter(Boolean);
    expect(statements.some((item) => /^(UPDATE|DELETE|INSERT)\b/i.test(item))).toBe(false);
    expect(migration).not.toContain("sizeChartJson");
    expect(migration).not.toMatch(/ALTER TABLE "Product"/);
  });

  it("bảng size hợp lệ cần size và số đo", () => {
    expect(sizeChartIsValid(null)).toBe(false);
    expect(sizeChartIsValid({ columns: ["Size"], rows: [["M"]], note: "" })).toBe(false);
    expect(sizeChartIsValid({ columns: ["Size", "Ngực"], rows: [["M", ""]], note: "" })).toBe(false);
    expect(sizeChartIsValid({ columns: ["Size", "Ngực"], rows: [["M", "100"]], note: "" })).toBe(true);
    expect(storedSizeChartIsValid(null)).toBe(false);
    expect(SIZE_CHART_REQUIRED_MESSAGE).toContain("bảng size");
  });

  it("AI mock chỉ tạo nháp và trợ lý bỏ qua nháp", () => {
    const draft = mockAdvisoryDraft({
      name: "Áo Hoodie Essential",
      description: "Form rộng",
      category: "Hoodie",
      material: "Nỉ",
      gender: "UNISEX",
    });
    expect(draft.status).toBe("draft");
    expect(draft.styles).toContain("relaxed");
    expect(draft.materials).toEqual(["Nỉ"]);
    expect(advisoryForChat({ ...draft, status: "draft" })).toEqual([]);
    expect(advisoryForChat({ ...draft, status: "approved" })).toContain("form rộng");
  });

  it("chưa có bảng size thì câu tư vấn size giữ lời không đoán và nhắc Zalo", () => {
    const reply = answerChat({
      message: "size nào cho áo hoodie",
      catalog: {
        products: [{
          id: "h1",
          name: "Áo Hoodie Essential",
          slug: "ao-hoodie-essential",
          price: 599000,
          stock: 10,
          isDemo: false,
          forSale: true,
          sizeChart: null,
        }],
        orders: [],
        profile,
      },
    });
    expect(reply.text).toContain("Chưa có bảng size, bạn nhắn Zalo để được tư vấn");
    expect(reply.text).toContain("không đoán");
    expect(reply.text).not.toContain("599.000đ");
  });

  it("sản phẩm cũ thiếu bảng size vẫn có nội dung trang và trạng thái bán", () => {
    const resolved = resolvePdpTabs({ sizeChartJson: null, fit: "rộng", material: "Nỉ" });
    expect(resolved.sizeCustom).toBe(false);
    expect(resolved.sizeChart.rows.length).toBeGreaterThan(0);
  });
});

describe("API đề xuất trên DB test", () => {
  beforeAll(() => resetTestDb());
  beforeEach(async () => {
    authMock.mockReset();
    await cleanDb(prisma);
    await seedMinimal(prisma);
  });
  afterAll(async () => prisma.$disconnect());

  it("nút đề xuất với mock tạo draft, provider khác không ghi và không gọi mạng", async () => {
    const admin = await prisma.user.findFirstOrThrow({ where: { role: "ADMIN" } });
    authMock.mockResolvedValue({ user: { id: admin.id, role: "ADMIN" } });
    const { productId } = await saveProductFull(prisma, {
      name: "TEST Hoodie Tư vấn",
      slug: "test-hoodie-tu-van",
      gender: "UNISEX",
      material: "Nỉ",
      media: [{ url: "/uploads/hoodie.jpg", type: "image" }],
      variants: [{ color: "Đen", colorHex: "#111111", size: "M", price: 100000, stock: 2 }],
    });
    await prisma.chatSettings.create({ data: { id: "default", enabled: true, provider: "openai" } });
    const blocked = await suggestPost(new Request("http://localhost/api/admin/products/attributes", {
      method: "POST",
      body: JSON.stringify({ productId, action: "suggest" }),
    }));
    expect(blocked.status).toBe(400);
    expect(await prisma.productAttributes.findUnique({ where: { productId } })).toBeNull();

    await prisma.chatSettings.update({ where: { id: "default" }, data: { provider: "mock" } });
    const created = await suggestPost(new Request("http://localhost/api/admin/products/attributes", {
      method: "POST",
      body: JSON.stringify({ productId, action: "suggest" }),
    }));
    expect(created.status).toBe(200);
    const row = await prisma.productAttributes.findUniqueOrThrow({ where: { productId } });
    expect(row.status).toBe("draft");
    expect(row.reviewedBy).toBeNull();
    expect(advisoryForChat(row)).toEqual([]);
  });

  it("migration áp được lên database trống", () => {
    const name = "pttshop_t1_empty";
    const base = `postgresql://${TEST_PG_USER}@${TEST_PG_HOST}:${TEST_PG_PORT}/postgres`;
    execSync(`psql ${base} -c "DROP DATABASE IF EXISTS ${name}"`, { stdio: "pipe" });
    execSync(`psql ${base} -c "CREATE DATABASE ${name}"`, { stdio: "pipe" });
    execSync("npx prisma migrate deploy", {
      cwd: path.resolve(process.cwd()),
      env: { ...process.env, DATABASE_URL: testPgUrl(name) },
      stdio: "pipe",
    });
    const tables = execSync(`psql ${testPgUrl(name)} -tAc "SELECT to_regclass('public.\\"ProductAttributes\\"')"`).toString().trim();
    expect(tables.replaceAll("\"", "")).toBe("ProductAttributes");
    execSync(`psql ${base} -c "DROP DATABASE IF EXISTS ${name}"`, { stdio: "pipe" });
  });
});
