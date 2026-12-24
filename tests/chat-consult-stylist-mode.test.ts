// @vitest-environment happy-dom
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProfileProvider } from "@/components/cms/shop-profile-context";
import { ChatWidget } from "@/components/chat/chat-widget";
import { CHAT_STORAGE_KEY, STYLIST_INTRO_LINE, chatStoreSnapshot, parseChatStored, requestOpenChat, writeChatStore, type ChatStored } from "@/lib/chat/widget-ui";
import type { ShopProfile } from "@/lib/shop/profile";

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));

const profile: ShopProfile = {
  hotline: null, email: null, address: null, hours: null, zaloUrl: null, freeShipThreshold: null, fallbackFee: null,
  returnWindowDays: null, codEnabled: true, bankTransferEnabled: false, bankVisible: false, lowStockThreshold: null,
};

function click(element: Element) {
  element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("chip tư vấn khi đang ở chế độ phối đồ", () => {
  let root: Root;
  let host: HTMLDivElement;
  const calls: { body: { message?: string; stylist?: boolean } | null }[] = [];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    calls.length = 0;
    sessionStorage.clear();
    writeChatStore(null);
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ body: init?.body ? JSON.parse(String(init.body)) : null });
      return { ok: true, json: async () => ({ sessionId: "sess-1", text: "ok", intent: "answer", chips: [], cards: [] }) };
    }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    writeChatStore(null);
  });

  async function openInStylistMode(extraTurns: ChatStored["turns"]) {
    const Provider = ShopProfileProvider as (props: { value: ShopProfile }) => ReactElement;
    await act(async () => {
      root.render(createElement(Provider, { value: profile }, createElement(ChatWidget, { consultEnabled: true })));
    });
    await act(async () => {
      requestOpenChat({ kind: "stylist-intro" });
    });
    const current = parseChatStored(chatStoreSnapshot());
    await act(async () => {
      writeChatStore({ ...current, turns: [...extraTurns, ...current.turns] });
    });
  }

  function chipByLabel(label: string) {
    return [...document.querySelectorAll("button")].find((button) => button.textContent === label);
  }

  function stored() {
    return parseChatStored(sessionStorage.getItem(CHAT_STORAGE_KEY) || "");
  }

  it("sau intro phối đồ chip khởi đầu 'Tư vấn giúp mình' không còn hiện", async () => {
    await openInStylistMode([]);
    expect(stored().turns.some((turn) => turn.text === STYLIST_INTRO_LINE)).toBe(true);
    expect(chipByLabel("Tư vấn giúp mình")).toBeUndefined();
  });

  it("bấm chip của lượt tư vấn cũ khi cờ phối đồ đang bật thì gửi không kèm stylist và tắt cờ", async () => {
    await openInStylistMode([
      { role: "user", text: "Tư vấn giúp mình", at: "" },
      { role: "assistant", text: "Mặc vào dịp nào?", at: "", intent: "consult_ask", chips: ["Đi làm"] },
    ]);
    expect(stored().stylistPending).toBe(true);
    await act(async () => {
      click(chipByLabel("Đi làm")!);
    });
    expect(calls.at(-1)?.body?.message).toBe("Đi làm");
    expect(calls.at(-1)?.body?.stylist).toBeUndefined();
    expect(stored().stylistPending).toBe(false);
  });

  it("chip của lượt không phải tư vấn vẫn giữ cờ phối đồ", async () => {
    await openInStylistMode([
      { role: "assistant", text: "Gợi ý", at: "", intent: "answer", chips: ["Đi làm"] },
    ]);
    await act(async () => {
      click(chipByLabel("Đi làm")!);
    });
    expect(calls.at(-1)?.body?.stylist).toBe(true);
    expect(stored().stylistPending).toBe(true);
  });

  it("cờ phối đồ còn sót mà hội thoại trống: bấm 'Tư vấn giúp mình' không gửi stylist", async () => {
    const Provider = ShopProfileProvider as (props: { value: ShopProfile }) => ReactElement;
    await act(async () => {
      root.render(createElement(Provider, { value: profile }, createElement(ChatWidget, { consultEnabled: true })));
    });
    await act(async () => {
      writeChatStore({ sessionId: null, turns: [], opened: true, retry: null, startedAt: null, stylistPending: true });
    });
    await act(async () => {
      click([...document.querySelectorAll("[aria-label='Mở trợ lý']")][0] ?? document.body);
    });
    const chip = chipByLabel("Tư vấn giúp mình");
    expect(chip).toBeDefined();
    await act(async () => {
      click(chip!);
    });
    expect(calls.at(-1)?.body?.message).toBe("Tư vấn giúp mình");
    expect(calls.at(-1)?.body?.stylist).toBeUndefined();
    expect(stored().stylistPending).toBe(false);
  });
});
