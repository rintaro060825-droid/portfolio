"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import WorksTower, { SLIDE_DURATION } from "./WorksTower";

type Category = "video" | "retouch" | "logo";

export type Work = {
  title: string;
  category: Category;
  src: string;
  /** Video only: still image shown before the video plays */
  poster?: string;
};

// Minimum horizontal travel, in px, for a touch to count as a swipe
const SWIPE_THRESHOLD = 50;

// Dragging a full-size photo cuts it into vertical strips that each bob up and
// down on their own random wave as the drag moves, then snap back on release.
const STRIP_COUNT = 24;
const STRIP_MAX_OFFSET = 30; // % of the photo's height
// Drag distance, in px, over which the strips grow to their full movement
const STRIP_RAMP = 120;
// How fast each strip's wave turns as the drag moves, in radians per px
const STRIP_MIN_SPEED = 0.01;
const STRIP_MAX_SPEED = 0.04;
const STRIP_SETTLE = 450; // ms

const photoClass =
  "h-auto max-h-[calc(100dvh-5rem)] w-auto max-w-[calc(100vw-3rem)]";

function StripPhoto({
  work,
  dragX,
  settling,
}: {
  work: Work;
  dragX: number;
  settling: boolean;
}) {
  const [strips] = useState(() =>
    Array.from({ length: STRIP_COUNT }, () => ({
      phase: Math.random() * Math.PI * 2,
      speed:
        STRIP_MIN_SPEED + Math.random() * (STRIP_MAX_SPEED - STRIP_MIN_SPEED),
    })),
  );
  const active = dragX !== 0 || settling;
  const ramp = Math.min(Math.abs(dragX) / STRIP_RAMP, 1);

  return (
    <div className="relative">
      {/* The whole photo sets the size and shows whenever the strips rest */}
      <Image
        src={work.src}
        alt={work.title}
        width={0}
        height={0}
        sizes="100vw"
        draggable={false}
        className={`${photoClass} ${active ? "invisible" : ""}`}
      />
      {active &&
        strips.map((strip, i) => (
          <Image
            key={i}
            src={work.src}
            alt=""
            aria-hidden
            fill
            sizes="100vw"
            draggable={false}
            className="object-fill"
            style={{
              clipPath: `inset(0 ${100 - ((i + 1) / STRIP_COUNT) * 100}% 0 ${
                (i / STRIP_COUNT) * 100
              }%)`,
              transform: `translateY(${
                STRIP_MAX_OFFSET * ramp * Math.sin(dragX * strip.speed + strip.phase)
              }%)`,
              transition: settling
                ? `transform ${STRIP_SETTLE}ms cubic-bezier(0.22, 1, 0.36, 1)`
                : undefined,
            }}
          />
        ))}
    </div>
  );
}

export default function WorksGallery({ works }: { works: Work[] }) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const selected = selectedIndex === null ? null : works[selectedIndex];
  const isOpen = selectedIndex !== null;
  const dragStart = useRef<{ x: number; y: number } | null>(null);
  // Set once a press moves far enough to be a drag, so letting go won't close
  const dragged = useRef(false);
  const [dragX, setDragX] = useState(0);
  const [settling, setSettling] = useState(false);
  // The viewer waits for the block to slide out; until then it is mounted but
  // invisible, so the photo is already loading
  const [viewing, setViewing] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setTimeout(
      () => setViewing(true),
      reduce.matches ? 0 : SLIDE_DURATION,
    );
    return () => clearTimeout(timer);
  }, [isOpen]);

  useEffect(() => {
    if (!settling) return;
    const timer = window.setTimeout(() => setSettling(false), STRIP_SETTLE);
    return () => clearTimeout(timer);
  }, [settling]);

  const close = () => {
    setSelectedIndex(null);
    setViewing(false);
  };
  // Wraps around at either end
  const step = (delta: number) =>
    setSelectedIndex((i) =>
      i === null ? i : (i + delta + works.length) % works.length,
    );

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "ArrowLeft") step(-1);
      else if (e.key === "ArrowRight") step(1);
      else if (e.key === "Escape") close();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
    // step and close only call state setters, so they never go stale
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  return (
    <>
      <WorksTower
        works={works}
        pulledIndex={selectedIndex}
        onPull={setSelectedIndex}
      />

      {selected && (
        <div
          className={`fixed inset-0 z-50 flex touch-none flex-col items-center justify-center gap-3 bg-black/90 p-6 transition-opacity duration-300 select-none ${
            viewing ? "" : "pointer-events-none opacity-0"
          }`}
          onClick={() => {
            if (dragged.current) dragged.current = false;
            else close();
          }}
          onPointerDown={(e) => {
            // Leave presses on a video or the close button alone, so the
            // video's scrubber and the button still work
            const target = e.target as Element;
            if (target instanceof HTMLVideoElement || target.closest("button"))
              return;
            dragStart.current = { x: e.clientX, y: e.clientY };
            dragged.current = false;
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            const start = dragStart.current;
            if (!start) return;
            const dx = e.clientX - start.x;
            if (Math.abs(dx) > 5) dragged.current = true;
            if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
              setDragX(dx);
          }}
          onPointerUp={(e) => {
            const start = dragStart.current;
            dragStart.current = null;
            if (!start) return;
            const dx = e.clientX - start.x;
            const dy = e.clientY - start.y;
            setDragX(0);
            if (Math.abs(dx) < SWIPE_THRESHOLD || Math.abs(dx) < Math.abs(dy)) {
              setSettling(dx !== 0);
              return;
            }
            // Swipe left for the next work, right for the previous one
            step(dx < 0 ? 1 : -1);
          }}
          onPointerCancel={() => {
            dragStart.current = null;
            setDragX(0);
            setSettling(true);
          }}
        >
          <button
            type="button"
            aria-label="Close"
            onClick={(e) => {
              e.stopPropagation();
              close();
            }}
            className="absolute top-4 right-4 flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-lg text-white transition-colors hover:bg-white/20"
          >
            ✕
          </button>
          {selected.category === "video" ? (
            <video
              key={`${selected.src}-${viewing}`}
              src={selected.src}
              poster={selected.poster}
              aria-label={selected.title}
              controls
              autoPlay={viewing}
              playsInline
              onClick={(e) => e.stopPropagation()}
              className="max-h-[calc(100%-2rem)] max-w-full"
            />
          ) : (
            <StripPhoto
              key={selected.src}
              work={selected}
              dragX={dragX}
              settling={settling}
            />
          )}
          <p className="text-xs tracking-wide text-white/70">
            {selected.title}
          </p>
        </div>
      )}
    </>
  );
}
