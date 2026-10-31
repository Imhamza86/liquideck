/**
 * A layout is plain data: `defineLayout` adds nothing, and a placement erases
 * the button's state type so buttons of different kinds sit in one list.
 */
import { describe, expect, it } from "vitest";

import { STREAM_DECK_PLUS_XL, defineButton, defineLayout } from "../src/index.js";
import type { DeckLayout } from "../src/index.js";

const numeric = defineButton({
  initialState: 0,
  onInput: (n) => n + 1,
  render: (n) => ({ type: "text", text: String(n) }),
});

const textual = defineButton({
  initialState: "a",
  onInput: (s) => s + "a",
  render: (s) => ({ type: "text", text: s }),
});

describe("defineLayout", () => {
  it("returns the layout it was given, so authoring adds no wrapper", () => {
    const layout: DeckLayout = { device: STREAM_DECK_PLUS_XL, keys: [] };
    expect(defineLayout(layout)).toBe(layout);
  });

  it("lists buttons with different state types side by side", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: numeric },
        { slot: { row: 0, column: 1 }, button: textual },
      ],
    });
    expect(layout.keys.map((placement) => placement.button.render(placement.button.initialState))).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "a" },
    ]);
  });
});
