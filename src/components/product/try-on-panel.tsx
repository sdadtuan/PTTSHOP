"use client";

import { useState } from "react";
import { useSession } from "next-auth/react";
import { useCart } from "@/components/cart/cart-context";

type Variant = { id: string; color: string; size: string; price: number; image: string };

export function TryOnPanel({
  productId,
  productName,
  slug,
  variants,
}: {
  productId: string;
  productName: string;
  slug: string;
  variants: Variant[];
}) {
  const { data } = useSession();
  const { addItem } = useCart();
  const [variantId, setVariantId] = useState(variants[0]?.id || "");
  const [consent, setConsent] = useState(false);
  const [copy, setCopy] = useState("");
  const [message, setMessage] = useState("");
  const [resultUrl, setResultUrl] = useState("");
  const [jobId, setJobId] = useState("");

  async function loadCopy() {
    const res = await fetch("/api/try-on");
    const body = await res.json().catch(() => null);
    if (body?.consent?.text) setCopy(body.consent.text);
  }

  async function submit(file: File) {
    setMessage("");
    if (!data?.user) {
      setMessage("Đăng nhập để thử đồ.");
      return;
    }
    if (!consent) {
      setMessage("Cần đồng ý trước khi tải ảnh.");
      return;
    }
    const form = new FormData();
    form.set("file", file);
    form.set("consent", "true");
    form.set("productId", productId);
    form.set("variantId", variantId);
    const res = await fetch("/api/try-on", { method: "POST", body: form });
    const body = await res.json().catch(() => null);
    if (!res.ok || body?.hidden) {
      setMessage(body?.error || "Không thử được lúc này.");
      return;
    }
    setResultUrl(body.resultUrl || "");
    setJobId(body.jobId || "");
    setMessage(body.disclaimer || "Ảnh minh họa.");
  }

  const variant = variants.find((item) => item.id === variantId) || variants[0];

  return (
    <section className="mt-8 rounded-lg border border-neutral-200 p-4" onFocus={loadCopy}>
      <h2 className="text-lg font-semibold">Thử đồ</h2>
      <p className="mt-2 text-sm text-neutral-600">{copy || "Đọc điều khoản ảnh trước khi tải lên."}</p>
      <label className="mt-3 block text-sm">
        Mẫu
        <select className="mt-1 w-full rounded border px-2 py-1" value={variantId} onChange={(event) => setVariantId(event.target.value)}>
          {variants.map((item) => (
            <option key={item.id} value={item.id}>{item.color} / {item.size}</option>
          ))}
        </select>
      </label>
      <label className="mt-3 flex items-start gap-2 text-sm">
        <input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />
        <span>Tôi đồng ý điều khoản ảnh. Ảnh không được dùng để train.</span>
      </label>
      <input
        className="mt-3 block text-sm"
        type="file"
        accept="image/jpeg,image/png,image/webp"
        onChange={(event) => {
          const file = event.target.files?.[0];
          if (file) void submit(file);
        }}
      />
      {message ? <p className="mt-3 text-sm">{message}</p> : null}
      {resultUrl ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={resultUrl} alt="Ảnh minh họa thử đồ" className="mt-3 max-h-80 rounded" />
      ) : null}
      {variant && resultUrl ? (
        <button
          type="button"
          className="mt-3 rounded bg-neutral-900 px-4 py-2 text-sm text-white"
          onClick={() =>
            void addItem({
              variantId: variant.id,
              productId,
              slug,
              name: productName,
              color: variant.color,
              size: variant.size,
              price: variant.price,
              image: variant.image,
              forSale: true,
            })
          }
        >
          Thêm đúng mẫu đang thử vào giỏ
        </button>
      ) : null}
      {jobId ? (
        <button
          type="button"
          className="mt-2 block text-sm underline"
          onClick={() => void fetch(`/api/try-on/${jobId}`, { method: "DELETE" }).then(() => setResultUrl(""))}
        >
          Xóa ảnh của tôi
        </button>
      ) : null}
    </section>
  );
}
