/**
 * Evaluating `animate` nodes against the deck clock: where an animation is
 * at a moment, and whether a tree is moving.
 *
 * An animation is data in the tree (./tree.ts, `AnimateNode`); only the
 * root evaluates it, with one `now` for the whole deck, so every animation
 * is in phase with the clock. The rules:
 *
 * - **Start.** `start` is snapped to the beat unless it is exact (the parts
 *   snap it already; snapping again changes nothing).
 * - **Periodic** (`period`): it runs from its first end to its second and
 *   back once a period, counted from `start`, or from the clock's zero when
 *   there is none. Before `start` it holds its first end.
 * - **One-shot** (`duration`): it holds its first end until `start`, moves
 *   over `duration`, then holds its second end. With no `start` it never
 *   starts.
 * - With neither, it holds its first end.
 */
import { snapToBeat } from "../clock.js";
import type { AnimateNode, Easing, Node } from "./tree.js";

/**
 * Where an animation is at a moment.
 */
export interface Progress {
  /** How far from its first end to its second, eased: 0 at the first, 1 at the second. */
  readonly at: number;
  /** Whether it is moving at that moment, rather than holding an end. */
  readonly moving: boolean;
}

/** Each easing, as a function from linear progress to eased progress, both 0–1. */
const EASINGS: Readonly<Record<Easing, (t: number) => number>> = {
  linear: (t) => t,
  in: (t) => t * t * t,
  out: (t) => 1 - (1 - t) ** 3,
  "in-out": (t) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2),
  sine: (t) => (1 - Math.cos(Math.PI * t)) / 2,
};

/**
 * Where an animation is at a moment.
 *
 * @param node - The `animate` node.
 * @param now - The deck clock.
 * @returns Its eased progress between its ends, and whether it is moving.
 */
export function progressAt(node: AnimateNode, now: Date): Progress {
  const ease = EASINGS[node.easing ?? "linear"];
  const start = node.start === undefined ? undefined : snapToBeat(node.start).getTime();
  const time = now.getTime();
  if (node.period !== undefined && node.period > 0) {
    const origin = start ?? 0;
    if (time < origin) return { at: 0, moving: false };
    const phase = ((time - origin) % node.period) / node.period;
    return { at: ease(phase < 0.5 ? phase * 2 : 2 - phase * 2), moving: true };
  }
  if (node.duration !== undefined && start !== undefined) {
    if (time < start) return { at: 0, moving: false };
    if (node.duration <= 0 || time >= start + node.duration) return { at: 1, moving: false };
    return { at: ease((time - start) / node.duration), moving: true };
  }
  return { at: 0, moving: false };
}

/**
 * Whether a tree holds an `animate` node that is moving at a moment: what
 * decides that a control is drawn on the frame tick.
 *
 * @param tree - A finished tree, or `null`.
 * @param now - The deck clock.
 * @returns True when some animation in it is moving.
 */
export function isMoving(tree: Node | null, now: Date): boolean {
  if (tree === null) return false;
  if (tree.type === "animate" && progressAt(tree, now).moving) return true;
  return (tree.children ?? []).some((child) => typeof child !== "string" && isMoving(child, now));
}

/**
 * Where every animation in a tree rests or moves at a moment, as one string:
 * what tells a still tree whose animations have since settled elsewhere from
 * the one drawn before, though neither was moving when it was drawn.
 *
 * @param tree - A finished tree, or `null`.
 * @param now - The deck clock.
 * @returns The animations' progress in tree order; equal strings draw equal.
 */
export function poseSignature(tree: Node | null, now: Date): string {
  if (tree === null) return "";
  const own = tree.type === "animate" ? `${String(progressAt(tree, now).at)};` : "";
  return own + (tree.children ?? []).map((child) => (typeof child === "string" ? "" : poseSignature(child, now))).join("");
}
