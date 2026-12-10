/** Slug trên /san-pham/<slug>. Trang danh sách và đường dẫn lồng nhau không tính. */
export function productSlugFromPath(pathname: string | null | undefined) {
  if (!pathname) return null;
  const match = pathname.match(/^\/san-pham\/([^/?#]+)\/?$/);
  if (!match) return null;
  try {
    const slug = decodeURIComponent(match[1]).trim();
    return slug || null;
  } catch {
    return null;
  }
}
