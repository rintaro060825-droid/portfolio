import { useEffect, useRef, type CSSProperties } from "react";
import { createGlassRenderer } from "./glassRenderer";
import type { Work } from "./WorksGallery";
import styles from "./WorksTower.module.css";

const PER_LAYER = 3;

// Red, yellow, green: one of each per layer. These are for the plain CSS
// version; the glass itself is coloured in glassShader.ts.
const GLASS = ["#c8141e", "#e8a800", "#0f8a3c"];

// Room below the tower for its shadow, and in total above and below it, in
// block widths
const BASE = 1.55;
const MARGIN = 2.7;

// How long a block takes to slide out, in ms
export const SLIDE_DURATION = 700;

// Where a block sits across its layer, in block widths from the middle. The
// top layer may be short: a lone block goes in the middle.
function slotOffset(index: number, total: number) {
  const layer = Math.floor(index / PER_LAYER);
  const inLayer = Math.min(PER_LAYER, total - layer * PER_LAYER);
  return inLayer === 1 ? 0 : (index % PER_LAYER) - 1;
}

function blockAt(index: number, total: number) {
  const layer = Math.floor(index / PER_LAYER);
  return {
    layer,
    slot: slotOffset(index, total),
    turned: layer % 2 === 1,
    color: (index + layer) % GLASS.length,
  };
}

// A tower of numbered glass blocks, one per work, with 1 at the bottom.
// Layers alternate direction, so numbers face left and right in turn.
// The blocks on the page handle clicks, focus and movement; a canvas draws them.
export default function WorksTower({
  works,
  pulledIndex,
  onPull,
}: {
  works: Work[];
  pulledIndex: number | null;
  onPull: (index: number) => void;
}) {
  const stageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wakeRef = useRef<() => void>(undefined);
  const total = works.length;
  const height = Math.ceil(total / PER_LAYER) * 0.6 + MARGIN;

  useEffect(() => {
    const stage = stageRef.current!;
    const elements = stage.querySelectorAll<HTMLElement>("[data-block]");
    const show = (mode: "glass" | "css") => {
      stage.dataset.render = mode;
    };
    const renderer = createGlassRenderer(
      canvasRef.current!,
      stage,
      Array.from(elements, (element, i) => ({ element, ...blockAt(i, total) })),
      { height, base: BASE },
      () => show("glass"),
      () => show("css"),
    );
    if (!renderer) {
      show("css");
      return;
    }
    const { wake, destroy } = renderer;
    wakeRef.current = wake;
    const events = ["pointerover", "pointerout", "focusin", "focusout"];
    events.forEach((event) => stage.addEventListener(event, wake));
    return () => {
      events.forEach((event) => stage.removeEventListener(event, wake));
      wakeRef.current = undefined;
      destroy();
    };
  }, [total, height]);

  // A block was pulled out or put back
  useEffect(() => wakeRef.current?.(), [pulledIndex]);

  return (
    <div
      ref={stageRef}
      className={styles.stage}
      style={
        { "--height": height, "--base": BASE } as CSSProperties
      }
    >
      <canvas ref={canvasRef} aria-hidden className={styles.canvas} />
      <div className={styles.scene}>
        <div aria-hidden className={styles.contact} />
        {works.map((work, index) => {
          const { layer, slot, turned, color } = blockAt(index, total);
          // Fixed per block, so the tower looks hand-stacked but never changes
          const uneven = ((index * 7) % 5) / 5;
          // Blocks 4, 15, ... are on the far edge, where they hide no other number
          const sticksOut = index % 11 === 3;

          return (
            <div
              key={work.src}
              data-block
              className={styles.block}
              data-pulled={pulledIndex === index ? "" : undefined}
              onClick={() => onPull(index)}
              style={
                {
                  "--layer": layer,
                  "--slot": slot,
                  "--glass": GLASS[color],
                  "--turn": turned ? "-90deg" : "0deg",
                  "--side": turned ? "90deg" : "-90deg",
                  // Shadows all fall the same way on the floor, so turned
                  // blocks need the direction turned back
                  "--cast-x": 0.5,
                  "--cast-z": turned ? -0.5 : 0.5,
                  "--rest": sticksOut ? 0.8 : uneven * 0.08,
                  "--frost": 0.42 + ((index * 11) % 7) * 0.04,
                  "--slide": `${SLIDE_DURATION}ms`,
                } as CSSProperties
              }
            >
              <div aria-hidden className={styles.shadow} />
              <div aria-hidden className={styles.bottom} />
              <div aria-hidden className={styles.back} />
              <div
                aria-hidden
                className={`${styles.side} ${turned ? styles.right : ""}`}
              />
              <div aria-hidden className={styles.top} />
              {/* Clicks bubble up to the block, as the other faces' do */}
              <button
                type="button"
                aria-label={`${index + 1}: ${work.title}`}
                className={`${styles.end} ${turned ? "" : styles.right}`}
              >
                {index + 1}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}
