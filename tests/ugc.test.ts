import { readFile } from "fs/promises";
import path from "path";
import { describe, expect, it } from "vitest";
import { liveState, parseEmbedUrl, shouldLoadEmbed } from "@/lib/ugc/policy";
import { CUSTOMER_RATING_WHERE } from "@/lib/reviews";

const now = new Date("2026-11-28T12:00:00Z");

describe("ugc and live", () => {
  it("chỉ nhận domain TikTok và Instagram", () => {
    expect(parseEmbedUrl("https://www.tiktok.com/@shop/video/1")?.platform).toBe("tiktok");
    expect(parseEmbedUrl("https://www.instagram.com/reel/abc")?.platform).toBe("instagram");
    expect(parseEmbedUrl("https://evil.example/reel/abc")).toBeNull();
    expect(parseEmbedUrl("http://www.tiktok.com/video/1")).toBeNull();
  });

  it("không có URL thì ẩn khối", () => {
    expect(liveState(null, now).show).toBe(false);
    expect(liveState({ enabled: true, url: "", label: "", manualLive: true, liveUntil: null }, now).show).toBe(false);
    expect(liveState({ enabled: false, url: "https://shop.example/live", label: "", manualLive: true, liveUntil: null }, now).show).toBe(false);
  });

  it("Đang live chỉ khi bật tay và chưa hết giờ", () => {
    const base = { enabled: true, url: "https://shop.example/live", label: "Gian", manualLive: false, liveUntil: null };
    expect(liveState(base, now).live).toBe(false);
    expect(liveState({ ...base, manualLive: true, liveUntil: new Date("2026-11-28T11:00:00Z") }, now).live).toBe(false);
    expect(liveState({ ...base, manualLive: true, liveUntil: new Date("2026-11-28T13:00:00Z") }, now).live).toBe(true);
  });

  it("không tải script khi chưa bấm hoặc chưa đồng ý cookie", () => {
    expect(shouldLoadEmbed({ activated: false, consent: true })).toBe(false);
    expect(shouldLoadEmbed({ activated: true, consent: false })).toBe(false);
    expect(shouldLoadEmbed({ activated: true, consent: true })).toBe(true);
  });

  it("trang chủ không nhúng script video và đánh giá không tính UGC", async () => {
    const home = await readFile(path.join(process.cwd(), "src/app/page.tsx"), "utf8");
    const reviews = await readFile(path.join(process.cwd(), "src/lib/reviews.ts"), "utf8");
    expect(home).not.toContain("UgcEmbedList");
    expect(home).not.toContain("tiktok.com");
    expect(reviews).not.toContain("UgcEmbed");
    expect(CUSTOMER_RATING_WHERE).toEqual({ isPublished: true, isAdminCreated: false });
  });
});
