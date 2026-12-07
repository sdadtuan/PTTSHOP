"use client";

import { CHAT_PANEL_EVENT, STYLIST_BUTTON_LABEL, requestOpenChat } from "@/lib/chat/widget-ui";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

export function StylistButton() {
  const pathname = usePathname();
  const [covered, setCovered] = useState(false);

  useEffect(() => {
    const mq = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 639px)") : null;
    let panel = false;
    const apply = () => setCovered(panel && (mq?.matches ?? false));
    function onPanel(event: Event) {
      panel = (event as CustomEvent<{ open?: boolean }>).detail?.open === true;
      apply();
    }
    window.addEventListener(CHAT_PANEL_EVENT, onPanel);
    mq?.addEventListener("change", apply);
    return () => {
      window.removeEventListener(CHAT_PANEL_EVENT, onPanel);
      mq?.removeEventListener("change", apply);
    };
  }, []);

  if (pathname !== "/") return null;
  if (covered) return null;

  return (
    <button
      type="button"
      data-testid="stylist-button"
      aria-label={STYLIST_BUTTON_LABEL}
      onClick={() => requestOpenChat({ message: STYLIST_BUTTON_LABEL, send: true })}
      className="fixed z-30 right-[max(0.75rem,env(safe-area-inset-right))] bottom-[calc(var(--ptt-cookie-offset,0px)+1rem+env(safe-area-inset-bottom))] rounded-full bg-[var(--accent-ink)] px-4 py-2.5 text-sm font-semibold text-white shadow-md hover:bg-[var(--accent-ink)]/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-[var(--accent-ink)] md:right-[max(1rem,env(safe-area-inset-right))]"
    >
      {STYLIST_BUTTON_LABEL}
    </button>
  );
}
