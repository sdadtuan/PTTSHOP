export const CHAT_STORAGE_KEY = "ptt-chat-session";

export const CHAT_GREETING = "Chào bạn, mình là trợ lý PTT Shop. Mình trả lời về giá, còn hàng, size và đơn hàng.";

export const ORDER_DRAFT = "Tra đơn PTT... số điện thoại 0...";

export const CHAT_LIMIT = 500;

export type ChatRole = "user" | "assistant" | "error";

export type ChatIntent = "handoff" | "size_no_chart" | "answer" | "consult_ask" | "consult_recommend" | "consult_none" | "consult_price";

export type ChatCard = {
  slug: string;
  name: string;
  price: number;
  imageUrl: string | null;
  sizes: string[];
  href: string;
  reason: string;
};

export type ChatTurn = { role: ChatRole; text: string; at: string; intent?: ChatIntent; chips?: string[]; cards?: ChatCard[] };

export type ChatStored = {
  sessionId: string | null;
  turns: ChatTurn[];
  opened: boolean;
  retry: string | null;
  startedAt: string | null;
  stylistPending?: boolean;
};

export const EMPTY_CHAT: ChatStored = {
  sessionId: null,
  turns: [],
  opened: false,
  retry: null,
  startedAt: null,
};

export type ChatPiece = { kind: "text"; text: string } | { kind: "link"; href: string; text: string };

const PAGE_LABELS: Record<string, string> = {
  "/": "Trang chủ",
  "/bo-suu-tap": "Bộ sưu tập",
  "/san-pham": "Sản phẩm",
  "/danh-gia": "Đánh Giá",
  "/ve-chung-toi": "Về chúng tôi",
  "/lien-he": "Liên hệ",
  "/tai-khoan": "Tài khoản",
  "/yeu-thich": "Yêu thích",
  "/tra-cuu-don": "Tra cứu đơn hàng",
  "/gio-hang": "Giỏ hàng",
  "/thanh-toan": "Thanh toán",
  "/tin-tuc": "Tin tức",
  "/tuyen-dung": "Tuyển dụng",
  "/lookbook": "Lookbook",
  "/phong-cach": "Phong cách",
  "/huong-dan-chon-size": "Chọn size",
  "/khieu-nai": "Khiếu nại",
  "/ho-tro/mua-hang": "Hướng dẫn mua hàng",
  "/ho-tro/doi-tra": "Chính sách đổi trả",
  "/ho-tro/van-chuyen": "Chính sách vận chuyển",
  "/ho-tro/thanh-toan": "Phương thức thanh toán",
  "/ho-tro/cau-hoi": "Câu hỏi thường gặp",
  "/chinh-sach/dieu-khoan": "Điều khoản sử dụng",
  "/chinh-sach/bao-mat": "Chính sách bảo mật",
  "/chinh-sach/cookie": "Chính sách cookie",
};

/** Tên trang cho đường dẫn nội bộ, tên miền cho https. */
export function chatLinkLabel(href: string) {
  if (href.startsWith("https://")) {
    try {
      return new URL(href).hostname.replace(/^www\./, "");
    } catch {
      return "liên kết";
    }
  }
  const path = href.split(/[?#]/)[0].replace(/\/+$/, "") || "/";
  if (PAGE_LABELS[path]) return PAGE_LABELS[path];
  const parts = path.split("/").filter(Boolean);
  for (let length = parts.length - 1; length >= 1; length -= 1) {
    const parent = `/${parts.slice(0, length).join("/")}`;
    if (PAGE_LABELS[parent]) return PAGE_LABELS[parent];
  }
  return "Trang";
}

export function readChatIntent(value: unknown): ChatIntent {
  if (
    value === "handoff"
    || value === "size_no_chart"
    || value === "answer"
    || value === "consult_ask"
    || value === "consult_recommend"
    || value === "consult_none"
    || value === "consult_price"
  ) return value;
  return "answer";
}

export function readChatChips(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0).slice(0, 8);
}

export function readChatCards(value: unknown): ChatCard[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((item) => {
    if (!item || typeof item !== "object") return [];
    const card = item as Partial<ChatCard>;
    if (typeof card.name !== "string" || typeof card.href !== "string" || typeof card.price !== "number") return [];
    if (!card.href.startsWith("/san-pham/")) return [];
    return [{
      slug: typeof card.slug === "string" ? card.slug : "",
      name: card.name,
      price: card.price,
      imageUrl: typeof card.imageUrl === "string" ? card.imageUrl : null,
      sizes: Array.isArray(card.sizes) ? card.sizes.filter((size): size is string => typeof size === "string") : [],
      href: card.href,
      reason: typeof card.reason === "string" ? card.reason : "",
    }];
  }).slice(0, 3);
}

/** Câu nút gặp nhân viên. Không đọc nội dung câu API. */
export function handoffLine(hasZalo: boolean) {
  if (hasZalo) return "Bạn có thể nhắn Zalo hoặc để lại lời nhắn tại trang liên hệ.";
  return "PTT Shop chưa có liên kết Zalo. Bạn để lại lời nhắn tại trang liên hệ.";
}

const LINK = /(https:\/\/[^\s<>"']+|(?<![:/])\/(?!\/)[A-Za-z0-9][A-Za-z0-9/_-]*)/g;

/** Chỉ https:// và đường dẫn nội bộ bắt đầu bằng một dấu /. */
export function splitChatText(value: string): ChatPiece[] {
  const parts: ChatPiece[] = [];
  let last = 0;
  for (const match of value.matchAll(LINK)) {
    const raw = match[0];
    const start = match.index ?? 0;
    const href = raw.replace(/[.,!?;:)]+$/g, "");
    if (!href.startsWith("https://") && !(href.startsWith("/") && !href.startsWith("//") && href.length > 1)) continue;
    if (start > last) parts.push({ kind: "text", text: value.slice(last, start) });
    parts.push({ kind: "link", href, text: chatLinkLabel(href) });
    last = start + href.length;
  }
  if (last < value.length) parts.push({ kind: "text", text: value.slice(last) });
  return parts;
}

export function priceChipMessage(onProduct: boolean) {
  return onProduct ? "Giá áo này" : "Cho mình hỏi giá";
}

export const SIZE_LEFT_MESSAGE = "Còn size nào?";
export const SIZE_CHIP_MESSAGE = "Tư vấn size";
export const STAFF_CHIP_MESSAGE = "Cho mình gặp nhân viên";

export function formatChatTime(iso: string) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" });
}

export function parseChatStored(raw: string): ChatStored {
  if (!raw) return EMPTY_CHAT;
  try {
    const parsed = JSON.parse(raw) as Partial<ChatStored>;
    const turns = Array.isArray(parsed.turns)
      ? parsed.turns.filter((item): item is ChatTurn => {
          if (!item || typeof item !== "object") return false;
          const turn = item as ChatTurn;
          return (turn.role === "user" || turn.role === "assistant" || turn.role === "error") && typeof turn.text === "string";
        }).map((turn) => ({
          role: turn.role,
          text: turn.text.slice(0, CHAT_LIMIT),
          at: typeof turn.at === "string" ? turn.at : "",
          ...(turn.role === "assistant" ? {
            intent: readChatIntent((turn as ChatTurn).intent),
            chips: readChatChips((turn as ChatTurn).chips),
            cards: readChatCards((turn as ChatTurn).cards),
          } : {}),
        }))
      : [];
    return {
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : null,
      turns,
      opened: parsed.opened === true,
      retry: typeof parsed.retry === "string" ? parsed.retry : null,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : null,
      stylistPending: parsed.stylistPending === true,
    };
  } catch {
    return EMPTY_CHAT;
  }
}

const listeners = new Set<() => void>();
let cached = "";

function readRaw() {
  try {
    return sessionStorage.getItem(CHAT_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

function emit() {
  cached = readRaw();
  for (const listener of listeners) listener();
}

export function chatStoreSubscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function chatStoreSnapshot() {
  const next = readRaw();
  if (next !== cached) cached = next;
  return cached;
}

export function chatStoreServerSnapshot() {
  return "";
}

export const STYLIST_BUTTON_LABEL = "Phối đồ cho bạn";

export const STYLIST_INTRO_LINE = "Bạn Cần Tư Vấn Phối Đồ Như Thế Nào?";

export const CHAT_OPEN_EVENT = "ptt-chat-open";

export const CHAT_PANEL_EVENT = "ptt-chat-panel";

export type ChatOpenDetail = { kind?: "stylist-intro" };

/** Mở panel chat. Không đọc hay ghi trường `opened` trong sessionStorage. */
export function requestOpenChat(detail?: ChatOpenDetail) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent<ChatOpenDetail>(CHAT_OPEN_EVENT, { detail }));
}

export function notifyChatPanel(open: boolean) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new CustomEvent(CHAT_PANEL_EVENT, { detail: { open } }));
}

/** Nút chỉ hiện khi trợ lý đang hiện và cờ admin bật. */
export function showStylistButton(input: { chatVisible: boolean; stylistButtonEnabled: boolean }) {
  return input.chatVisible === true && input.stylistButtonEnabled === true;
}

export function writeChatStore(value: ChatStored | null) {
  try {
    if (!value) sessionStorage.removeItem(CHAT_STORAGE_KEY);
    else sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* Phiên riêng tư có thể chặn storage. Hội thoại vẫn nằm trong bộ nhớ trang. */
  }
  emit();
}
