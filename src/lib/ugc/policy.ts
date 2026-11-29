const EMBED_HOSTS = new Set(["tiktok.com", "www.tiktok.com", "instagram.com", "www.instagram.com"]);

export function parseEmbedUrl(raw: string) {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" || !EMBED_HOSTS.has(url.hostname)) return null;
  const platform = url.hostname.includes("tiktok") ? "tiktok" : "instagram";
  return { platform, url: url.toString() };
}

export function parseShopUrl(raw: string) {
  const text = raw.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if (url.protocol !== "https:") return null;
    return url.toString();
  } catch {
    return null;
  }
}

export function liveState(
  row: { enabled: boolean; url: string; label: string; manualLive: boolean; liveUntil: Date | null } | null,
  now: Date,
) {
  if (!row?.enabled) return { show: false as const, live: false, url: "", label: "" };
  const url = parseShopUrl(row.url);
  if (!url) return { show: false as const, live: false, url: "", label: "" };
  const until = row.liveUntil?.getTime() ?? null;
  const live = row.manualLive && (until === null || until > now.getTime());
  return { show: true as const, live, url, label: row.label.trim() };
}

/** Script nền tảng chỉ tải sau khi người dùng mở và đã đồng ý cookie. */
export function shouldLoadEmbed(input: { activated: boolean; consent: boolean }) {
  return input.activated && input.consent;
}
