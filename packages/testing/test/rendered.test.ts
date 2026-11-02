/**
 * A test reads what a key last rendered as the kind its button renders:
 * `rendered` takes the kind and returns that kind's description, so `label`, `text` and
 * `glow` read with no cast or narrowing step, for `toEqual`, `toMatchObject`
 * and `toContain` alike. A field the kind lacks, or a kind no description
 * has, is a compile error, and a key whose last description is of another
 * kind throws, naming both.
 */
import { STREAM_DECK_PLUS_XL, defineButton, defineDataButton, defineLayout, defineSource } from "@liquideck/core";
import type { RingDescription, TextDescription } from "@liquideck/core";
import { describe, expect, expectTypeOf, it } from "vitest";

import { createHeadlessSurface, serving, startHeadlessDeck } from "../src/index.js";

const taskCounts = defineSource({
  name: "task-counts",
  shape: { overdue: "integer" },
  fetch: () => Promise.resolve({ overdue: 3 }),
});

/** A ring showing the overdue count, lit once there is one. */
const overdueRing = defineDataButton({
  accepts: { overdue: "integer" },
  render: (counts, { stale }) => ({
    type: "ring",
    color: "#ff3b30",
    text: counts === undefined ? "…" : String(counts.overdue),
    label: stale ? "overdue (stale)" : "overdue",
    glow: counts === undefined ? 0 : 1,
  }),
});

/** A key that counts taps as text. */
const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [{ slot: { row: 0, column: 0 }, button: overdueRing, source: taskCounts }],
});

describe("rendered", () => {
  it("reads a ring key's label, text and glow with no cast, as the ring's own types", async () => {
    const deck = await startHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 3 })] });
    const ring = deck.key(overdueRing).rendered("ring");

    expectTypeOf(ring).toEqualTypeOf<RingDescription>();
    expectTypeOf(ring.label).toEqualTypeOf<string>();
    expectTypeOf(ring.text).toEqualTypeOf<string>();
    expectTypeOf(ring.glow).toEqualTypeOf<number>();
    expect(ring).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "overdue", glow: 1 });
    expect(ring).toMatchObject({ text: "3", glow: 1 });
    expect(ring.label).toContain("overdue");
    expect(ring.glow).toBe(1);
  });

  it("refuses at compile time a field the kind does not have, and a kind no description has", async () => {
    const deck = await startHeadlessDeck(layout);
    const ring = deck.key(overdueRing).rendered("ring");

    // @ts-expect-error a ring has no icon.
    expect(ring.icon).toBeUndefined();
    // @ts-expect-error a ring has no effect.
    expect(ring.effect).toBeUndefined();
    // @ts-expect-error a text description has no glow.
    expect(createHeadlessSurface(counter).rendered("text").glow).toBeUndefined();
    // @ts-expect-error there is no square kind; the call throws, since the key's last description is a ring.
    expect(() => deck.key(overdueRing).rendered("square")).toThrow(RangeError);
  });

  it("reads a text key's text as its own kind", () => {
    const surface = createHeadlessSurface(counter);
    surface.deliver({ type: "tap" });

    expectTypeOf(surface.rendered("text")).toEqualTypeOf<TextDescription>();
    expect(surface.rendered("text").text).toBe("1");
  });

  it("is the latest description, after every one the key emitted", () => {
    const surface = createHeadlessSurface(counter);
    surface.deliver({ type: "tap" });
    surface.deliver({ type: "tap" });

    expect(surface.rendered("text")).toBe(surface.renders.at(-1));
    expect(surface.rendered("text").text).toBe("2");
  });

  it("throws, naming both kinds, when the key last rendered another kind", () => {
    const surface = createHeadlessSurface(counter);

    expect(() => surface.rendered("ring")).toThrow(new RangeError('The key at 0,0 last rendered a "text" description, not a "ring".'));
  });
});
