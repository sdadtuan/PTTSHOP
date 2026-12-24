"use client";

import { useEffect, useState } from "react";
import { ADVISORY_GENDERS, FITS, MATERIAL_SUGGESTIONS, OCCASIONS, SEASONS, STYLES } from "@/lib/catalog/advisory";
import { AdminButton, useAdminToast } from "@/components/admin/ui";

type Row = {
  occasions: string[];
  styles: string[];
  fit: string | null;
  materials: string[];
  gender: string | null;
  seasons: string[];
  status: string;
  reviewedAt?: string | null;
};

const EMPTY: Row = {
  occasions: [],
  styles: [],
  fit: null,
  materials: [],
  gender: null,
  seasons: [],
  status: "draft",
};

function toggle(list: string[], value: string) {
  return list.includes(value) ? list.filter((item) => item !== value) : [...list, value];
}

export function AdvisoryFields({ productId }: { productId: string }) {
  const { toast } = useAdminToast();
  const [row, setRow] = useState<Row>(EMPTY);
  const [provider, setProvider] = useState("mock");
  const [cap, setCap] = useState<number | null>(null);
  const [material, setMaterial] = useState("");
  const [busy, setBusy] = useState("");

  async function load() {
    const res = await fetch(`/api/admin/products/attributes?productId=${encodeURIComponent(productId)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) return;
    if (data.attributes) {
      setRow({
        occasions: data.attributes.occasions || [],
        styles: data.attributes.styles || [],
        fit: data.attributes.fit,
        materials: data.attributes.materials || [],
        gender: data.attributes.gender,
        seasons: data.attributes.seasons || [],
        status: data.attributes.status || "draft",
        reviewedAt: data.attributes.reviewedAt,
      });
    }
    setProvider(data.provider || "mock");
    setCap(data.dailyCostCapUsdCents ?? null);
  }

  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (!cancelled) void load();
    });
    return () => {
      cancelled = true;
    };
    // productId is the only input; load closes over it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [productId]);

  async function saveDraft() {
    setBusy("save");
    const materials = [...row.materials];
    const extra = material.trim();
    if (extra && !materials.includes(extra)) materials.push(extra);
    const res = await fetch("/api/admin/products/attributes", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, ...row, materials }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      toast(data.error || "Không lưu được thuộc tính", "error");
      return;
    }
    setMaterial("");
    toast("Đã lưu nháp. Bấm Duyệt để trợ lý dùng các thuộc tính này.");
    await load();
  }

  async function act(action: "suggest" | "approve") {
    setBusy(action);
    const res = await fetch("/api/admin/products/attributes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ productId, action }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) {
      toast(data.error || "Không thực hiện được", "error");
      return;
    }
    toast(action === "suggest" ? "Đã điền nháp. Chưa duyệt." : "Đã duyệt. Trợ lý được dùng thuộc tính này.");
    await load();
  }

  return (
    <div data-testid="advisory-tab" className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-[var(--admin-text-muted)]">
          Trạng thái: <strong data-testid="advisory-status">{row.status === "approved" ? "Đã duyệt" : "Nháp"}</strong>
          . Trợ lý chỉ dùng bản đã duyệt. Nhà cung cấp: <span data-testid="advisory-provider">{provider}</span>
          . Trần chi phí ngày: {cap == null ? "không đặt" : `${cap} cent`}.
        </p>
        <div className="flex flex-wrap gap-2">
          <AdminButton type="button" variant="ghost" data-testid="advisory-suggest" disabled={busy !== ""} onClick={() => void act("suggest")}>
            AI đề xuất
          </AdminButton>
          <AdminButton type="button" variant="accent" data-testid="advisory-approve" disabled={busy !== ""} onClick={() => void act("approve")}>
            Duyệt
          </AdminButton>
        </div>
      </div>
      <CheckGroup title="Dịp" options={OCCASIONS} selected={row.occasions} onToggle={(value) => setRow((current) => ({ ...current, occasions: toggle(current.occasions, value) }))} />
      <CheckGroup title="Phong cách" options={STYLES} selected={row.styles} onToggle={(value) => setRow((current) => ({ ...current, styles: toggle(current.styles, value) }))} />
      <RadioGroup title="Form" name="advisory-fit" options={FITS} value={row.fit} onChange={(fit) => setRow((current) => ({ ...current, fit }))} />
      <RadioGroup title="Giới tính" name="advisory-gender" options={ADVISORY_GENDERS} value={row.gender} onChange={(gender) => setRow((current) => ({ ...current, gender }))} />
      <CheckGroup title="Mùa" options={SEASONS} selected={row.seasons} onToggle={(value) => setRow((current) => ({ ...current, seasons: toggle(current.seasons, value) }))} />
      <div>
        <p className="mb-1 text-sm font-medium">Chất liệu</p>
        <div className="flex flex-wrap gap-2">
          {row.materials.map((item) => (
            <button key={item} type="button" className="rounded-full border px-2 py-1 text-xs" onClick={() => setRow((current) => ({ ...current, materials: current.materials.filter((value) => value !== item) }))}>
              {item} ×
            </button>
          ))}
        </div>
        <input
          list="material-suggestions"
          value={material}
          onChange={(event) => setMaterial(event.target.value)}
          placeholder="Nhập chất liệu"
          className="mt-2 h-10 w-full max-w-sm rounded border border-[var(--admin-border)] px-3 text-sm"
          data-testid="advisory-material"
        />
        <datalist id="material-suggestions">
          {MATERIAL_SUGGESTIONS.map((item) => <option key={item} value={item} />)}
        </datalist>
      </div>
      <AdminButton type="button" data-testid="advisory-save" disabled={busy !== ""} onClick={() => void saveDraft()}>
        Lưu nháp
      </AdminButton>
    </div>
  );
}

function CheckGroup({ title, options, selected, onToggle }: { title: string; options: readonly { value: string; label: string }[]; selected: string[]; onToggle: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="inline-flex items-center gap-1 rounded-full border border-[var(--admin-border)] px-2 py-1 text-sm">
            <input type="checkbox" checked={selected.includes(option.value)} onChange={() => onToggle(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function RadioGroup({ title, name, options, value, onChange }: { title: string; name: string; options: readonly { value: string; label: string }[]; value: string | null; onChange: (value: string) => void }) {
  return (
    <fieldset>
      <legend className="mb-1 text-sm font-medium">{title}</legend>
      <div className="flex flex-wrap gap-2">
        {options.map((option) => (
          <label key={option.value} className="inline-flex items-center gap-1 rounded-full border border-[var(--admin-border)] px-2 py-1 text-sm">
            <input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} />
            {option.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}
