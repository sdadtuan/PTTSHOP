// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProfileProvider } from "@/components/cms/shop-profile-context";
import { ChatWidget } from "@/components/chat/chat-widget";
import { StylistButton } from "@/components/chat/stylist-button";
import { answerChat } from "@/lib/chat/answer";
import { stylistButtonField, stylistButtonPatch } from "@/lib/chat/stylist-settings";
import { CHAT_GREETING, CHAT_PANEL_EVENT, STYLIST_BUTTON_LABEL, STYLIST_INTRO_LINE, parseChatStored, requestOpenChat, showStylistButton, writeChatStore } from "@/lib/chat/widget-ui";
import type { ShopProfile } from "@/lib/shop/profile";

const nav = vi.hoisted(() => ({ pathname: "/" }));
vi.mock("next/navigation", () => ({
  usePathname: () => nav.pathname,
}));

const profile: ShopProfile = {
  hotline: null,
  email: null,
  address: null,
  hours: null,
  zaloUrl: null,
  freeShipThreshold: null,
  fallbackFee: null,
  returnWindowDays: null,
  codEnabled: true,
  bankTransferEnabled: false,
  bankVisible: false,
  lowStockThreshold: null,
};

function click(element: Element) {
  element.dispatchEvent(new MouseEvent("click", { bubbles: true }));
}

describe("nút Phối đồ cho bạn", () => {
  let root: Root;
  let host: HTMLDivElement;
  const calls: { body: { message?: string } | null }[] = [];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    nav.pathname = "/";
    calls.length = 0;
    writeChatStore(null);
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      calls.push({ body: init?.body ? JSON.parse(String(init.body)) : null });
      return { ok: true, json: async () => ({ sessionId: "sess-1", text: "Có thể phối với áo thử.", citations: [] }) };
    }));
    vi.spyOn(window, "dispatchEvent");
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
    writeChatStore(null);
  });

  async function render() {
    const Provider = ShopProfileProvider as (props: { value: ShopProfile }) => ReactElement;
    await act(async () => {
      root.render(createElement(Provider, { value: profile }, createElement(StylistButton), createElement(ChatWidget)));
    });
  }

  it("nhãn, aria và vòng focus đúng câu", async () => {
    await render();
    const button = document.querySelector("[data-testid='stylist-button']") as HTMLButtonElement;
    expect(button.tagName).toBe("BUTTON");
    expect(button.type).toBe("button");
    expect(button.textContent).toBe(STYLIST_BUTTON_LABEL);
    expect(button.getAttribute("aria-label")).toBe("Phối đồ cho bạn");
    expect(button.className).toContain("ring");
    expect(STYLIST_BUTTON_LABEL).toBe("Phối đồ cho bạn");
  });

  it("chỉ hiện trên trang chủ", async () => {
    await render();
    expect(document.querySelector("[data-testid='stylist-button']")).not.toBeNull();
    for (const pathname of ["/san-pham", "/san-pham/ao-hoodie-essential", "/lookbook", "/demo-v2", "/gio-hang", "/admin/tro-ly"]) {
      nav.pathname = pathname;
      await render();
      expect(document.querySelector("[data-testid='stylist-button']")).toBeNull();
    }
  });

  it("nằm dưới phải, không đè chat trái hay social giữa màn", async () => {
    await render();
    const button = document.querySelector("[data-testid='stylist-button']") as HTMLButtonElement;
    expect(button.className).toContain("right-");
    expect(button.className).toContain("bottom-");
    expect(button.className).toContain("z-30");
    expect(button.className).not.toContain("left-");
    expect(button.className).not.toContain("top-1/2");
    expect(button.className).not.toContain("animate-");
    expect(button.className).not.toContain("hover:scale");
    const social = readFileSync("src/components/layout/floating-social.tsx", "utf8");
    expect(social).toContain("top-1/2");
    expect(social).toContain("lg:flex");
    expect(social).toContain("right-");
    const widget = readFileSync("src/components/chat/chat-widget.tsx", "utf8");
    expect(widget).toContain("left-3");
  });

  it("bấm mở panel và hiện một lượt trợ lý, không gửi tin khách", async () => {
    writeChatStore({
      sessionId: null,
      turns: [{ role: "user", text: "Giá áo", at: "2026-12-07T00:00:00.000Z" }],
      opened: false,
      retry: null,
      startedAt: null,
    });
    await render();
    click(document.querySelector("[data-testid='stylist-button']")!);
    await act(async () => {});
    expect(document.querySelector("[role='dialog']")).not.toBeNull();
    expect(document.querySelector("[data-testid='chat-greeting']")?.textContent).toBe(CHAT_GREETING);
    expect(calls).toHaveLength(0);
    expect(document.body.textContent).toContain("Giá áo");
    expect(document.body.textContent).toContain(STYLIST_INTRO_LINE);
    const stored = parseChatStored(sessionStorage.getItem("ptt-chat-session") || "");
    const intros = stored.turns.filter((turn) => turn.role === "assistant" && turn.text === STYLIST_INTRO_LINE);
    expect(intros).toHaveLength(1);
    expect(stored.turns.some((turn) => turn.role === "user" && turn.text === STYLIST_BUTTON_LABEL)).toBe(false);
    expect(stored.stylistPending).toBe(true);
    click(document.querySelector("[data-testid='stylist-button']")!);
    await act(async () => {});
    const again = parseChatStored(sessionStorage.getItem("ptt-chat-session") || "");
    expect(again.turns.filter((turn) => turn.text === STYLIST_INTRO_LINE)).toHaveLength(1);
    expect(calls).toHaveLength(0);
  });

  it("requestOpenChat phát sự kiện intro, không đụng sessionStorage", () => {
    const spy = vi.spyOn(window, "dispatchEvent");
    requestOpenChat({ kind: "stylist-intro" });
    const event = spy.mock.calls.at(-1)?.[0] as CustomEvent;
    expect(event.type).toBe("ptt-chat-open");
    expect(event.detail).toEqual({ kind: "stylist-intro" });
    expect(sessionStorage.getItem("ptt-chat-session")).toBeNull();
  });

  it("cờ tắt hoặc chat ẩn thì nút ẩn", () => {
    expect(showStylistButton({ chatVisible: true, stylistButtonEnabled: true })).toBe(true);
    expect(showStylistButton({ chatVisible: true, stylistButtonEnabled: false })).toBe(false);
    expect(showStylistButton({ chatVisible: false, stylistButtonEnabled: true })).toBe(false);
    expect(showStylistButton({ chatVisible: false, stylistButtonEnabled: false })).toBe(false);
  });

  it("thiếu field thì giữ nguyên, giá trị không phải boolean thì schema từ chối", () => {
    expect(stylistButtonPatch(undefined)).toEqual({});
    expect(stylistButtonPatch(true)).toEqual({ stylistButtonEnabled: true });
    expect(stylistButtonPatch(false)).toEqual({ stylistButtonEnabled: false });
    expect(stylistButtonField.safeParse(undefined).success).toBe(true);
    expect(stylistButtonField.safeParse("yes").success).toBe(false);
    const route = readFileSync("src/app/api/admin/chat-settings/route.ts", "utf8");
    expect(route).toContain("stylistButtonPatch(body.stylistButtonEnabled)");
    const ui = readFileSync("src/lib/chat/widget-ui.ts", "utf8");
    expect(ui).not.toContain("function stylistButtonFromBody");
    const schema = readFileSync("prisma/schema.prisma", "utf8");
    expect(schema).toMatch(/stylistButtonEnabled\s+Boolean\s+@default\(false\)/);
    const sql = readFileSync("prisma/migrations/20261207160000_stylist_button/migration.sql", "utf8");
    expect(sql).toContain('ADD COLUMN "stylistButtonEnabled" BOOLEAN NOT NULL DEFAULT false');
  });

  it("cờ stylist đi vào suggest_outfit, tra đơn và gặp nhân viên giữ nhánh cũ", () => {
    const catalog = {
      products: [],
      orders: [],
      profile: { hotline: null, email: null, address: null, hours: null, zaloUrl: null, freeShipThreshold: null, returnWindowDays: null },
    };
    expect(answerChat({ message: "đi làm, 500k", stylist: true, catalog }).tool).toBe("suggest_outfit");
    expect(answerChat({ message: "đi làm, 500k", catalog }).tool).not.toBe("suggest_outfit");
    expect(answerChat({ message: "Tra đơn PTT1 số 0901234567", stylist: true, catalog }).tool).toBe("lookup_order");
    expect(answerChat({ message: "Cho mình gặp nhân viên", stylist: true, catalog }).intent).toBe("handoff");
  });

  it("màn hẹp khi panel mở thì nút ẩn, đóng thì hiện lại", async () => {
    vi.stubGlobal("matchMedia", (query: string) => ({
      matches: query.includes("max-width"),
      media: query,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      dispatchEvent: () => false,
    }));
    await render();
    expect(document.querySelector("[data-testid='stylist-button']")).not.toBeNull();
    await act(async () => {
      window.dispatchEvent(new CustomEvent(CHAT_PANEL_EVENT, { detail: { open: true } }));
    });
    expect(document.querySelector("[data-testid='stylist-button']")).toBeNull();
    await act(async () => {
      window.dispatchEvent(new CustomEvent(CHAT_PANEL_EVENT, { detail: { open: false } }));
    });
    expect(document.querySelector("[data-testid='stylist-button']")).not.toBeNull();
  });
});
