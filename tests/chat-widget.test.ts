// @vitest-environment happy-dom
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProfileProvider } from "@/components/cms/shop-profile-context";
import { ChatWidget } from "@/components/chat/chat-widget";
import { CHAT_GREETING, CHAT_STORAGE_KEY, ORDER_DRAFT, SIZE_CHIP_MESSAGE, STAFF_CHIP_MESSAGE, priceChipMessage, splitChatText, writeChatStore } from "@/lib/chat/widget-ui";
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

describe("hộp thoại trợ lý", () => {
  let root: Root;
  let host: HTMLDivElement;
  const calls: { url: string; method: string; body: { message?: string; sessionId?: string; contextProductSlug?: string } | null }[] = [];

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    nav.pathname = "/";
    calls.length = 0;
    writeChatStore(null);
    sessionStorage.clear();
    host = document.createElement("div");
    document.body.appendChild(host);
    root = createRoot(host);
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
      const body = init?.body ? JSON.parse(String(init.body)) : null;
      calls.push({ url: String(url), method: init?.method || "GET", body });
      if (init?.method === "DELETE") return { ok: true, json: async () => ({ deleted: true }) };
      return { ok: true, json: async () => ({ sessionId: "sess-1", text: "Xem /lien-he hoặc https://zalo.me/ptt. Không mở http://evil.test.", citations: [] }) };
    }));
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    host.remove();
    vi.unstubAllGlobals();
    writeChatStore(null);
  });

  async function render(zaloUrl: string | null = null) {
    const Provider = ShopProfileProvider as (props: { value: ShopProfile }) => ReactElement;
    await act(async () => {
      root.render(createElement(Provider, { value: { ...profile, zaloUrl } }, createElement(ChatWidget)));
    });
  }

  it("tách link https và đường dẫn nội bộ", () => {
    const parts = splitChatText("Xem /lien-he và https://zalo.me/ptt. Bỏ http://evil.test và javascript:alert(1).");
    const links = parts.filter((part) => part.kind === "link").map((part) => part.href);
    expect(links).toEqual(["/lien-he", "https://zalo.me/ptt"]);
  });

  it("hiện tin chào và chip gửi đúng câu", async () => {
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    expect(document.querySelector("[data-testid='chat-greeting']")?.textContent).toBe(CHAT_GREETING);
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Hỏi giá")!);
    await act(async () => {});
    expect(calls[0]?.body?.message).toBe(priceChipMessage(false));
    expect(calls[0]?.body?.contextProductSlug).toBeUndefined();
    const links = [...document.querySelectorAll("a")].map((anchor) => ({
      href: anchor.getAttribute("href"),
      target: anchor.getAttribute("target"),
      rel: anchor.getAttribute("rel"),
    }));
    expect(links).toEqual([
      { href: "/lien-he", target: null, rel: null },
      { href: "https://zalo.me/ptt", target: "_blank", rel: "noopener noreferrer" },
    ]);
  });

  it("trên PDP chip hỏi giá gửi kèm slug", async () => {
    nav.pathname = "/san-pham/ao-hoodie-essential";
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Hỏi giá")!);
    await act(async () => {});
    expect(calls[0]?.body?.message).toBe("Giá bao nhiêu?");
    expect(calls[0]?.body?.contextProductSlug).toBe("ao-hoodie-essential");
    expect(SIZE_CHIP_MESSAGE).toBe("Tư vấn size");
    expect(STAFF_CHIP_MESSAGE).toBe("Cho mình gặp nhân viên");
  });

  it("tra đơn chỉ điền ô nhập", async () => {
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Tra đơn")!);
    await act(async () => {});
    expect(calls).toHaveLength(0);
    expect((document.querySelector("textarea") as HTMLTextAreaElement).value).toBe(ORDER_DRAFT);
  });

  it("Enter gửi và Shift+Enter không gửi", async () => {
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    const field = document.querySelector("textarea") as HTMLTextAreaElement;
    const proto = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
    await act(async () => {
      proto?.set?.call(field, "Giá áo");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true }));
    });
    expect(calls).toHaveLength(0);
    await act(async () => {
      field.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true }));
    });
    expect(calls[0]?.body?.message).toBe("Giá áo");
  });

  it("429 hiện bong bóng lỗi và thử lại", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({ ok: false, status: 429, json: async () => ({ error: "Hôm nay trợ lý đã hết lượt." }) })));
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Gặp nhân viên")!);
    await act(async () => {});
    expect(document.body.textContent).toContain("Hôm nay trợ lý đã hết lượt.");
    expect([...document.querySelectorAll("button")].some((button) => button.textContent === "Thử lại")).toBe(true);
  });

  it("xóa hội thoại gọi DELETE và xóa sessionStorage", async () => {
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Gặp nhân viên")!);
    await act(async () => {});
    expect(sessionStorage.getItem(CHAT_STORAGE_KEY)).toContain("sess-1");
    click(document.querySelector("[aria-label='Tùy chọn hội thoại']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Xóa hội thoại")!);
    await act(async () => {});
    expect(sessionStorage.getItem(CHAT_STORAGE_KEY)).toBeNull();
    expect(document.querySelector("[data-testid='chat-greeting']")?.textContent).toBe(CHAT_GREETING);
    expect(calls.some((call) => call.method === "DELETE" && call.body?.sessionId === "sess-1")).toBe(true);
  });

  it("trang admin không hiện widget", async () => {
    nav.pathname = "/admin/tro-ly";
    await render("https://zalo.me/ptt");
    expect(document.querySelector("[data-testid='chat-widget']")).toBeNull();
  });
});
