/**
 * The toast on the strip, object form: as ../../../deck/src/keys/toast.tsx,
 * with the toast's SVG written as node objects.
 */
import { Animate, state, stripLayer, type Color, type Message } from "@liquideck/core/next";
import { PALETTE, clockText } from "../../../model-a-deck-jsx/src/shared/domain.js";
import { notifications } from "../../../model-a-deck-jsx/src/shared/sources/notifications.js";

const SHOW_MS = 3_000;
const SLIDE_MS = 300;

const LEVELS: Readonly<Record<"info" | "urgent", { readonly background: Color; readonly stays: boolean }>> = {
  info: { background: PALETTE.darkGrey, stays: false },
  urgent: { background: PALETTE.red, stays: true },
};

/** Every notification numbered up to this one was dismissed. */
const dismissed = state({ initial: -1, on: { upTo: (_, { payload: seq }: Message<number>) => seq } });

export const toast = stripLayer({
  read: (view) => ({ latest: view.data(notifications).value?.at(-1), dismissedUpTo: view.state(dismissed), now: view.now }),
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
        { type: "text", x: 24, y: 42, fontSize: 30, fontWeight: "bold", fill: PALETTE.white, children: [latest.title] },
        { type: "text", x: 24, y: 80, fontSize: 24, fill: PALETTE.white, children: [latest.message] },
        { type: "text", x: 1176, y: 42, fontSize: 24, textAnchor: "end", fill: PALETTE.white, children: [clockText(latest.time)] },
      ],
    });
  },
  tap: ({ latest }) => latest && dismissed.upTo(latest.seq),
});
