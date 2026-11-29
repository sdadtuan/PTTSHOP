import { readFile } from "fs/promises";
import path from "path";
import { providerCanRender, type ProviderPlan } from "@/lib/try-on/policy";

const SAMPLE = path.join(process.cwd(), "tests", "fixtures", "try-on-sample.jpg");

/**
 * Chỉ provider mock đọc ảnh mẫu có sẵn trong repo.
 * ComfyUI và API thứ ba không được gọi từ đây — không có fetch.
 */
export async function renderTryOn(plan: ProviderPlan, fetchImpl: typeof fetch = fetch) {
  void fetchImpl;
  if (!providerCanRender(plan)) {
    return { ok: false as const, error: "Nhà cung cấp thử đồ chưa được bật trên môi trường này." };
  }
  const sample = await readFile(SAMPLE);
  return { ok: true as const, bytes: new Uint8Array(sample) };
}
