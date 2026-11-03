/**
 * A toast on the strip: the latest notification across all six slices. An
 * info toast shows for 3 s and slides down; an urgent one stays until
 * tapped. A tap dismisses either. While no toast shows, each slice is its
 * dial's own.
 *
 * The slide is declared: an `animate` node with its start, length and
 * easing, which the deck draws against its one clock. Which toasts were
 * dismissed is deck UI state: losing it on an unplug is harmless, since the
 * notifications are gone too.
 */
import { Animate, state, stripLayer, type Color, type Message } from "@liquideck/core/next";
import { notifications } from "../sources/notifications.js";

const SHOW_MS = 3_000;
const SLIDE_MS = 300;

const LEVELS: Readonly<Record<"info" | "urgent", { readonly background: Color; readonly stays: boolean }>> = {
  info: { background: "#3a3a3c", stays: false },
  urgent: { background: "#ff3b30", stays: true },
};

/** Every notification numbered up to this one was dismissed. */
const dismissed = state({ initial: -1, on: { upTo: (_, { payload: seq }: Message<number>) => seq } });

// #region toast
export const toast = stripLayer({
  read: (view) => ({ latest: view.data(notifications).value?.at(-1), dismissedUpTo: view.get(dismissed), now: view.now }),
  draw: ({ latest, dismissedUpTo, now }) => {
    if (latest === undefined || latest.seq <= dismissedUpTo) return null;
    const { background, stays } = LEVELS[latest.level];
    const leaves = stays ? undefined : new Date(latest.at.getTime() + SHOW_MS);
    if (leaves !== undefined && now.getTime() >= leaves.getTime() + SLIDE_MS) return null;
    return Animate({
      translate: [[0, 0], [0, 100]],
      start: leaves,
      duration: SLIDE_MS,
      easing: "in",
      children: [
        { type: "rect", width: 1200, height: 100, fill: background },
        { type: "text", x: 24, y: 42, fontSize: 30, fontWeight: "bold", fill: "#ffffff", children: [latest.title] },
        { type: "text", x: 24, y: 80, fontSize: 24, fill: "#ffffff", children: [latest.message] },
      ],
    });
  },
  tap: ({ latest }) => latest && dismissed.upTo(latest.seq),
});
// #endregion toast
