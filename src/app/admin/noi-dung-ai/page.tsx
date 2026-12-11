"use client";

import { FormEvent, useState } from "react";
import { AdminButton, AdminCard, AdminPageHeader } from "@/components/admin/ui";

export default function AiContentAdminPage() {
  const [message, setMessage] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [imageLabel, setImageLabel] = useState("ảnh dựng AI");
  const [productId, setProductId] = useState("");

  async function load() {
    const res = await fetch("/api/admin/ai-content");
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      setMessage(body?.error || "Không tải được.");
      return;
    }
    setEnabled(Boolean(body.settings?.enabled));
    setImageLabel(body.settings?.imageLabel || "ảnh dựng AI");
    setMessage(`Đang có ${body.artifacts?.length ?? 0} artifact.`);
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/ai-content", {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ enabled, imageLabel }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã lưu. Tắt mặc định khi kiểm xong." : body?.error || "Không lưu được.");
  }

  async function draft(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/ai-content", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ productId }),
    });
    const body = await res.json().catch(() => null);
    setMessage(res.ok ? "Đã tạo nháp. Không tự đăng mạng xã hội." : body?.error || "Không tạo được.");
  }

  return (
    <div className="space-y-4">
      <AdminPageHeader title="Nội dung AI" description="Tắt mặc định. Chỉ xuất bản khi có người duyệt." />
      <AdminCard>
        <button type="button" className="text-sm underline" onClick={() => void load()}>Tải cấu hình</button>
        <form onSubmit={(event) => void save(event)} className="mt-3 space-y-2 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} /> Bật hiển thị bản đã duyệt</label>
          <label className="block">Nhãn ảnh
            <input className="mt-1 w-full rounded border px-2 py-1" value={imageLabel} onChange={(event) => setImageLabel(event.target.value)} />
          </label>
          <AdminButton type="submit">Lưu</AdminButton>
        </form>
      </AdminCard>
      <AdminCard>
        <form onSubmit={(event) => void draft(event)} className="space-y-2 text-sm">
          <label className="block">Mã sản phẩm
            <input className="mt-1 w-full rounded border px-2 py-1" value={productId} onChange={(event) => setProductId(event.target.value)} />
          </label>
          <AdminButton type="submit">Tạo nháp</AdminButton>
        </form>
        {message ? <p className="mt-3 text-sm">{message}</p> : null}
      </AdminCard>
    </div>
  );
}
