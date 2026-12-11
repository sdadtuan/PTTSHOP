import { describe, expect, it } from "vitest";
import { heroImageUrls, isCatalogMediaSrc, optimizedPublicImageUrl } from "@/lib/catalog-image";
import { pickSizeForColor } from "@/lib/variant-stock";

describe("isCatalogMediaSrc", () => {
  it("nhận diện ảnh /media/", () => {
    expect(isCatalogMediaSrc("/media/catalog/ao.jpg")).toBe(true);
    expect(isCatalogMediaSrc("/media/catalog/a.JPEG")).toBe(true);
    expect(isCatalogMediaSrc("/media/uploads/logo.png")).toBe(true);
  });

  it("giữ tối ưu cho ảnh trong public và link ngoài", () => {
    expect(isCatalogMediaSrc("/images/placeholder-product.png")).toBe(false);
    expect(isCatalogMediaSrc("/uploads/banner.jpg")).toBe(false);
    expect(
      isCatalogMediaSrc(
        "https://images.unsplash.com/photo-1?auto=format&fit=crop&w=800&q=80",
      ),
    ).toBe(false);
    expect(isCatalogMediaSrc("")).toBe(false);
  });
});

describe("optimizedPublicImageUrl", () => {
  it("đưa ảnh /media/ và ảnh public qua optimizer, đúng bề rộng hero", () => {
    const media = optimizedPublicImageUrl("/media/uploads/1795691224009-81a1d7a4.webp", 180);
    expect(media).toContain("/_next/image?url=");
    expect(media).toContain("w=256");
    expect(media).not.toBe("/media/uploads/1795691224009-81a1d7a4.webp");
    const hero = heroImageUrls("/images/home-v2/hero-main.jpg");
    expect(hero.mobile).toContain("w=640");
    expect(hero.desktop).toContain("w=1200");
    expect(hero.mobile).not.toContain("1795420767527");
  });
});

describe("pickSizeForColor", () => {
  const variants = [
    { color: "Navy", size: "S", stock: 0 },
    { color: "Navy", size: "M", stock: 3 },
    { color: "Navy", size: "XL", stock: 0 },
    { color: "Đen", size: "XL", stock: 2 },
  ];

  it("giữ size đang chọn nếu màu mới còn hàng", () => {
    expect(pickSizeForColor(variants, "Đen", "XL")).toBe("XL");
  });

  it("chuyển sang size còn hàng khi size đang chọn hết", () => {
    expect(pickSizeForColor(variants, "Navy", "XL")).toBe("M");
  });
});
