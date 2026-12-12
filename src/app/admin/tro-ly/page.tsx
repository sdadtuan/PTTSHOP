"use client";

import { FormEvent, useState } from "react";
import { AdminButton, AdminCard, AdminPageHeader, useAdminToast } from "@/components/admin/ui";

export default function ChatAdminPage() {
  const { toast } = useAdminToast();
  const [enabled, setEnabled] = useState(false);
  const [provider, setProvider] = useState<"" | "mock" | "openai" | "gemini" | "anthropic">("");
  const [sessionTokenBudget, setSessionTokenBudget] = useState("");
  const [dailyTokenBudget, setDailyTokenBudget] = useState("");
  const [dailyCostCapUsdCents, setDailyCostCapUsdCents] = useState("");
  const [stylistButtonEnabled, setStylistButtonEnabled] = useState(false);
  const [consultEnabled, setConsultEnabled] = useState(false);
  const [keys, setKeys] = useState({ openai: false, gemini: false, anthropic: false });

  async function load() {
    const res = await fetch("/api/admin/chat-settings");
    const data = await res.json();
    if (!res.ok) {
      toast("Không tải được cấu hình trợ lý");
      return;
    }
    setEnabled(data.enabled === true);
    setProvider(data.provider === "mock" || data.provider === "openai" || data.provider === "gemini" || data.provider === "anthropic" ? data.provider : "");
    setSessionTokenBudget(data.sessionTokenBudget == null ? "" : String(data.sessionTokenBudget));
    setDailyTokenBudget(data.dailyTokenBudget == null ? "" : String(data.dailyTokenBudget));
    setDailyCostCapUsdCents(data.dailyCostCapUsdCents == null ? "" : String(data.dailyCostCapUsdCents));
    setStylistButtonEnabled(data.stylistButtonEnabled === true);
    setConsultEnabled(data.consultEnabled === true);
    setKeys(data.keys || { openai: false, gemini: false, anthropic: false });
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const res = await fetch("/api/admin/chat-settings", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        enabled,
        provider,
        sessionTokenBudget: sessionTokenBudget.trim() ? Number(sessionTokenBudget) : null,
        dailyTokenBudget: dailyTokenBudget.trim() ? Number(dailyTokenBudget) : null,
        dailyCostCapUsdCents: dailyCostCapUsdCents.trim() ? Number(dailyCostCapUsdCents) : null,
        stylistButtonEnabled,
        consultEnabled,
      }),
    });
    if (!res.ok) {
      toast("Không lưu được");
      return;
    }
    toast("Đã lưu. Widget hiện khi bật mock, hoặc khi bật provider thật đã có key.");
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <AdminPageHeader title="Trợ lý" description="Mặc định tắt. Key và model chỉ đọc từ biến môi trường của server. Provider thật mà thiếu key thì widget ẩn." />
      <AdminCard className="space-y-3">
        <AdminButton type="button" onClick={() => void load()}>Tải cấu hình hiện tại</AdminButton>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={enabled} onChange={(event) => setEnabled(event.target.checked)} />
          Bật trợ lý
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={consultEnabled} onChange={(event) => setConsultEnabled(event.target.checked)} data-testid="consult-enabled" />
          Bật hỏi nhu cầu và gợi ý
        </label>
        <p className="text-xs text-neutral-500">Mặc định tắt. Khi tắt, trợ lý trả lời như hiện tại.</p>
        <label className="block text-sm">
          Provider
          <select
            value={provider}
            onChange={(event) => {
              const value = event.target.value;
              setProvider(value === "mock" || value === "openai" || value === "gemini" || value === "anthropic" ? value : "");
            }}
            className="mt-1 block rounded border border-neutral-200 px-2 py-1"
          >
            <option value="">Tắt (ẩn widget)</option>
            <option value="mock">Mock, không gọi LLM</option>
            <option value="openai">OpenAI</option>
            <option value="gemini">Gemini</option>
            <option value="anthropic">Anthropic</option>
          </select>
        </label>
        <p className="text-xs text-neutral-500">
          OpenAI {keys.openai ? "đã có OPENAI_API_KEY" : "chưa có OPENAI_API_KEY"}. Gemini {keys.gemini ? "đã có GEMINI_API_KEY" : "chưa có GEMINI_API_KEY"}. Anthropic {keys.anthropic ? "đã có ANTHROPIC_API_KEY" : "chưa có ANTHROPIC_API_KEY"}. Model đọc từ CHAT_LLM_MODEL, trống thì dùng gpt-6-luna.
        </p>
        <label className="block text-sm">
          Trần token mỗi phiên
          <input value={sessionTokenBudget} onChange={(event) => setSessionTokenBudget(event.target.value)} placeholder="Trống = trần an toàn" className="mt-1 block rounded border border-neutral-200 px-2 py-1" />
        </label>
        <label className="block text-sm">
          Trần token mỗi ngày
          <input value={dailyTokenBudget} onChange={(event) => setDailyTokenBudget(event.target.value)} placeholder="Trống = trần an toàn" className="mt-1 block rounded border border-neutral-200 px-2 py-1" />
        </label>
        <label className="block text-sm">
          Trần chi phí mỗi ngày (cent USD)
          <input value={dailyCostCapUsdCents} onChange={(event) => setDailyCostCapUsdCents(event.target.value)} placeholder="Trống = chỉ dùng trần token" className="mt-1 block rounded border border-neutral-200 px-2 py-1" />
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={stylistButtonEnabled} onChange={(event) => setStylistButtonEnabled(event.target.checked)} />
          Hiện nút &quot;Phối đồ cho bạn&quot; trên trang chủ
        </label>
        <p className="text-xs text-neutral-500">Nút chỉ hiện khi trợ lý đang hiện (đã bật và có key, hoặc mock).</p>
        <AdminButton type="submit">Lưu</AdminButton>
      </AdminCard>
    </form>
  );
}
