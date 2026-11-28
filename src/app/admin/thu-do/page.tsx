"use client";

import { FormEvent, useState } from "react";
import { AdminButton, AdminCard, AdminPageHeader } from "@/components/admin/ui";

export default function TryOnAdminPage() {
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState("mock");
  const [dailyLimit, setDailyLimit] = useState(3);
  const [ttlMinutes, setTtlMinutes] = useState(15);
  const [productId, setProductId] = useState("");
  const [clean, setClean] = useState(false);

  async function load() {
    const res = await fetch("/api/admin/try-on");
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setMessage(body?.error || "Không tải được cấu hình.");
      return;
    }
    setEnabled(Boolean(body.settings?.enabled));
    setProvider(body.settings?.provider || "mock");
    setDailyLimit(body.settings?.dailyLimit ?? 3);
    setTtlMinutes(body.settings?.ttlMinutes ?? 15);
    setMessage(`Đang có ${body.jobs ?? 0} job.`);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/try-on", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled, provider, dailyLimit, ttlMinutes }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã lưu. Tắt mặc định khi kiểm xong." : body?.error || "Không lưu được.");
  }

  async function markClean(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/try-on", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId, tryOnClean: clean }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã cập nhật ảnh sạch." : body?.error || "Không cập nhật được.");
  }

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Thử đồ" description="Tắt mặc định. Ảnh khách không dùng để train." />
      <AdminCard>
        <button type="button" className="text-sm underline" onClick={() => void load()}>Tải cấu hình</button>
        <form onSubmit={(event) => void save(event)} className="mt-3 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Bật thử đồ</label>
          <label className="block">Nhà cung cấp
            <select className="mt-1 w-full rounded border px-2 py-1" value={provider} onChange={(event) => setProvider(event.target.value)}>
              <option value="mock">mock</option>
              <option value="comfyui">comfyui</option>
              <option value="third_party">third_party</option>
            </select>
          </label>
          <label className="block">Lượt mỗi ngày
            <input className="mt-1 w-full rounded border px-2 py-1" type="number" value={dailyLimit} onChange={(event) => setDailyLimit(Number(event.target.value))} />
          </label>
          <label className="block">TTL phút
            <input className="mt-1 w-full rounded border px-2 py-1" type="number" value={ttlMinutes} onChange={(event) => setTtlMinutes(Number(event.target.value))} />
          </label>
          <AdminButton type="submit">Lưu</AdminButton>
        </form>
      </AdminCard>
      <AdminCard>
        <form onSubmit={(event) => void markClean(event)} className="space-y-2 text-sm">
          <label className="block">Mã sản phẩm
            <input className="mt-1 w-full rounded border px-2 py-1" value={productId} onChange={(event) => setProductId(event.target.value)} />
          </label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={clean} onChange={(event) => setClean(event.target.checked)} /> Ảnh sạch</label>
          <AdminButton type="submit">Cập nhật</AdminButton>
        </form>
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
      </AdminCard>
    </div>
  );
}
