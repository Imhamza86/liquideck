/**
 * The look the three OmniFocus count keys share: a ring with the count big in
 * the middle and the label beneath, in the key's colour, dimmed to grey when
 * the count is zero.
 */
import type { RingDescription } from "@liquideck/core";

const GREY = "#8e8e93";

/** The most digits a ring holds; a larger count reads `99+`. */
const MAX_SHOWN = 99;

/**
 * The ring for one count. `count` is `undefined` before the first data, which
 * shows `…`, never `0`. `stale` keeps the last count and adds a marker to the
 * label.
 */
export function countRing(
  count: number | undefined,
  color: string,
  label: string,
  stale: boolean,
): RingDescription {
  const lit = count !== undefined && count > 0;
  return {
    type: "ring",
    color: lit ? color : GREY,
    text: count === undefined ? "…" : count > MAX_SHOWN ? `${String(MAX_SHOWN)}+` : String(count),
    label: stale ? `${label} (stale)` : label,
    glow: lit ? 1 : 0,
  };
}
