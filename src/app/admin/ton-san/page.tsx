"use client";

import { FormEvent, useState } from "react";
import { AdminButton, AdminCard, AdminPageHeader } from "@/components/admin/ui";

export default function ChannelStockPage() {
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [stockSource, setStockSource] = useState("ledger");

  async function load() {
    const res = await fetch("/api/admin/channel-sync");
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setMessage(body?.error || "Không tải được.");
      return;
    }
    setEnabled(Boolean(body.settings?.enabled));
    setStockSource(body.settings?.stockSource || "ledger");
    setMessage("Đồng bộ đang tắt. Không gọi API sàn.");
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/channel-sync", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled, stockSource }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã lưu. Giữ tắt khi chưa có token." : body?.error || "Không lưu được.");
  }

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Tồn sàn" description="Tắt mặc định. SKU chưa map thì cảnh báo, không đoán theo tên." />
      <AdminCard>
        <button type="button" className="text-sm underline" onClick={() => void load()}>Tải cấu hình</button>
        <form onSubmit={(event) => void save(event)} className="mt-3 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Bật đồng bộ</label>
          <label className="block">Nguồn tồn
            <select className="mt-1 w-full rounded border px-2 py-1" value={stockSource} onChange={(event) => setStockSource(event.target.value)}>
              <option value="ledger">Sổ web</option>
              <option value="buffer">Buffer kênh</option>
            </select>
          </label>
          <AdminButton type="submit">Lưu</AdminButton>
        </form>
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
      </AdminCard>
    </div>
  );
}
