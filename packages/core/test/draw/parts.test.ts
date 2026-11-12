/**
 * The parts, held to the conventions the style and the eval rely on: the
 * part's colour is its paint and text is white unless given a colour; a
 * glow above 0 is a halo (a circle filled with the `halo` radial gradient
 * at the glow's opacity) and a glow of 0 draws none; text is fitted to
 * the key and centred on its line by a baseline 0.35 × the font size below
 * the line's centre; motion starts on the beat; and a part leaves off what
 * was not given.
 *
 * @see https://www.w3.org/TR/SVG2/text.html#TextAnchoringProperties
 */
import { describe, expect, it } from "vitest";

import { exact } from "../../src/clock.js";
import { Animate, Breathe, Icon, Lines, Ring, Words, type Child, type Node } from "../../src/draw/index.js";
import { BASELINE_OFFSET } from "../../src/draw/parts.js";
import { textsOf } from "../../src/draw/texts.js";

/** Every node of a tree, depth first. */
function nodes(tree: Node): readonly Node[] {
  return [tree, ...(tree.children ?? []).flatMap((child: Child) => (typeof child === "string" ? [] : nodes(child)))];
}

/** The circles filled with the halo gradient. */
const halos = (tree: Node) => nodes(tree).filter((node) => node.type === "circle" && node.fill === "url(#halo)");

/** The `text` elements. */
const texts = (tree: Node) => nodes(tree).filter((node) => node.type === "text");

describe("Ring", () => {
  it("shows its text then its label, the ring stroked in its colour", () => {
    const ring = Ring({ color: "#5e5ce6", text: "20:00", label: "focus", glow: 1 });
    expect(textsOf(ring)).toEqual(["20:00", "focus"]);
    expect(nodes(ring).some((node) => node.type === "circle" && node.stroke === "#5e5ce6" && node.fill === "none")).toBe(true);
    expect(texts(ring).map((node) => ("fill" in node ? node.fill : undefined))).toEqual(["#ffffff", "#ffffff"]);
  });

  it("lights a halo at its glow, and draws none at a glow of 0", () => {
    expect(halos(Ring({ color: "#30d158", text: "3", glow: 1 }))).toEqual([expect.objectContaining({ opacity: 1 })]);
    expect(halos(Ring({ color: "#30d158", text: "3", glow: 0.3 }))).toEqual([expect.objectContaining({ opacity: 0.3 })]);
    expect(halos(Ring({ color: "#30d158", text: "0", glow: 0 }))).toEqual([]);
  });

  it("breathes as a whole when given a period, and is still without one", () => {
    const breathing = Ring({ color: "#ff9f0a", text: "4m", glow: 1, breathe: 800 });
    expect(breathing).toMatchObject({ type: "animate", period: 800, opacity: [0.35, 1] });
    expect(nodes(Ring({ color: "#ff9f0a", text: "4m", glow: 1 })).some((node) => node.type === "animate")).toBe(false);
  });

  it("draws a label written over two lines as two lines of one text", () => {
    const ring = Ring({ color: "#0a84ff", text: "4m", label: "liquideck\nasks", glow: 1 });
    expect(textsOf(ring)).toEqual(["4m", "liquideck asks"]);
    expect(nodes(ring).filter((node) => node.type === "tspan")).toHaveLength(2);
  });

  it("makes equal trees from equal props", () => {
    expect(Ring({ color: "#8e8e93", text: "25:00", label: "focus", glow: 0 })).toStrictEqual(Ring({ color: "#8e8e93", text: "25:00", label: "focus", glow: 0, breathe: undefined }));
  });
});

describe("Words", () => {
  it("is white unless given a colour, and in its colour when given one", () => {
    expect(texts(Words({ text: "Tasks" }))).toEqual([expect.objectContaining({ fill: "#ffffff" })]);
    expect(texts(Words({ text: "Ghostty", color: "#5e5ce6" }))).toEqual([expect.objectContaining({ fill: "#5e5ce6" })]);
  });

  it("centres a line by its baseline, not dominant-baseline", () => {
    const [line] = texts(Words({ text: "Done" }));
    if (line?.type !== "text" || line.fontSize === undefined) throw new Error("Words drew no sized text");
    expect(line.y).toBeCloseTo(72 + BASELINE_OFFSET * line.fontSize, 1);
    expect(line).toMatchObject({ x: 72, textAnchor: "middle" });
    expect("dominantBaseline" in line).toBe(false);
  });

  it("wraps long text onto lines of one text element, read back as the text as written", () => {
    const words = Words({ text: "Renew passport application" });
    expect(textsOf(words)).toEqual(["Renew passport application"]);
    expect(nodes(words).filter((node) => node.type === "tspan").length).toBeGreaterThan(1);
  });

  it("cuts text that cannot fit on three lines with …", () => {
    const [shown] = textsOf(Words({ text: "This task title is far too long to fit on a single key at any size at all" }));
    expect(shown?.endsWith("…")).toBe(true);
    expect("This task title is far too long to fit on a single key at any size at all".startsWith(shown?.slice(0, -1).trim() ?? "?")).toBe(true);
  });

  describe("lines", () => {
    const LONG = "This task title is far too long to fit on a single key at any size at all";

    /** The lines the words are drawn on: one per `tspan`, or one when there are none. */
    const linesOf = (tree: Node): readonly string[] => {
      const spans = nodes(tree).filter((node) => node.type === "tspan");
      if (spans.length > 0) return spans.map((span) => (span.children ?? []).filter((child): child is string => typeof child === "string").join(""));
      return textsOf(tree);
    };

    it.each([1, 2, 3] as const)("cuts text that needs more than %i lines to exactly that many, the last ending in …", (lines) => {
      const drawn = linesOf(Words({ text: LONG, lines }));
      expect(drawn).toHaveLength(lines);
      expect(drawn[lines - 1]?.endsWith("…")).toBe(true);
      expect(drawn.slice(0, -1).some((line) => line.endsWith("…"))).toBe(false);
    });

    it.each([1, 2, 3] as const)("leaves text that fits on %i lines as it was written", (lines) => {
      expect(textsOf(Words({ text: "Renew passport", lines }))).toEqual(["Renew passport"]);
      expect(linesOf(Words({ text: "Renew passport", lines })).join(" ")).toBe("Renew passport");
    });

    it("allows three lines when left out", () => {
      expect(linesOf(Words({ text: LONG }))).toEqual(linesOf(Words({ text: LONG, lines: 3 })));
    });

    it("keeps one line to one line even when the text would fit on more at a smaller size", () => {
      expect(linesOf(Words({ text: "Renew passport application", lines: 1 }))).toHaveLength(1);
    });

    it.each([0, 4, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY])("refuses %s, which is not 1, 2 or 3", (lines) => {
      expect(() => Words({ text: "Tasks", lines: lines as 1 })).toThrow(RangeError);
    });
  });

  it("puts its label beneath its text", () => {
    const words = Words({ text: "10:40", label: "Mon 2 Nov", size: "large" });
    expect(textsOf(words)).toEqual(["10:40", "Mon 2 Nov"]);
    const [text, label] = texts(words);
    expect(text?.type === "text" && label?.type === "text" && label.y > text.y).toBe(true);
  });

  it("draws larger at size large than at size small", () => {
    const sizeOf = (size: "large" | "small") => {
      const [line] = texts(Words({ text: "19:15", size }));
      return line?.type === "text" ? line.fontSize : undefined;
    };
    expect(sizeOf("large")).toBeGreaterThan(sizeOf("small") ?? Infinity);
  });

  it("lights a halo in its colour only when given a glow above 0", () => {
    expect(halos(Words({ text: "Done", color: "#30d158", glow: 1 }))).toHaveLength(1);
    expect(halos(Words({ text: "Done", color: "#30d158" }))).toEqual([]);
  });
});

describe("Icon", () => {
  it("draws its shapes in its colour, its mark above and its label beneath", () => {
    const icon = Icon({ name: "bulb", color: "#ffe4ce", glow: 0.8, label: "desk", mark: "◉" });
    expect(textsOf(icon)).toEqual(["◉", "desk"]);
    expect(halos(icon)).toEqual([expect.objectContaining({ opacity: 0.8 })]);
    expect(nodes(icon).some((node) => "fill" in node && node.fill === "#ffe4ce")).toBe(true);
  });

  it("draws every icon the contract names", () => {
    for (const name of ["bell", "moon", "bulb", "bulb-slash", "sun", "mic", "mic-slash", "cup", "speaker", "heart", "padlock"] as const) {
      expect(nodes(Icon({ name, color: "#5e5ce6", glow: 0 })).length).toBeGreaterThan(2);
    }
  });
});

describe("Lines", () => {
  it("shows each line as its own text, in order", () => {
    expect(textsOf(Lines({ lines: ["desk", "bright 80"] }))).toEqual(["desk", "bright 80"]);
  });

  it("draws a tint behind and no tint without one", () => {
    const tinted = Lines({ lines: ["desk"], tint: "#ffe4ce" });
    expect(tinted.children?.[0]).toMatchObject({ type: "rect", width: 200, height: 100, fill: "#ffe4ce" });
    expect(nodes(Lines({ lines: ["desk"] })).some((node) => node.type === "rect")).toBe(false);
  });

  it("draws a bar beneath at its share of the track", () => {
    const bars = nodes(Lines({ lines: ["volume"], bar: 0.5, color: "#30d158" })).filter((node) => node.type === "rect");
    expect(bars).toHaveLength(2);
    const [track, fill] = bars;
    expect(track?.type === "rect" && fill?.type === "rect" && fill.width === track.width / 2).toBe(true);
  });

  it("leaves an empty line undrawn", () => {
    expect(textsOf(Lines({ lines: ["desk", ""] }))).toEqual(["desk"]);
  });
});

describe("Animate and Breathe", () => {
  it("snaps a start to the beat at or after it", () => {
    expect(Animate({ start: new Date("2026-11-02T10:40:00.010Z"), duration: 300 })).toStrictEqual({
      type: "animate",
      start: new Date("2026-11-02T10:40:00.125Z"),
      duration: 300,
    });
  });

  it("keeps an exact start as it is", () => {
    const start = exact(new Date("2026-11-02T10:40:00.010Z"));
    const node = Animate({ start, duration: 300 });
    expect(node.type === "animate" && node.start).toBe(start);
  });

  it("breathes between 0.35 and 1, eased as a sine, once a period", () => {
    const words = Words({ text: "‹ Work" });
    expect(Breathe({ period: 2000, children: words })).toStrictEqual({ type: "animate", period: 2000, opacity: [0.35, 1], easing: "sine", children: [words] });
  });
});

describe("text placement is independent of dominant-baseline (#163)", () => {
  /** A single-line `text`: where it was centred is its `y` less the baseline offset. */
  const centreOf = (line: Node): number => {
    if (line.type !== "text" || line.fontSize === undefined) throw new Error("expected sized text");
    return line.y - BASELINE_OFFSET * line.fontSize;
  };

  it("puts a ring's number at the ring's centre", () => {
    for (const text of ["7", "42", "25:00"]) {
      const ring = Ring({ color: "#30d158", text, glow: 1 });
      const circle = nodes(ring).find((node) => node.type === "circle" && node.fill === "none");
      const [number] = texts(ring);
      if (circle?.type !== "circle" || number === undefined) throw new Error("Ring drew no circle or number");
      expect(centreOf(number)).toBeCloseTo(circle.cy, 1);
    }
  });

  it("puts an icon's label on its line, 0.86 of the key down", () => {
    const [label] = texts(Icon({ name: "bulb", color: "#ffe4ce", glow: 1, label: "desk" }));
    if (label === undefined) throw new Error("Icon drew no label");
    expect(centreOf(label)).toBeCloseTo(0.86 * 144, 1);
  });

  it("centres a lone strip line in the slice's 100 px height", () => {
    const [line] = texts(Lines({ lines: ["desk"] }));
    if (line === undefined) throw new Error("Lines drew no text");
    expect(centreOf(line)).toBeCloseTo(50, 1);
  });

  it("emits no dominantBaseline attribute on any part's text", () => {
    const trees = [Ring({ color: "#30d158", text: "3", label: "past due", glow: 1 }), Icon({ name: "bulb", color: "#fff", glow: 0, label: "x", mark: "◉" }), Words({ text: "Done", label: "x" }), Lines({ lines: ["a", "b"] })];
    for (const tree of trees) {
      for (const node of nodes(tree)) expect("dominantBaseline" in node).toBe(false);
    }
  });
});
