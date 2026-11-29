"use client";

import { FormEvent, useState } from "react";
import { AdminButton, AdminCard, AdminPageHeader } from "@/components/admin/ui";

export default function UgcAdminPage() {
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [url, setUrl] = useState("");
  const [label, setLabel] = useState("");
  const [manualLive, setManualLive] = useState(false);
  const [liveUntil, setLiveUntil] = useState("");
  const [embedUrl, setEmbedUrl] = useState("");
  const [productId, setProductId] = useState("");
  const [rightsNote, setRightsNote] = useState("");

  async function load() {
    const res = await fetch("/api/admin/ugc");
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setMessage(body?.error || "Không tải được.");
      return;
    }
    setEnabled(Boolean(body.live?.enabled));
    setUrl(body.live?.url || "");
    setLabel(body.live?.label || "");
    setManualLive(Boolean(body.live?.manualLive));
    setMessage(`Đang có ${body.embeds?.length ?? 0} video.`);
  }

  async function saveLive(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/ugc", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        enabled,
        url,
        label,
        manualLive,
        liveUntil: liveUntil ? new Date(liveUntil).toISOString() : null,
      }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã lưu. Để trống URL thì khối biến mất." : body?.error || "Không lưu được.");
  }

  async function addEmbed(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/ugc", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ url: embedUrl, productId, rightsNote, posterUrl: "", status: "draft" }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã lưu nháp video." : body?.error || "Không lưu được.");
  }

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Video và livestream" description="Không có URL thì ẩn khối. Không tự bật đang live." />
      <AdminCard>
        <button type="button" className="text-sm underline" onClick={() => void load()}>Tải cấu hình</button>
        <form onSubmit={(event) => void saveLive(event)} className="mt-3 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Bật khối</label>
          <input className="w-full rounded border px-2 py-1" placeholder="URL https" value={url} onChange={(event) => setUrl(event.target.value)} />
          <input className="w-full rounded border px-2 py-1" placeholder="Nhãn" value={label} onChange={(event) => setLabel(event.target.value)} />
          <label className="flex items-center gap-2"><input type="checkbox" checked={manualLive} onChange={(event) => setManualLive(event.target.checked)} /> Đang live (bật tay)</label>
          <input className="w-full rounded border px-2 py-1" type="datetime-local" value={liveUntil} onChange={(event) => setLiveUntil(event.target.value)} />
          <AdminButton type="submit">Lưu</AdminButton>
        </form>
      </AdminCard>
      <AdminCard>
        <form onSubmit={(event) => void addEmbed(event)} className="space-y-2 text-sm">
          <input className="w-full rounded border px-2 py-1" placeholder="URL video" value={embedUrl} onChange={(event) => setEmbedUrl(event.target.value)} />
          <input className="w-full rounded border px-2 py-1" placeholder="Mã sản phẩm" value={productId} onChange={(event) => setProductId(event.target.value)} />
          <input className="w-full rounded border px-2 py-1" placeholder="Nguồn và quyền sử dụng" value={rightsNote} onChange={(event) => setRightsNote(event.target.value)} />
          <AdminButton type="submit">Lưu nháp</AdminButton>
        </form>
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
      </AdminCard>
    </div>
  );
}
