export const CHAT_STORAGE_KEY = "ptt-chat-session";

export const CHAT_GREETING = "Chào bạn, mình là trợ lý PTT Shop. Mình trả lời về giá, tồn, size và đơn hàng.";

export const ORDER_DRAFT = "Tra đơn PTT... số điện thoại 0...";

export const CHAT_LIMIT = 500;

export type ChatRole = "user" | "assistant" | "error";

export type ChatTurn = { role: ChatRole; text: string; at: string };

export type ChatStored = {
  sessionId: string | null;
  turns: ChatTurn[];
  opened: boolean;
  retry: string | null;
  startedAt: string | null;
};

export const EMPTY_CHAT: ChatStored = {
  sessionId: null,
  turns: [],
  opened: false,
  retry: null,
  startedAt: null,
};

export type ChatPiece = { kind: "text"; text: string } | { kind: "link"; href: string; text: string };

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
    parts.push({ kind: "link", href, text: href });
    last = start + href.length;
  }
  if (last < value.length) parts.push({ kind: "text", text: value.slice(last) });
  return parts;
}

export function priceChipMessage(onProduct: boolean) {
  return onProduct ? "Giá bao nhiêu?" : "Cho mình hỏi giá";
}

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
        }).map((turn) => ({ role: turn.role, text: turn.text.slice(0, CHAT_LIMIT), at: typeof turn.at === "string" ? turn.at : "" }))
      : [];
    return {
      sessionId: typeof parsed.sessionId === "string" ? parsed.sessionId : null,
      turns,
      opened: parsed.opened === true,
      retry: typeof parsed.retry === "string" ? parsed.retry : null,
      startedAt: typeof parsed.startedAt === "string" ? parsed.startedAt : null,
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

export function writeChatStore(value: ChatStored | null) {
  try {
    if (!value) sessionStorage.removeItem(CHAT_STORAGE_KEY);
    else sessionStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(value));
  } catch {
    /* Phiên riêng tư có thể chặn storage. Hội thoại vẫn nằm trong bộ nhớ trang. */
  }
  emit();
}
