import type { CSSProperties } from "react";
import type { Work } from "./WorksGallery";
import styles from "./WorksTower.module.css";

const PER_LAYER = 3;

// How long a block takes to slide out, in ms
export const SLIDE_DURATION = 700;

// Where a block sits across its layer, in block widths from the middle. The
// top layer may be short: a lone block goes in the middle.
function slotOffset(index: number, total: number) {
  const layer = Math.floor(index / PER_LAYER);
  const inLayer = Math.min(PER_LAYER, total - layer * PER_LAYER);
  return inLayer === 1 ? 0 : (index % PER_LAYER) - 1;
}

// A tower of numbered glass blocks, one per work, with 1 at the bottom.
// Layers alternate direction, so numbers face left and right in turn.
export default function WorksTower({
  works,
  pulledIndex,
  onPull,
}: {
  works: Work[];
  pulledIndex: number | null;
  onPull: (index: number) => void;
}) {
  return (
    <div
      className={styles.stage}
      style={
        { "--layers": Math.ceil(works.length / PER_LAYER) } as CSSProperties
      }
    >
      <div className={styles.scene}>
        <div aria-hidden className={styles.contact} />
        {works.map((work, index) => {
          const layer = Math.floor(index / PER_LAYER);
          const turned = layer % 2 === 1;
          // Fixed per block, so the tower looks hand-stacked but never changes
          const uneven = ((index * 7) % 5) / 5;
          // Blocks 4, 15, ... are on the far edge, where they hide no other number
          const sticksOut = index % 11 === 3;

          return (
            <div
              key={work.src}
              className={styles.block}
              data-pulled={pulledIndex === index ? "" : undefined}
              onClick={() => onPull(index)}
              style={
                {
                  "--layer": layer,
                  "--slot": slotOffset(index, works.length),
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
