const SAIGON_OFFSET_MS = 7 * 60 * 60 * 1000;

/** Ngày trần token/tiền theo giờ Asia/Saigon, dạng YYYY-MM-DD. */
export function chatUsageDay(now = new Date()) {
  return new Date(now.getTime() + SAIGON_OFFSET_MS).toISOString().slice(0, 10);
}
