/**
 * The AV dial adjusts the volume until pressed, then the brightness, and
 * back on the next press. Proven on the headless deck with the layout
 * mounted as the deck would mount it, its sinks recorded by the deck in
 * place of the audio and display controls: the transitions and the values
 * each control is told below are
 * written by hand from the flow as it is written, not read back from a run.
 */
import { createHeadlessDeck, type FiredAction } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { avDial } from "../src/flows/av-dial.js";
import layout from "../src/layout.js";

/** The layout on a headless deck, and the AV dial on it. */
function avDialOnDeck() {
  return { dial: createHeadlessDeck(layout).dial(avDial) };
}

/** The values fired under one action, in order: what the control bound to that action is told. */
function told(fired: readonly FiredAction[], action: "volume.set" | "brightness.set") {
  return fired.filter((event) => event.action === action).map((event) => event.payload);
}

describe("the AV dial", () => {
  it("starts on volume at 50 and shows that on the strip", () => {
    const { dial } = avDialOnDeck();
    expect(dial.surfaces).toEqual([{ strip: { type: "text", text: "volume\n50" } }]);
    expect(told(dial.fired, "volume.set")).toEqual([]);
    expect(told(dial.fired, "brightness.set")).toEqual([]);
  });

  it("adjusts the volume by the turn's ticks and tells the audio control each new value", () => {
    const { dial } = avDialOnDeck();
    expect(dial.rotate(3)).toEqual({ strip: { type: "text", text: "volume\n53" } });
    expect(dial.rotate(-5)).toEqual({ strip: { type: "text", text: "volume\n48" } });
    expect(told(dial.fired, "volume.set")).toEqual([53, 48]);
    expect(told(dial.fired, "brightness.set")).toEqual([]);
  });

  it("switches to brightness on a press, adjusts that from 80, and comes back to volume where it left it", () => {
    const { dial } = avDialOnDeck();
    dial.rotate(2);
    expect(dial.press()).toEqual({ strip: { type: "text", text: "brightness\n80" } });
    expect(dial.rotate(-10)).toEqual({ strip: { type: "text", text: "brightness\n70" } });
    expect(dial.press()).toEqual({ strip: { type: "text", text: "volume\n52" } });
    expect(told(dial.fired, "volume.set")).toEqual([52]);
    expect(told(dial.fired, "brightness.set")).toEqual([70]);
  });

  it("stops at the ends of the range and says nothing to a control that did not change", () => {
    const { dial } = avDialOnDeck();
    dial.rotate(60);
    expect(dial.surfaces.at(-1)).toEqual({ strip: { type: "text", text: "volume\n100" } });
    dial.rotate(1);
    expect(told(dial.fired, "volume.set")).toEqual([100]);
  });

  it("records every action by its name on the flow, for a test that reads the deck's record instead of its own", () => {
    const { dial } = avDialOnDeck();
    dial.rotate(1);
    dial.press();
    dial.rotate(-1);
    expect(dial.fired).toEqual([
      { action: "volume.set", payload: 51 },
      { action: "brightness.set", payload: 79 },
    ]);
  });
});
