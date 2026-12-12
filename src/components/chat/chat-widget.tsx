"use client";

import { useShopProfile } from "@/components/cms/shop-profile-context";
import { useSiteBrand } from "@/components/cms/site-brand-context";
import { isOrderQuery } from "@/lib/chat/order-intent";
import { productSlugFromPath } from "@/lib/chat/path";
import {
  CHAT_GREETING,
  CHAT_LIMIT,
  EMPTY_CHAT,
  ORDER_DRAFT,
  SIZE_CHIP_MESSAGE,
  SIZE_LEFT_MESSAGE,
  STAFF_CHIP_MESSAGE,
  chatStoreServerSnapshot,
  chatStoreSnapshot,
  chatStoreSubscribe,
  formatChatTime,
  CHAT_OPEN_EVENT,
  notifyChatPanel,
  handoffLine,
  STYLIST_INTRO_LINE,
  parseChatStored,
  readChatCards,
  readChatChips,
  priceChipMessage,
  readChatIntent,
  splitChatText,
  writeChatStore,
  type ChatOpenDetail,
  type ChatStored,
  type ChatTurn,
} from "@/lib/chat/widget-ui";
import { cn } from "@/lib/utils";
import { ArrowUp, MessageCircle, MoreHorizontal, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { type FormEvent, type KeyboardEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";

function nowIso() {
  return new Date().toISOString();
}

function ShopMark({ className }: { className: string }) {
  const logo = useSiteBrand().logoUrl?.trim() || "";
  const safe = logo.startsWith("/") || logo.startsWith("https://");
  const [failed, setFailed] = useState(false);
  if (!safe || failed) {
    return (
      <span className={cn("flex items-center justify-center rounded-full bg-[var(--accent-ink)] font-semibold text-white", className)} aria-hidden>
        P
      </span>
    );
  }
  return (
    // Logo cửa hàng đã có trên header, không tải ảnh mới.
    // eslint-disable-next-line @next/next/no-img-element
    <img src={logo} alt="" onError={() => setFailed(true)} className={cn("rounded-full bg-white object-contain", className)} />
  );
}

function ChatText({ text }: { text: string }) {
  return (
    <>
      {splitChatText(text).map((piece, index) => {
        if (piece.kind === "text") return <span key={index}>{piece.text}</span>;
        const external = piece.href.startsWith("https://");
        return (
          <a
            key={index}
            href={piece.href}
            className="underline underline-offset-2"
            {...(external ? { target: "_blank", rel: "noopener noreferrer" } : {})}
          >
            {piece.text}
          </a>
        );
      })}
    </>
  );
}

export function ChatWidget({ consultEnabled = false }: { consultEnabled?: boolean }) {
  const pathname = usePathname() || "";
  const productSlug = productSlugFromPath(pathname);
  const shop = useShopProfile();
  const raw = useSyncExternalStore(chatStoreSubscribe, chatStoreSnapshot, chatStoreServerSnapshot);
  const stored = raw ? parseChatStored(raw) : EMPTY_CHAT;
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState("");
  const [menu, setMenu] = useState(false);
  const busyRef = useRef(false);
  const launcherRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const endRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);
  const titleId = useId();
  const zalo = shop.zaloUrl?.trim() || "";
  const zaloHref = zalo.startsWith("https://") ? zalo : "";

  useEffect(() => {
    if (open) {
      wasOpen.current = true;
      inputRef.current?.focus();
      function onKey(event: globalThis.KeyboardEvent) {
        if (event.key === "Escape") setOpen(false);
      }
      document.addEventListener("keydown", onKey);
      return () => document.removeEventListener("keydown", onKey);
    }
    if (wasOpen.current) {
      wasOpen.current = false;
      launcherRef.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [stored.turns.length, busy, open]);

  useEffect(() => {
    notifyChatPanel(open);
    return () => notifyChatPanel(false);
  }, [open]);

  const openRef = useRef(open);
  const openPanelRef = useRef(openPanel);

  useEffect(() => {
    openRef.current = open;
    openPanelRef.current = openPanel;
  });

  useEffect(() => {
    function onOpen(event: Event) {
      const detail = (event as CustomEvent<ChatOpenDetail>).detail;
      if (detail?.kind === "stylist-intro") {
        const current = parseChatStored(chatStoreSnapshot());
        const hasIntro = current.turns.some((turn) => turn.role === "assistant" && turn.text === STYLIST_INTRO_LINE);
        writeChatStore({
          ...current,
          opened: true,
          stylistPending: true,
          startedAt: current.startedAt || nowIso(),
          turns: hasIntro ? current.turns : [...current.turns, { role: "assistant", text: STYLIST_INTRO_LINE, intent: "answer", at: nowIso() }],
        });
        setOpen(true);
        return;
      }
      if (!openRef.current) openPanelRef.current();
    }
    window.addEventListener(CHAT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CHAT_OPEN_EVENT, onOpen);
  }, []);

  if (pathname.startsWith("/admin")) return null;

  function save(next: ChatStored) {
    writeChatStore(next);
  }

  function resize(field: HTMLTextAreaElement) {
    field.style.height = "auto";
    field.style.height = `${Math.min(field.scrollHeight, 96)}px`;
  }

  async function send(message: string, echo: boolean, options?: { consult?: boolean }) {
    const text = message.trim().slice(0, CHAT_LIMIT);
    const current = parseChatStored(chatStoreSnapshot());
    if (!text || busyRef.current) return;
    busyRef.current = true;
    const fromConsult = options?.consult === true;
    const at = nowIso();
    const turns = current.turns.filter((turn) => turn.role !== "error");
    setDraft("");
    setMenu(false);
    setBusy(true);
    save({
      ...current,
      opened: true,
      retry: text,
      stylistPending: fromConsult ? false : current.stylistPending,
      turns: echo ? [...turns, { role: "user", text, at }] : turns,
    });
    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(current.sessionId ? { sessionId: current.sessionId } : {}),
          message: text,
          ...(current.stylistPending && !fromConsult ? { stylist: true } : {}),
          ...(productSlug ? { contextProductSlug: productSlug } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      const latest = parseChatStored(chatStoreSnapshot());
      if (!res.ok || data.hidden) {
        save({
          ...latest,
          retry: text,
          turns: [...latest.turns.filter((turn) => turn.role !== "error"), { role: "error", text: data.error || (data.hidden ? "Trợ lý đang tắt." : "Không gửi được"), at: nowIso() }],
        });
        return;
      }
      const leaveStylist = data.intent === "handoff" || isOrderQuery(text) || /zalo|gặp người|nhân viên/i.test(text);
      save({
        ...latest,
        retry: null,
        stylistPending: leaveStylist ? false : latest.stylistPending,
        sessionId: data.sessionId || latest.sessionId,
        turns: [...latest.turns.filter((turn) => turn.role !== "error"), {
          role: "assistant",
          text: data.text || "",
          intent: readChatIntent(data.intent),
          chips: readChatChips(data.chips),
          cards: readChatCards(data.cards),
          at: nowIso(),
        }],
      });
    } catch {
      const latest = parseChatStored(chatStoreSnapshot());
      save({
        ...latest,
        retry: text,
        turns: [...latest.turns.filter((turn) => turn.role !== "error"), { role: "error", text: "Không gửi được", at: nowIso() }],
      });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }

  function onSubmit(event: FormEvent) {
    event.preventDefault();
    void send(draft, true);
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      void send(draft, true);
    }
  }

  async function clearChat() {
    const sessionId = parseChatStored(chatStoreSnapshot()).sessionId;
    if (sessionId) {
      await fetch("/api/chat", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId }),
      });
    }
    writeChatStore(null);
    setDraft("");
    setMenu(false);
  }

  function openPanel() {
    const current = parseChatStored(chatStoreSnapshot());
    save({ ...current, opened: true, startedAt: current.startedAt || nowIso() });
    setOpen(true);
  }

  const showCount = draft.length >= CHAT_LIMIT - 50;

  return (
    <>
      {open ? (
        <div
          role="dialog"
          aria-modal="false"
          aria-labelledby={titleId}
          className="fixed inset-0 z-[60] flex h-[100dvh] flex-col bg-white sm:inset-auto sm:bottom-[calc(var(--ptt-cookie-offset,0px)+5.5rem)] sm:left-3 sm:h-[min(520px,calc(100dvh-8rem))] sm:w-[360px] sm:overflow-hidden sm:rounded-2xl sm:border sm:border-neutral-200 sm:shadow-xl"
        >
          <header className="flex items-center gap-2 border-b border-neutral-200 px-3 py-2">
            <ShopMark className="h-9 w-9 shrink-0 text-sm" />
            <div className="min-w-0 flex-1">
              <p id={titleId} className="truncate text-sm font-semibold text-neutral-950">PTT Shop</p>
              <p className="truncate text-xs text-neutral-600">Trợ lý trả lời theo dữ liệu cửa hàng</p>
            </div>
            {zaloHref ? (
              <a href={zaloHref} target="_blank" rel="noopener noreferrer" aria-label="Nhắn Zalo" className="rounded-full bg-neutral-100 px-2 py-1 text-xs font-semibold text-neutral-900">
                Zalo
              </a>
            ) : null}
            <button type="button" aria-label="Tùy chọn hội thoại" aria-expanded={menu} className="rounded p-1 text-neutral-700" onClick={() => setMenu((value) => !value)}>
              <MoreHorizontal className="h-4 w-4" />
            </button>
            <button type="button" aria-label="Đóng trợ lý" className="rounded p-1 text-neutral-700" onClick={() => { setOpen(false); setMenu(false); }}>
              <X className="h-4 w-4" />
            </button>
          </header>
          {menu ? (
            <div className="flex justify-end px-3 pt-2">
              <button type="button" className="rounded border border-neutral-200 bg-white px-2 py-1 text-xs text-neutral-800" onClick={() => void clearChat()}>
                Xóa hội thoại
              </button>
            </div>
          ) : null}
          <div className="flex-1 space-y-3 overflow-y-auto px-3 py-3" aria-live="polite">
            <Bubble role="assistant" at={stored.startedAt}>
              <p data-testid="chat-greeting">{CHAT_GREETING}</p>
            </Bubble>
            {stored.turns.length === 0 ? (
              <div className="flex flex-wrap gap-2">
                {productSlug ? (
                  <>
                    <Chip label="Giá áo này" onClick={() => void send(priceChipMessage(true), true)} />
                    <Chip label="Còn size nào?" onClick={() => void send(SIZE_LEFT_MESSAGE, true)} />
                  </>
                ) : (
                  <Chip label="Hỏi giá" onClick={() => void send(priceChipMessage(false), true)} />
                )}
                <Chip label="Tư vấn size" onClick={() => void send(SIZE_CHIP_MESSAGE, true)} />
                {consultEnabled ? <Chip label="Tư vấn giúp mình" onClick={() => void send("Tư vấn giúp mình", true, { consult: true })} /> : null}
                {productSlug ? null : (
                  <Chip
                    label="Tra đơn"
                    onClick={() => {
                      setDraft(ORDER_DRAFT);
                      inputRef.current?.focus();
                    }}
                  />
                )}
                <Chip label="Gặp nhân viên" onClick={() => void send(STAFF_CHIP_MESSAGE, true)} />
              </div>
            ) : null}
            {stored.turns.map((turn, index) => (
              <Bubble key={`${turn.role}-${index}`} role={turn.role} at={turn.at}>
                {turn.role === "error" ? (
                  <div>
                    <p>{turn.text}</p>
                    <button type="button" className="mt-2 underline" onClick={() => stored.retry && void send(stored.retry, false)}>
                      Thử lại
                    </button>
                  </div>
                ) : turn.role === "assistant" ? (
                  <AssistantText text={turn.text} intent={turn.intent} chips={turn.chips} cards={turn.cards} zaloHref={zaloHref} onChip={(label) => void send(label, true, { consult: turn.intent?.startsWith("consult_") === true })} />
                ) : (
                  <p><ChatText text={turn.text} /></p>
                )}
              </Bubble>
            ))}
            {busy ? (
              <Bubble role="assistant" at="">
                <span className="inline-flex gap-1" aria-label="Đang trả lời">
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-500" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-500 [animation-delay:150ms]" />
                  <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-neutral-500 [animation-delay:300ms]" />
                </span>
              </Bubble>
            ) : null}
            <div ref={endRef} />
          </div>
          <form onSubmit={onSubmit} className="border-t border-neutral-200 px-3 py-2 pb-[max(0.5rem,env(safe-area-inset-bottom))]">
            <div className="flex items-end gap-2">
              <textarea
                ref={inputRef}
                value={draft}
                rows={1}
                maxLength={CHAT_LIMIT}
                aria-label="Câu hỏi"
                placeholder="Nhập câu hỏi"
                className="max-h-24 min-h-10 flex-1 resize-none rounded-xl border border-neutral-300 px-3 py-2 text-sm text-neutral-950 outline-none focus:border-neutral-950"
                onChange={(event) => {
                  setDraft(event.target.value.slice(0, CHAT_LIMIT));
                  resize(event.target);
                }}
                onKeyDown={onKeyDown}
              />
              <button type="submit" aria-label="Gửi" disabled={busy || !draft.trim()} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[var(--accent-ink)] text-white disabled:opacity-50">
                <ArrowUp className="h-4 w-4" />
              </button>
            </div>
            {showCount ? <p className="mt-1 text-right text-[11px] text-neutral-600">{draft.length}/{CHAT_LIMIT}</p> : null}
            <p className="mt-1 text-[11px] text-neutral-600">Không gửi mật khẩu hay thông tin thẻ trong khung chat.</p>
          </form>
        </div>
      ) : null}
      <div
        data-testid="chat-widget"
        className={cn(
          "fixed left-3 z-20 lg:bottom-[calc(var(--ptt-cookie-offset,0px)+1rem)] bottom-[calc(var(--ptt-cookie-offset,0px)+7.5rem)]",
          open && "max-sm:hidden",
        )}
      >
        <div className="relative">
          {!stored.opened && !open ? (
            <span className="absolute left-14 top-1/2 -translate-y-1/2 whitespace-nowrap rounded-full bg-white px-3 py-1 text-sm font-medium text-neutral-950 shadow">Hỏi PTT Shop</span>
          ) : null}
          <button
            ref={launcherRef}
            type="button"
            aria-label={open ? "Đóng trợ lý" : "Mở trợ lý"}
            onClick={() => {
              if (!open) {
                openPanel();
                return;
              }
              setMenu(false);
              setOpen(false);
            }}
            className={cn(
              "relative flex h-11 w-11 items-center justify-center rounded-full text-white",
              open ? "z-[70] bg-[var(--accent-ink)]" : "bg-neutral-900",
            )}
          >
            {!stored.opened && !open ? <span className="absolute right-0 top-0 h-2.5 w-2.5 rounded-full bg-[var(--accent)]" aria-hidden /> : null}
            {open ? <X className="h-5 w-5" /> : <MessageCircle className="h-5 w-5" />}
          </button>
        </div>
      </div>
    </>
  );
}

function Chip({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} className="rounded-full border border-neutral-300 bg-white px-3 py-1 text-sm text-neutral-900">
      {label}
    </button>
  );
}

function AssistantText({ text, intent, chips, cards, zaloHref, onChip }: {
  text: string;
  intent?: string;
  chips?: string[];
  cards?: { name: string; price: number; imageUrl: string | null; sizes: string[]; href: string; reason: string }[];
  zaloHref: string;
  onChip: (label: string) => void;
}) {
  if (intent === "handoff") {
    return (
      <div>
        <p>{handoffLine(Boolean(zaloHref))}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          {zaloHref ? (
            <a href={zaloHref} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[var(--accent-ink)] px-3 py-1 text-xs font-semibold text-white">
              Nhắn Zalo
            </a>
          ) : null}
          <a href="/lien-he" className="rounded-full border border-neutral-300 bg-white px-3 py-1 text-xs font-semibold text-neutral-900">
            Trang liên hệ
          </a>
        </div>
      </div>
    );
  }
  return (
    <div>
      <p><ChatText text={text} /></p>
      {intent === "size_no_chart" && zaloHref ? (
        <div className="mt-2">
          <a href={zaloHref} target="_blank" rel="noopener noreferrer" className="rounded-full bg-[var(--accent-ink)] px-3 py-1 text-xs font-semibold text-white">
            Nhắn Zalo
          </a>
        </div>
      ) : null}
      {cards && cards.length > 0 ? (
        <div className="mt-2 space-y-2">
          {cards.map((card) => (
            <a key={card.href} href={card.href} className="block rounded-xl border border-neutral-200 bg-white p-2 text-neutral-950">
              {card.imageUrl ? <img src={card.imageUrl} alt="" className="mb-2 h-24 w-full rounded-lg object-cover" /> : null}
              <span className="block text-sm font-semibold">{card.name}</span>
              <span className="block text-sm">{card.price.toLocaleString("vi-VN")}đ</span>
              {card.sizes.length > 0 ? <span className="block text-xs text-neutral-600">Còn size {card.sizes.join(", ")}</span> : null}
              {card.reason ? <span className="block text-xs text-neutral-600">{card.reason}</span> : null}
            </a>
          ))}
        </div>
      ) : null}
      {chips && chips.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-2">
          {chips.map((label) => <Chip key={label} label={label} onClick={() => onChip(label)} />)}
        </div>
      ) : null}
    </div>
  );
}

function Bubble({ role, at, children }: { role: ChatTurn["role"]; at: string | null; children: ReactNode }) {
  const mine = role === "user";
  return (
    <div className={cn("flex items-end gap-2", mine && "flex-row-reverse")}>
      {mine ? null : <ShopMark className="h-6 w-6 shrink-0 text-[10px]" />}
      <div className="max-w-[80%]">
        <div
          className={cn(
            "rounded-2xl px-3 py-2 text-sm",
            mine && "bg-[var(--accent-ink)] text-white",
            role === "assistant" && "bg-neutral-100 text-neutral-950",
            role === "error" && "bg-red-50 text-red-950",
          )}
        >
          {children}
        </div>
        {at ? <p className="mt-1 text-[11px] text-neutral-600">{formatChatTime(at)}</p> : null}
      </div>
    </div>
  );
}
