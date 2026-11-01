/**
 * The overlay: the one place every surface resolves a flow's keys to slots.
 * While a flow lists keys the whole region is its, unlisted slots are blank,
 * and a surface with no keys gives every slot back. The expected slots below
 * are worked by hand from the region's top-left corner, never read back from
 * the overlay.
 */
import { describe, expect, it } from "vitest";

import { BLANK_KEY, HOME_KEY, STREAM_DECK_PLUS_XL, createOverlay, defineButton, defineFlow, defineLayout } from "../src/index.js";
import type { FlowSurface, RegionPlacement } from "../src/index.js";

const counter = defineButton({
  initialState: 0,
  onInput: (n) => n + 1,
  render: (n) => ({ type: "text", text: String(n) }),
});

/** What a flow shows before it is told otherwise: nothing. */
const nothing: FlowSurface = {};

/** A flow whose surface is whatever the test hands it; its state is the surface. */
const echo = defineFlow({
  initialState: nothing,
  onEvent: (surface) => surface,
  surface: (surface) => surface,
});

/** Home at row 1, column 3; region row 1, columns 4 to 6 with a counter under column 5. */
const placement = {
  flow: echo,
  home: { row: 1, column: 3 },
  region: { from: { row: 1, column: 4 }, to: { row: 1, column: 6 } },
  actions: {},
} satisfies RegionPlacement;

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [{ slot: { row: 1, column: 5 }, button: counter }],
  flows: [placement],
});

const text = (text: string) => ({ type: "text", text }) as const;

describe("createOverlay", () => {
  it("starts with each flow holding its home key alone, blank, and nothing else", () => {
    const overlay = createOverlay(layout);
    expect(overlay.at({ row: 1, column: 3 })).toEqual({ placement, key: HOME_KEY, frame: BLANK_KEY });
    expect(overlay.at({ row: 1, column: 4 })).toBeUndefined();
    expect(overlay.at({ row: 1, column: 5 })).toBeUndefined();
    expect(overlay.find(placement, HOME_KEY)).toEqual({ row: 1, column: 3 });
  });

  it("lays keys over the region from its top-left corner and blanks the slots nothing is listed on", () => {
    const overlay = createOverlay(layout);
    const changes = overlay.apply(placement, {
      home: text("close"),
      keys: [
        { at: { row: 0, column: 0 }, key: "a", show: text("A") },
        { at: { row: 0, column: 2 }, key: "c", show: text("C") },
      ],
    });
    // Home first, then the region in reading order: columns 4, 5, 6 of row 1.
    expect(changes).toEqual([
      { slot: { row: 1, column: 3 }, frame: text("close") },
      { slot: { row: 1, column: 4 }, frame: text("A") },
      { slot: { row: 1, column: 5 }, frame: BLANK_KEY },
      { slot: { row: 1, column: 6 }, frame: text("C") },
    ]);
    expect(overlay.at({ row: 1, column: 4 })).toEqual({ placement, key: "a", frame: text("A") });
    expect(overlay.at({ row: 1, column: 5 })).toEqual({ placement, key: undefined, frame: BLANK_KEY });
    expect(overlay.find(placement, "c")).toEqual({ row: 1, column: 6 });
    expect(overlay.find(placement, "b")).toBeUndefined();
  });

  it("gives every region slot back when the surface lists no keys, keeping the home", () => {
    const overlay = createOverlay(layout);
    overlay.apply(placement, { home: text("close"), keys: [{ at: { row: 0, column: 1 }, key: "b", show: text("B") }] });
    const changes = overlay.apply(placement, { home: text("open") });
    expect(changes).toEqual([
      { slot: { row: 1, column: 3 }, frame: text("open") },
      { slot: { row: 1, column: 4 }, frame: undefined },
      { slot: { row: 1, column: 5 }, frame: undefined },
      { slot: { row: 1, column: 6 }, frame: undefined },
    ]);
    expect(overlay.at({ row: 1, column: 5 })).toBeUndefined();
    expect(overlay.at({ row: 1, column: 3 })).toEqual({ placement, key: HOME_KEY, frame: text("open") });
    expect(overlay.find(placement, "b")).toBeUndefined();
  });

  it("shows a blank home when the surface names none", () => {
    const overlay = createOverlay(layout);
    expect(overlay.apply(placement, {})).toEqual([{ slot: { row: 1, column: 3 }, frame: BLANK_KEY }]);
  });

  it("refuses a key outside the region", () => {
    const overlay = createOverlay(layout);
    expect(() => overlay.apply(placement, { keys: [{ at: { row: 0, column: 3 }, key: "d", show: text("D") }] })).toThrow(/"d" at row 0, column 3 lies outside/);
    expect(() => overlay.apply(placement, { keys: [{ at: { row: 1, column: 0 }, key: "e", show: text("E") }] })).toThrow(/outside the region/);
  });

  it("refuses two keys on one position, two keys of one name, and a key named like the home", () => {
    const overlay = createOverlay(layout);
    const a = { at: { row: 0, column: 0 }, key: "a", show: text("A") };
    expect(() => overlay.apply(placement, { keys: [a, { ...a, key: "b" }] })).toThrow(/two keys at row 0, column 0/);
    expect(() => overlay.apply(placement, { keys: [a, { ...a, at: { row: 0, column: 1 } }] })).toThrow(/two keys named "a"/);
    expect(() => overlay.apply(placement, { keys: [{ ...a, key: HOME_KEY }] })).toThrow(/names a key "home"/);
  });

  it("leaves the overlay as it was when a surface is refused", () => {
    const overlay = createOverlay(layout);
    overlay.apply(placement, { keys: [{ at: { row: 0, column: 0 }, key: "a", show: text("A") }] });
    expect(() => overlay.apply(placement, { keys: [{ at: { row: 0, column: 9 }, key: "z", show: text("Z") }] })).toThrow(RangeError);
    expect(overlay.at({ row: 1, column: 4 })).toEqual({ placement, key: "a", frame: text("A") });
  });

  it("refuses a placement the layout does not hold", () => {
    const overlay = createOverlay(layout);
    expect(() => overlay.apply({ ...placement }, {})).toThrow(/not put on keys/);
  });

  it("keeps two flows' slots apart", () => {
    const other = { ...placement, home: { row: 2, column: 0 }, region: { from: { row: 2, column: 1 }, to: { row: 3, column: 2 } } };
    const overlay = createOverlay({ ...layout, flows: [placement, other] });
    overlay.apply(other, { keys: [{ at: { row: 1, column: 1 }, key: "q", show: text("Q") }] });
    // Row 1 of the other's region is deck row 3; column 1 of it is deck column 2.
    expect(overlay.at({ row: 3, column: 2 })).toEqual({ placement: other, key: "q", frame: text("Q") });
    expect(overlay.at({ row: 2, column: 1 })).toEqual({ placement: other, key: undefined, frame: BLANK_KEY });
    expect(overlay.at({ row: 1, column: 4 })).toBeUndefined();
    expect(overlay.find(placement, "q")).toBeUndefined();
  });
});
