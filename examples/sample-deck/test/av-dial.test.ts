/**
 * The AV dial adjusts the volume until pressed, then the brightness, and
 * back on the next press. Proven on the headless deck with the layout
 * mounted as the deck would mount it and recorders supplied in place of the
 * audio and display controls: the transitions and the sink calls below are
 * written by hand from the flow as it is written, not read back from a run.
 */
import { createHeadlessDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { avDial } from "../src/flows/av-dial.js";
import layout from "../src/layout.js";

/** The dial the layout places the AV dial on: a stand-in is addressed by where it sits. */
const AV_DIAL = 0;

/** The layout on a headless deck, with the audio and display controls replaced by recorders. */
function deckWithRecorders() {
  const audio: number[] = [];
  const display: number[] = [];
  const deck = createHeadlessDeck(layout, {
    actions: [
      {
        dial: AV_DIAL,
        actions: {
          volume: {
            set: (value: number) => {
              audio.push(value);
            },
          },
          brightness: {
            set: (value: number) => {
              display.push(value);
            },
          },
        },
      },
    ],
  });
  return { dial: deck.dial(avDial), audio, display };
}

describe("the AV dial", () => {
  it("starts on volume at 50 and shows that on the strip", () => {
    const { dial, audio, display } = deckWithRecorders();
    expect(dial.surfaces).toEqual([{ strip: { type: "text", text: "volume\n50" } }]);
    expect(audio).toEqual([]);
    expect(display).toEqual([]);
  });

  it("adjusts the volume by the turn's ticks and tells the audio control each new value", () => {
    const { dial, audio, display } = deckWithRecorders();
    expect(dial.rotate(3)).toEqual({ strip: { type: "text", text: "volume\n53" } });
    expect(dial.rotate(-5)).toEqual({ strip: { type: "text", text: "volume\n48" } });
    expect(audio).toEqual([53, 48]);
    expect(display).toEqual([]);
  });

  it("switches to brightness on a press, adjusts that from 80, and comes back to volume where it left it", () => {
    const { dial, audio, display } = deckWithRecorders();
    dial.rotate(2);
    expect(dial.press()).toEqual({ strip: { type: "text", text: "brightness\n80" } });
    expect(dial.rotate(-10)).toEqual({ strip: { type: "text", text: "brightness\n70" } });
    expect(dial.press()).toEqual({ strip: { type: "text", text: "volume\n52" } });
    expect(audio).toEqual([52]);
    expect(display).toEqual([70]);
  });

  it("stops at the ends of the range and says nothing to a control that did not change", () => {
    const { dial, audio } = deckWithRecorders();
    dial.rotate(60);
    expect(dial.surfaces.at(-1)).toEqual({ strip: { type: "text", text: "volume\n100" } });
    dial.rotate(1);
    expect(audio).toEqual([100]);
  });

  it("records every action by its name on the flow, for a test that reads the deck's record instead of its own", () => {
    const { dial } = deckWithRecorders();
    dial.rotate(1);
    dial.press();
    dial.rotate(-1);
    expect(dial.fired).toEqual([
      { action: "volume.set", payload: 51 },
      { action: "brightness.set", payload: 79 },
    ]);
  });
});
