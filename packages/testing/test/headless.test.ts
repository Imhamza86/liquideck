/**
 * The headless surface records every render description a button emits, the
 * mount render first, and hands back each event's description directly.
 */
import { defineButton } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessSurface } from "../src/index.js";

/** A button whose text is the number of events it has received. */
const tally = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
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
});
