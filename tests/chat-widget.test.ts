// @vitest-environment happy-dom
import { createElement, act, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ShopProfileProvider } from "@/components/cms/shop-profile-context";
import { ChatWidget } from "@/components/chat/chat-widget";
import { CHAT_GREETING, CHAT_STORAGE_KEY, ORDER_DRAFT, SIZE_CHIP_MESSAGE, SIZE_LEFT_MESSAGE, STAFF_CHIP_MESSAGE, handoffLine, priceChipMessage, splitChatText, writeChatStore } from "@/lib/chat/widget-ui";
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

  async function render(zaloUrl: string | null = null, consultEnabled = false) {
    const Provider = ShopProfileProvider as (props: { value: ShopProfile }) => ReactElement;
    await act(async () => {
      root.render(createElement(Provider, { value: { ...profile, zaloUrl } }, createElement(ChatWidget, { consultEnabled })));
    });
  }

  it("tách link https và đường dẫn nội bộ", () => {
    const parts = splitChatText("Xem /lien-he và https://zalo.me/ptt. Bỏ http://evil.test và javascript:alert(1).");
    const links = parts.filter((part) => part.kind === "link");
    expect(links).toEqual([
      { kind: "link", href: "/lien-he", text: "Liên hệ" },
      { kind: "link", href: "https://zalo.me/ptt", text: "zalo.me" },
    ]);
    expect(splitChatText("Xem /san-pham/ao-hoodie-essential").find((part) => part.kind === "link")).toMatchObject({ text: "Sản phẩm" });
    const noZalo = handoffLine(false);
    expect(noZalo).not.toContain("/lien-he");
    expect(noZalo).not.toMatch(/https?:/);
    const withZalo = handoffLine(true);
    expect(withZalo).not.toContain("https://");
    expect(withZalo).toContain("Zalo");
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
      text: anchor.textContent,
      target: anchor.getAttribute("target"),
      rel: anchor.getAttribute("rel"),
    }));
    expect(links).toEqual([
      { href: "/lien-he", text: "Liên hệ", target: null, rel: null },
      { href: "https://zalo.me/ptt", text: "zalo.me", target: "_blank", rel: "noopener noreferrer" },
    ]);
    expect(document.body.textContent).not.toContain("https://zalo.me/ptt");
  });

  it("trên PDP đổi chip và gửi kèm slug", async () => {
    nav.pathname = "/san-pham/ao-hoodie-essential";
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    const labels = [...document.querySelectorAll("button")].map((button) => button.textContent);
    expect(labels).toContain("Giá áo này");
    expect(labels).toContain(SIZE_LEFT_MESSAGE);
    expect(labels).toContain("Tư vấn size");
    expect(labels).toContain("Gặp nhân viên");
    expect(labels).not.toContain("Hỏi giá");
    expect(labels).not.toContain("Tra đơn");
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Giá áo này")!);
    await act(async () => {});
    expect(calls[0]?.body?.message).toBe(priceChipMessage(true));
    expect(calls[0]?.body?.contextProductSlug).toBe("ao-hoodie-essential");
    expect(SIZE_CHIP_MESSAGE).toBe("Tư vấn size");
    expect(STAFF_CHIP_MESSAGE).toBe("Cho mình gặp nhân viên");
  });

  it("khi mở thì nút tròn thành nút đóng", async () => {
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    const launcher = document.querySelector("[data-testid='chat-widget'] button");
    expect(launcher?.getAttribute("aria-label")).toBe("Đóng trợ lý");
    expect(launcher?.className).toContain("accent-ink");
    expect(document.querySelector("[aria-label='Mở trợ lý']")).toBeNull();
    click(launcher!);
    await act(async () => {});
    expect(document.querySelector("[role=dialog]")).toBeNull();
    expect(document.querySelector("[aria-label='Mở trợ lý']")).toBeTruthy();
  });

  it("câu gặp nhân viên có nút, không in đường dẫn", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ sessionId: "sess-1", text: "PTT Shop chưa có liên kết Zalo. Bạn để lại lời nhắn tại form liên hệ /lien-he.", intent: "handoff", citations: [] }),
    })));
    await render();
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Gặp nhân viên")!);
    await act(async () => {});
    expect(document.body.textContent).not.toContain("/lien-he");
    expect(document.body.textContent).not.toMatch(/https?:/);
    const contact = [...document.querySelectorAll("a")].find((anchor) => anchor.textContent === "Trang liên hệ");
    expect(contact?.getAttribute("href")).toBe("/lien-he");
    expect([...document.querySelectorAll("a")].some((anchor) => anchor.textContent === "Nhắn Zalo")).toBe(false);
  });

  it("có zaloUrl thì câu gặp nhân viên có nút Nhắn Zalo", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ sessionId: "sess-2", text: "Bạn có thể nhắn Zalo tại https://zalo.me/ptt.", intent: "handoff", citations: [] }),
    })));
    await render("https://zalo.me/ptt");
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Gặp nhân viên")!);
    await act(async () => {});
    const zalo = [...document.querySelectorAll("a")].find((anchor) => anchor.textContent === "Nhắn Zalo");
    expect(zalo?.getAttribute("href")).toBe("https://zalo.me/ptt");
    expect(zalo?.getAttribute("target")).toBe("_blank");
    expect(zalo?.getAttribute("rel")).toBe("noopener noreferrer");
    expect(document.body.textContent).not.toContain("https://zalo.me/ptt");
    expect([...document.querySelectorAll("a")].some((anchor) => anchor.textContent === "Trang liên hệ")).toBe(true);
  });

  it("câu thiếu bảng size hiện nguyên văn, nút Zalo không thay câu", async () => {
    const sentence = "Chưa có bảng size, bạn nhắn Zalo để được tư vấn, mình không đoán số đo.";
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ sessionId: "sess-size", text: sentence, intent: "size_no_chart", citations: [] }),
    })));
    await render("https://zalo.me/ptt");
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Tư vấn size")!);
    await act(async () => {});
    expect(document.body.textContent).toContain(sentence);
    expect(document.body.textContent).not.toContain(handoffLine(true));
    const zalo = [...document.querySelectorAll("a")].find((anchor) => anchor.textContent === "Nhắn Zalo");
    expect(zalo?.getAttribute("href")).toBe("https://zalo.me/ptt");
    expect([...document.querySelectorAll("a")].some((anchor) => anchor.textContent === "Trang liên hệ")).toBe(false);
  });

  it("câu giá có chữ nhắn Zalo không bị đổi khi intent là answer", async () => {
    const sentence = "Áo Hoodie Essential Form Rộng có giá 599.000đ. Bạn nhắn Zalo nếu cần hỏi thêm.";
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({ sessionId: "sess-price", text: sentence, intent: "answer", citations: [] }),
    })));
    await render("https://zalo.me/ptt");
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Hỏi giá")!);
    await act(async () => {});
    expect(document.body.textContent).toContain(sentence);
    expect(document.body.textContent).not.toContain(handoffLine(true));
    expect([...document.querySelectorAll("a")].some((anchor) => anchor.textContent === "Nhắn Zalo")).toBe(false);
  });

  it("thẻ gợi ý và chip lấy từ dữ liệu có cấu trúc", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true,
      json: async () => ({
        sessionId: "sess-card",
        text: "Mình thấy 1 mẫu đang bán khớp nhu cầu.",
        intent: "consult_recommend",
        chips: ["Đắt quá"],
        cards: [{
          slug: "ao-thun-di-choi",
          name: "Áo thun đi chơi",
          price: 250000,
          imageUrl: null,
          sizes: ["M"],
          href: "/san-pham/ao-thun-di-choi",
          reason: "đi chơi, basic, Cotton",
        }],
        citations: [],
      }),
    })));
    await render(null, true);
    click(document.querySelector("[aria-label='Mở trợ lý']")!);
    await act(async () => {});
    click([...document.querySelectorAll("button")].find((button) => button.textContent === "Tư vấn giúp mình")!);
    await act(async () => {});
    expect(document.body.textContent).toContain("Áo thun đi chơi");
    expect(document.body.textContent?.replace(/\D/g, "")).toContain("250000");
    expect(document.body.textContent).toContain("Còn size M");
    expect(document.body.textContent).toContain("đi chơi, basic, Cotton");
    expect(document.querySelector("a[href='/san-pham/ao-thun-di-choi']")).toBeTruthy();
    expect([...document.querySelectorAll("button")].some((button) => button.textContent === "Đắt quá")).toBe(true);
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
