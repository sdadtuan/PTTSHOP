/** Ảnh catalog/upload nằm dưới public/media. */
export function isCatalogMediaSrc(src: string): boolean {
  return src.startsWith("/media/");
}

/** Khớp deviceSizes + imageSizes trong next.config.ts. */
const OPTIMIZER_WIDTHS = [16, 32, 48, 64, 96, 128, 256, 384, 640, 750, 828, 1080, 1200, 1920, 2048, 2400, 3840];

export function nearestImageWidth(width: number) {
  return OPTIMIZER_WIDTHS.find((item) => item >= width) ?? OPTIMIZER_WIDTHS[OPTIMIZER_WIDTHS.length - 1];
}

/**
 * Ảnh public nội bộ, kể cả /media/, đi qua optimizer để ô nhỏ không tải file gốc.
 * Bề rộng hero mobile ~280px CSS; 640w phủ màn hình dày điểm ảnh.
 */
export const HERO_LCP_WIDTH = 640;
export const HERO_DESKTOP_WIDTH = 1200;
export const HERO_LCP_SIZES = "280px";

export function optimizedPublicImageUrl(src: string, width = 828) {
  if (!src.startsWith("/") || src.startsWith("//")) return src;
  const w = nearestImageWidth(width);
  return `/_next/image?url=${encodeURIComponent(src)}&w=${w}&q=75`;
}

export function heroImageUrls(src: string) {
  return {
    mobile: optimizedPublicImageUrl(src, HERO_LCP_WIDTH),
    desktop: optimizedPublicImageUrl(src, HERO_DESKTOP_WIDTH),
  };
}
