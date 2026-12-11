"use client";

import { useMemo, useSyncExternalStore, type CSSProperties } from "react";
import { FRAME_ASPECT, GAPS, HERO_GRID } from "@/config/home-frame-specs";
import { HERO_LCP_SIZES, heroImageUrls } from "@/lib/catalog-image";
import { cn } from "@/lib/utils";

type Props = {
  src: string;
  className?: string;
  /** Loop period in ms (hold → shatter → assemble). */
  cycleMs?: number;
};

type Cell = {
  i: number;
  posX: number;
  posY: number;
  restX: number;
  restY: number;
  restRot: number;
  dx: number;
  dy: number;
  rot: number;
};

function useReducedMotion() {
  return useSyncExternalStore(
    (onChange) => {
      const mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      mq.addEventListener("change", onChange);
      return () => mq.removeEventListener("change", onChange);
    },
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}

function buildCells(cols: number, rows: number): Cell[] {
  const count = cols * rows;
  return Array.from({ length: count }, (_, i) => {
    const col = i % cols;
    const row = Math.floor(i / cols);
    return {
      i,
      posX: cols === 1 ? 50 : (col / (cols - 1)) * 100,
      posY: rows === 1 ? 50 : (row / (rows - 1)) * 100,
      restX: ((i % 3) - 1) * 10 + (col === 0 ? -8 : 6),
      restY: ((i % 2) * 2 - 1) * (6 + row * 2),
      restRot: (i % 2 === 0 ? -1 : 1) * (2.4 + i * 0.55),
      dx: (col - (cols - 1) / 2) * 28,
      dy: (row - (rows - 1) / 2) * 36 - 20,
      rot: (i % 2 === 0 ? -1 : 1) * (8 + i * 2),
    };
  });
}

/**
 * Hero collage: one photo sliced into a grid that shatters then reassembles.
 * Both grids are in the first HTML so the phone LCP cell is visible before JS.
 * Motion starts only after that image has decoded, and the first keyframe stays visible.
 */
export function HeroShatterCollage({
  src,
  className,
  cycleMs = 7000,
}: Props) {
  const reduced = useReducedMotion();
  const images = heroImageUrls(src);
  const mobileCells = useMemo(
    () => buildCells(HERO_GRID.mobile.cols, HERO_GRID.mobile.rows),
    [],
  );
  const desktopCells = useMemo(
    () => buildCells(HERO_GRID.desktop.cols, HERO_GRID.desktop.rows),
    [],
  );

  function arm(node: HTMLDivElement | null) {
    if (!node) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      node.classList.remove("hero-shatter--play");
      return;
    }
    if (node.dataset.armed === "1") return;
    node.dataset.armed = "1";
    const narrow = window.matchMedia("(max-width: 767px)").matches;
    const url = narrow ? images.mobile : images.desktop;
    const image = new Image();
    const begin = () => {
      requestAnimationFrame(() => {
        requestAnimationFrame(() => node.classList.add("hero-shatter--play"));
      });
    };
    image.onload = begin;
    image.onerror = begin;
    image.src = url;
    if (image.complete) begin();
  }

  return (
    <>
      <Collage
        cells={mobileCells}
        cols={HERO_GRID.mobile.cols}
        rows={HERO_GRID.mobile.rows}
        images={images}
        cycleMs={cycleMs}
        reduced={reduced}
        className={cn("grid max-md:max-h-[min(50vh,380px)] max-md:w-full md:hidden", className)}
        arm={arm}
      />
      <Collage
        cells={desktopCells}
        cols={HERO_GRID.desktop.cols}
        rows={HERO_GRID.desktop.rows}
        images={images}
        cycleMs={cycleMs}
        reduced={reduced}
        className={cn("hidden md:grid", className)}
        arm={arm}
      />
    </>
  );
}

function Collage({
  cells,
  cols,
  rows,
  images,
  cycleMs,
  reduced,
  className,
  arm,
}: {
  cells: Cell[];
  cols: number;
  rows: number;
  images: { mobile: string; desktop: string };
  cycleMs: number;
  reduced: boolean;
  className?: string;
  arm: (node: HTMLDivElement | null) => void;
}) {
  return (
    <div
      ref={arm}
      className={cn("hero-shatter", className)}
      style={
        {
          ["--hero-src-sm"]: `url("${images.mobile}")`,
          ["--hero-src-lg"]: `url("${images.desktop}")`,
          ["--hero-cols"]: cols,
          ["--hero-rows"]: rows,
          ["--hero-cycle"]: `${cycleMs}ms`,
          ["--hero-gap"]: `${GAPS.heroCollage.desktop}px`,
          aspectRatio: FRAME_ASPECT.heroCollage,
        } as CSSProperties
      }
      data-testid="hero-shatter-collage"
      data-reduced-motion={reduced ? "true" : "false"}
      data-piece-count={cells.length}
      role="img"
      aria-label="Hero collage PTT Shop"
    >
      {cells.map((cell) => (
        <div
          key={cell.i}
          className="hero-shatter__cell"
          style={
            {
              ["--stagger"]: `${cell.i * 45}ms`,
              ["--dx"]: `${cell.dx}px`,
              ["--dy"]: `${cell.dy}px`,
              ["--rot"]: `${cell.rot}deg`,
              ["--rest-x"]: `${cell.restX}px`,
              ["--rest-y"]: `${cell.restY}px`,
              ["--rest-rot"]: `${cell.restRot}deg`,
            } as CSSProperties
          }
          data-testid="hero-shatter-cell"
        >
          {/* Ảnh cắt bằng tay, URL đã qua optimizer. next/image bọc thêm một lần nữa. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={rows > 2 ? images.desktop : images.mobile}
            alt=""
            aria-hidden
            width={640}
            height={870}
            sizes={rows <= 2 ? HERO_LCP_SIZES : undefined}
            fetchPriority={rows <= 2 ? "high" : "low"}
            decoding="async"
            loading={rows > 2 ? "lazy" : undefined}
            className="hero-shatter__photo"
            style={{
              width: `${cols * 100}%`,
              height: `${rows * 100}%`,
              left: `${-(cell.i % cols) * 100}%`,
              top: `${-Math.floor(cell.i / cols) * 100}%`,
            }}
          />
        </div>
      ))}
    </div>
  );
}
