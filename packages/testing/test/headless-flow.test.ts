/**
 * The headless flow drives a flow with dial events and records the surfaces
 * and the actions that come out, with recorders in place of the sinks; on a
 * headless deck a dial's flow fires into the sinks the test supplied for
 * that dial, or the layout's own, and records either way.
 */
import { LONG_PRESS_MS, STREAM_DECK_PLUS_XL, defineFlow, defineLayout, level } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, createHeadlessFlow } from "../src/index.js";

/** Which level the dial turns. */
type Mode = "volume" | "brightness";
const startMode = "volume" as Mode;

/** The mode-switching dial. */
const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});

/** A flow of its own with an action and no children. */
const announcer = defineFlow({
  actions: { say: "string" },
  initialState: 0,
  onEvent: (n, event, act) => {
    if (event.type === "press") {
      act.say(`pressed ${String(n + 1)}`);
      return n + 1;
    }
    return n;
  },
  surface: (n) => ({ strip: { type: "text", text: String(n) } }),
});

describe("createHeadlessFlow", () => {
  it("takes the surface once at mount", () => {
    const dial = createHeadlessFlow(avDial);
    expect(dial.surfaces).toEqual([{ strip: { type: "text", text: "volume\n50" } }]);
    expect(dial.fired).toEqual([]);
  });

  it("records each turn's surface and the child's action under the child's name", () => {
    const dial = createHeadlessFlow(avDial);
    expect(dial.rotate(3)).toEqual({ strip: { type: "text", text: "volume\n53" } });
    expect(dial.surfaces).toHaveLength(2);
    expect(dial.fired).toEqual([{ action: "volume.set", payload: 53 }]);
  });

  it("records a press and routes the next turn to the other level", () => {
    const dial = createHeadlessFlow(avDial);
    dial.press();
    dial.rotate(-2);
    expect(dial.surfaces.at(-1)).toEqual({ strip: { type: "text", text: "brightness\n78" } });
    expect(dial.fired).toEqual([{ action: "brightness.set", payload: 78 }]);
  });

  it("records a flow's own actions by name", () => {
    const dial = createHeadlessFlow(announcer);
    dial.press();
    dial.press();
    expect(dial.fired).toEqual([
      { action: "say", payload: "pressed 1" },
      { action: "say", payload: "pressed 2" },
    ]);
  });

  it("delivers any event, and keeps frames as the viewer's record once time advances", async () => {
    const dial = createHeadlessFlow(avDial);
    dial.deliver({ type: "rotate", ticks: 1 });
    expect(dial.frames).toEqual([]);
    await dial.advance(0);
    expect(dial.frames).toEqual([{ type: "text", text: "volume\n51" }]);
  });

  it("mounts a fresh instance each time", () => {
    const first = createHeadlessFlow(avDial);
    first.press();
    expect(createHeadlessFlow(avDial).surfaces[0]).toEqual({ strip: { type: "text", text: "volume\n50" } });
  });
});

describe("createHeadlessDeck dials", () => {
  const noop = (value: number): number => value;

  /** The dial on dial 2 with the layout's own sinks recording into `layoutHeard`. */
  function withDial() {
    const layoutHeard: number[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      flows: [
        {
          flow: avDial,
          dial: 2,
          actions: {
            volume: {
              set: (value: number) => {
                layoutHeard.push(value);
              },
            },
            brightness: { set: noop },
          },
        },
      ],
    });
    return { layout, layoutHeard };
  }

  it("fires the layout's own sinks when none are supplied, and records the actions too", () => {
    const { layout, layoutHeard } = withDial();
    const deck = createHeadlessDeck(layout);
    deck.dial(2).rotate(4);
    expect(layoutHeard).toEqual([54]);
    expect(deck.dial(2).fired).toEqual([{ action: "volume.set", payload: 54 }]);
  });

  it("fires supplied sinks in place of the layout's for that dial", () => {
    const { layout, layoutHeard } = withDial();
    const supplied: number[] = [];
    const deck = createHeadlessDeck(layout, {
      actions: [
        {
          dial: 2,
          actions: {
            volume: {
              set: (value: number) => {
                supplied.push(value);
              },
            },
            brightness: { set: noop },
          },
        },
      ],
    });
    deck.dial(2).rotate(-1);
    expect(supplied).toEqual([49]);
    expect(layoutHeard).toEqual([]);
    expect(deck.dial(2).fired).toEqual([{ action: "volume.set", payload: 49 }]);
  });

  it("returns the same dial on every call and knows nothing about dials without a flow", () => {
    const { layout } = withDial();
    const deck = createHeadlessDeck(layout);
    expect(deck.dial(2)).toBe(deck.dial(2));
    expect(() => deck.dial(0)).toThrow(RangeError);
  });

  it("refuses sinks supplied for a dial no flow sits on", () => {
    const { layout } = withDial();
    expect(() => createHeadlessDeck(layout, { actions: [{ dial: 0, actions: {} }] })).toThrow(RangeError);
  });

  it("runs the dial's slice on the deck's clock beside the keys", async () => {
    const { layout } = withDial();
    const deck = createHeadlessDeck(layout);
    deck.dial(2).press();
    await deck.advance(0);
    expect(deck.dial(2).frames).toEqual([{ type: "text", text: "brightness\n80" }]);
  });
});

describe("createHeadlessFlow presses measured on the clock", () => {
  it("delivers a press when the dial comes up under the threshold, which switches the mode", async () => {
    const dial = createHeadlessFlow(avDial);
    dial.down();
    await dial.advance(LONG_PRESS_MS - 1);
    expect(dial.up()).toEqual({ strip: { type: "text", text: "brightness\n80" } });
  });

  it("delivers a hold when the dial comes up at the threshold, which this dial ignores", async () => {
    const dial = createHeadlessFlow(avDial);
    dial.down();
    await dial.advance(LONG_PRESS_MS);
    expect(dial.up()).toEqual({ strip: { type: "text", text: "volume\n50" } });
    expect(dial.surfaces).toHaveLength(2);
  });

  it("hands a hold to a flow that asks for it", async () => {
    const holder = defineFlow({
      actions: { say: "string" },
      initialState: 0,
      onEvent: (n, event, act) => {
        if (event.type === "hold") act.say("held");
        return n;
      },
      surface: (n) => ({ strip: { type: "text", text: String(n) } }),
    });
    const dial = createHeadlessFlow(holder);
    dial.down();
    await dial.advance(LONG_PRESS_MS + 1);
    dial.up();
    expect(dial.fired).toEqual([{ action: "say", payload: "held" }]);
  });

  it("refuses to let a dial up that is not down", () => {
    const dial = createHeadlessFlow(avDial);
    expect(() => dial.up()).toThrow(RangeError);
  });
});
