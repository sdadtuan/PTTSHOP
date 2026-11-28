import { mkdir, readFile, stat } from "fs/promises";
import os from "os";
import path from "path";
import { afterAll, describe, expect, it } from "vitest";
import { PrismaClient } from "@prisma/client";
import { containsExifMarker, prepareCustomerImage, sniffImage } from "@/lib/try-on/image";
import { consentCopy, providerPlan, quotaDecision } from "@/lib/try-on/policy";
import { renderTryOn } from "@/lib/try-on/render";
import { readTryOnToken, signTryOn } from "@/lib/try-on/sign";
import { writeJobFiles } from "@/lib/try-on/files";
import { purgeExpiredTryOns } from "@/lib/try-on/purge";
import { createTryOn } from "@/lib/try-on/create";
import { cleanDb, resetTestDb, seedMinimal } from "./helpers";

const samplePath = path.join(process.cwd(), "tests", "fixtures", "try-on-sample.jpg");

describe("try-on image and policy", () => {
  it("nhận JPEG mẫu và bỏ đoạn EXIF", async () => {
    const sample = new Uint8Array(await readFile(samplePath));
    const app1 = new TextEncoder().encode("Exif\0GPS");
    const length = app1.length + 2;
    const wrapped = new Uint8Array(2 + 2 + 2 + app1.length + sample.length - 2);
    wrapped.set([0xff, 0xd8, 0xff, 0xe1, length >> 8, length & 0xff], 0);
    wrapped.set(app1, 6);
    wrapped.set(sample.slice(2), 6 + app1.length);
    expect(containsExifMarker(wrapped)).toBe(true);
    const prepared = prepareCustomerImage(wrapped, 4_000_000);
    expect(prepared.ok).toBe(true);
    if (!prepared.ok) return;
    expect(prepared.mime).toBe("image/jpeg");
    expect(containsExifMarker(prepared.bytes)).toBe(false);
    expect(sniffImage(prepared.bytes)).toBe("image/jpeg");
  });

  it("từ chối file không phải ảnh và file quá lớn", () => {
    expect(prepareCustomerImage(new Uint8Array([1, 2, 3, 4]), 100).ok).toBe(false);
    const sample = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    expect(prepareCustomerImage(sample, 2).ok).toBe(false);
  });

  it("đổi câu đồng ý theo việc ảnh có rời máy chủ, và cấm train", () => {
    const local = consentCopy("mock", 15);
    const remote = consentCopy("third_party", 15);
    expect(local.leavesServer).toBe(false);
    expect(remote.leavesServer).toBe(true);
    expect(remote.text).toMatch(/máy chủ bên ngoài/);
    expect(local.text).toMatch(/không gửi ra nhà cung cấp/);
    expect(local.trainForbidden).toBe(true);
    expect(remote.trainForbidden).toBe(true);
    expect(consentCopy("comfyui", 15).leavesServer).toBe(false);
  });

  it("hết lượt thì không cho render", () => {
    expect(quotaDecision(3, 3).ok).toBe(false);
    expect(quotaDecision(0, 0).ok).toBe(false);
    expect(quotaDecision(1, 3)).toEqual({ ok: true, remaining: 2 });
  });

  it("URL ký hết hạn không đọc được", () => {
    const token = signTryOn("job1", 100, "test-secret");
    expect(readTryOnToken(token, "test-secret", 100_000)).toEqual({ id: "job1", exp: 100 });
    expect(readTryOnToken(token, "test-secret", 101_000)).toBeNull();
    expect(readTryOnToken(token, "other", 50_000)).toBeNull();
  });

  it("mock không gọi fetch; ComfyUI chỉ đọc env", async () => {
    let called = 0;
    const fake = (async () => {
      called += 1;
      return new Response();
    }) as typeof fetch;
    const rendered = await renderTryOn({ kind: "mock" }, fake);
    expect(rendered.ok).toBe(true);
    expect(called).toBe(0);
    const plan = providerPlan("comfyui", { COMFYUI_URL: "http://gpu.internal", COMFYUI_WORKFLOW: "tryon" });
    expect(plan).toEqual({ kind: "comfyui", url: "http://gpu.internal", workflow: "tryon" });
    const blocked = await renderTryOn(plan, fake);
    expect(blocked.ok).toBe(false);
    expect(called).toBe(0);
    expect(providerPlan("third_party", {}).kind).toBe("third_party");
  });
});

describe("try-on purge", () => {
  const prisma = new PrismaClient();
  const root = path.join(os.tmpdir(), `ptt-try-on-${process.pid}`);

  afterAll(async () => {
    await prisma.tryOnJob.deleteMany({ where: { userId: "try-on-test-user" } });
    await prisma.$disconnect();
  });

  it("quá TTL thì job xóa file và metadata", async () => {
    resetTestDb();
    process.env.TRY_ON_DIR = root;
    await mkdir(root, { recursive: true });
    const job = await prisma.tryOnJob.create({
      data: {
        userId: "try-on-test-user",
        productId: "product-test",
        variantId: "variant-test",
        provider: "mock",
        status: "done",
        consentVersion: "try-on-1",
        purgeAt: new Date(Date.now() - 1000),
      },
    });
    const sample = new Uint8Array(await readFile(samplePath));
    await writeJobFiles(job.id, sample, sample, root);
    const purged = await purgeExpiredTryOns(new Date(), root);
    expect(purged).toContain(job.id);
    await expect(prisma.tryOnJob.findUnique({ where: { id: job.id } })).resolves.toBeNull();
    await expect(stat(path.join(root, job.id))).rejects.toThrow();
    const audit = await prisma.adminAuditLog.findFirst({ where: { entityId: job.id, action: "TRY_ON_PURGE" } });
    expect(audit?.afterJson || "").not.toMatch(/Exif|source\.bin/);
    expect(audit?.afterJson).toContain("try-on-test-user");
  });

  it("không đồng ý thì không lưu, hết lượt thì không tạo thêm job", async () => {
    resetTestDb();
    process.env.TRY_ON_DIR = root;
    await mkdir(root, { recursive: true });
    await cleanDb(prisma);
    const seeded = await seedMinimal(prisma);
    await prisma.product.update({ where: { id: seeded.product.id }, data: { tryOnClean: true } });
    await prisma.tryOnSettings.create({
      data: { id: "default", enabled: true, provider: "mock", dailyLimit: 1, ttlMinutes: 15 },
    });
    const sample = new Uint8Array(await readFile(samplePath));
    const input = {
      userId: seeded.customer.id,
      productId: seeded.product.id,
      variantId: seeded.variant.id,
      bytes: sample,
    };
    const refused = await createTryOn({ ...input, consent: false });
    expect(refused.ok).toBe(false);
    expect(await prisma.tryOnJob.count()).toBe(0);
    const first = await createTryOn({ ...input, consent: true });
    expect(first.ok).toBe(true);
    const second = await createTryOn({ ...input, consent: true });
    expect(second.ok).toBe(false);
    if (!second.ok && "error" in second) expect(second.error).toMatch(/hết lượt/);
    expect(await prisma.tryOnJob.count()).toBe(1);
  });
});
