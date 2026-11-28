"use client";

import { useState } from "react";
import { optionalTrackingAllowed } from "@/lib/tracking";
import { shouldLoadEmbed } from "@/lib/ugc/policy";

type Item = { id: string; url: string; posterUrl: string; platform: string };

export function UgcEmbedList({ items }: { items: Item[] }) {
  const [open, setOpen] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [blocked, setBlocked] = useState(false);

  function activate(id: string) {
    const consent = optionalTrackingAllowed();
    if (!shouldLoadEmbed({ activated: true, consent })) {
      setBlocked(true);
      return;
    }
    setBlocked(false);
    setFailed(null);
    setOpen(id);
  }

  if (!items.length) return null;
  return (
    <section className="mt-8">
      <h2 className="text-lg font-semibold">Video</h2>
      {blocked ? <p className="mt-2 text-sm">Cần đồng ý cookie để tải video.</p> : null}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {items.map((item) => (
          <div key={item.id} className="overflow-hidden rounded border border-neutral-200">
            {open === item.id && failed !== item.id ? (
              <iframe
                title="Video"
                src={item.url}
                className="h-80 w-full"
                allow="fullscreen"
                onError={() => setFailed(item.id)}
              />
            ) : (
              <button type="button" className="block w-full text-left" onClick={() => activate(item.id)}>
                {item.posterUrl ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.posterUrl} alt="" className="h-48 w-full object-cover" />
                ) : (
                  <span className="flex h-48 items-center justify-center text-sm">Xem video</span>
                )}
              </button>
            )}
            {failed === item.id ? <p className="p-3 text-sm">Không tải được video.</p> : null}
          </div>
        ))}
      </div>
    </section>
  );
}
