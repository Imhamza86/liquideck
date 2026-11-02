/**
 * The headless surface records every render description a button emits, the
 * mount render first, and hands back each event's description directly.
 */
import { LONG_PRESS_MS, defineButton, defineEffect } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessSurface } from "../src/index.js";

/** A button whose text is the number of events it has received. */
const tally = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

/** An effect whose text is the whole milliseconds since it started. */
const ticker = defineEffect({
  name: "ticker",
  frame: (_params: Record<string, never>, timeMs) => ({ type: "text", text: String(Math.floor(timeMs)) }),
});

/** A button that animates until tapped, then shows a still frame. */
const blinker = defineButton({
  initialState: true,
  onInput: (animating) => !animating,
  render: (animating) => (animating ? { type: "effect", effect: ticker, params: {} } : { type: "text", text: "still" }),
});

describe("createHeadlessSurface", () => {
  it("renders the button once at mount", () => {
    const surface = createHeadlessSurface(tally);
    expect(surface.renders).toEqual([{ type: "text", text: "0" }]);
  });

  it("returns each event's description and appends it to renders", () => {
    const surface = createHeadlessSurface(tally);
    expect(surface.deliver({ type: "tap" })).toEqual({ type: "text", text: "1" });
    expect(surface.deliver({ type: "tap" })).toEqual({ type: "text", text: "2" });
    expect(surface.renders).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "1" },
      { type: "text", text: "2" },
    ]);
  });

  it("mounts a fresh instance each time", () => {
    const first = createHeadlessSurface(tally);
    first.deliver({ type: "tap" });
    const second = createHeadlessSurface(tally);
    expect(second.renders).toEqual([{ type: "text", text: "0" }]);
  });

  it("starts its clock at 0 with no frames until time advances", async () => {
    const surface = createHeadlessSurface(tally);
    expect(surface.frames).toEqual([]);
    await surface.advance(0);
    expect(surface.frames).toEqual([{ type: "text", text: "0" }]);
  });

  it("records an effect's frames at the times the test advances to", async () => {
    const surface = createHeadlessSurface(blinker);
    expect(surface.renders).toEqual([{ type: "effect", effect: ticker, params: {} }]);
    await surface.advance(0);
    await surface.advance(50);
    await surface.advance(50);
    expect(surface.frames).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "50" },
      { type: "text", text: "100" },
    ]);
  });

  it("refuses to move the clock backwards", async () => {
    const surface = createHeadlessSurface(blinker);
    await surface.advance(10);
    expect(() => surface.advance(-1)).toThrow(RangeError);
    expect(() => surface.advance(Number.NaN)).toThrow(RangeError);
    expect(surface.frames).toHaveLength(1);
  });

  it("keeps renders as the controller's record and frames as the viewer's", async () => {
    const surface = createHeadlessSurface(blinker);
    await surface.advance(0);
    surface.deliver({ type: "tap" });
    await surface.advance(10);
    expect(surface.renders).toHaveLength(2);
    expect(surface.renders[1]).toEqual({ type: "text", text: "still" });
    expect(surface.frames).toEqual([
      { type: "text", text: "0" },
      { type: "text", text: "still" },
    ]);
    await surface.advance(1000);
    expect(surface.frames).toHaveLength(2);
  });
});

describe("createHeadlessSurface presses measured on the clock", () => {
  /** A button whose text lists the kinds of event it has received. */
  const kinds = defineButton({
    initialState: [] as readonly string[],
    onInput: (seen, event) => [...seen, event.type],
    render: (seen) => ({ type: "text", text: seen.join(",") }),
  });

  it("delivers a tap when the key comes up one ms under the threshold", async () => {
    const surface = createHeadlessSurface(kinds);
    surface.down();
    await surface.advance(LONG_PRESS_MS - 1);
    expect(surface.up()).toEqual({ type: "text", text: "tap" });
  });

  it("delivers a hold when the key comes up at the threshold", async () => {
    const surface = createHeadlessSurface(kinds);
    surface.down();
    await surface.advance(LONG_PRESS_MS);
    expect(surface.up()).toEqual({ type: "text", text: "hold" });
  });

  it("delivers nothing while the key is down, and measures each press from its own down", async () => {
    const surface = createHeadlessSurface(kinds);
    surface.down();
    await surface.advance(LONG_PRESS_MS + 1);
    expect(surface.renders).toEqual([{ type: "text", text: "" }]);
    surface.up();
    surface.down();
    await surface.advance(10);
    expect(surface.up()).toEqual({ type: "text", text: "hold,tap" });
  });

  it("refuses to let a key up that is not down", () => {
    const surface = createHeadlessSurface(kinds);
    expect(() => surface.up()).toThrow(RangeError);
  });
});

describe("createHeadlessSurface with a button that fires actions", () => {
  /** A key that opens its app on a hold. */
  const opener = defineButton({
    actions: { open: "string" },
    initialState: 0,
    onInput: (taps, event, act) => {
      if (event.type === "hold") act.open("past due");
      return event.type === "tap" ? taps + 1 : taps;
    },
    render: (taps) => ({ type: "text", text: String(taps) }),
  });

  it("records what the button fired, with recorders in place of sinks nobody bound", () => {
    const surface = createHeadlessSurface(opener);
    surface.deliver({ type: "tap" });
    expect(surface.fired).toEqual([]);
    surface.deliver({ type: "hold" });
    expect(surface.fired).toEqual([{ action: "open", payload: "past due" }]);
  });

  it("records nothing for a button that declares no actions", () => {
    const surface = createHeadlessSurface(tally);
    surface.deliver({ type: "tap" });
    expect(surface.fired).toEqual([]);
  });
});
