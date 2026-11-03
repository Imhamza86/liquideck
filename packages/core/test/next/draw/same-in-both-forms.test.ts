/**
 * The two frame forms mean exactly the same. A picture written in JSX
 * (here as the calls the `react-jsx` transform compiles it to) and the same
 * picture written as object constructors and node literals build equal
 * trees, compared strictly, so no `undefined`-valued key or array-versus-
 * single-child difference separates them.
 *
 * The pictures are the v2 deck's own: the toast on the strip, the gauge's
 * meter with its conditional arc, and the Work page key's breathing words.
 *
 * @see https://www.typescriptlang.org/tsconfig/#jsxImportSource
 */
import { describe, expect, it } from "vitest";

import { Animate, Breathe, Words, type Node } from "../../../src/next/draw/index.js";
import { jsx, jsxs } from "../../../src/next/jsx-runtime.js";

const LEAVES = new Date("2026-11-02T10:40:03");

describe("the toast", () => {
  it("is the same tree as JSX and as Animate({ children: [...] }) with node literals", () => {
    const asJsx = jsxs(Animate, {
      translate: [[0, 0], [0, 100]],
      start: LEAVES,
      duration: 300,
      easing: "in",
      children: [
        jsx("rect", { width: 1200, height: 100, fill: "#3a3a3c" }),
        jsx("text", { x: 24, y: 42, fontSize: 30, fontWeight: "bold", fill: "#ffffff", children: "Build passed" }),
        jsx("text", { x: 1176, y: 42, fontSize: 24, textAnchor: "end", fill: "#ffffff", children: "10:40" }),
      ],
    });
    const asObjects = Animate({
      translate: [[0, 0], [0, 100]],
      start: LEAVES,
      duration: 300,
      easing: "in",
      children: [
        { type: "rect", width: 1200, height: 100, fill: "#3a3a3c" },
        { type: "text", x: 24, y: 42, fontSize: 30, fontWeight: "bold", fill: "#ffffff", children: ["Build passed"] },
        { type: "text", x: 1176, y: 42, fontSize: 24, textAnchor: "end", fill: "#ffffff", children: ["10:40"] },
      ],
    });
    expect(asObjects).toStrictEqual(asJsx);
  });
});

describe("a conditional child", () => {
  const TRACK = { d: "M 40 76 A 60 60 0 0 1 160 76", stroke: "#3a3a3c", strokeWidth: 10, fill: "none" } as const;
  const ARC = { d: "M 40 76 A 60 60 0 0 1 100 16", stroke: "#30d158", strokeWidth: 10, fill: "none" } as const;
  const READING = { x: 100, y: 96, textAnchor: "middle", fontSize: 18, fill: "#ffffff" } as const;

  /** The meter as JSX writes it: `{value > 0 && <path ... />}` between the track and the reading. */
  const meterJsx = (value: number) =>
    jsxs("g", { children: [jsx("path", TRACK), value > 0 && jsx("path", ARC), jsx("text", { ...READING, children: `CPU ${String(value)}%` })] });
  /** The meter as the object form writes it: a spread of a one-element or empty array. */
  const meterObjects = (value: number): Node => ({
    type: "g",
    children: [{ type: "path", ...TRACK }, ...(value > 0 ? [{ type: "path", ...ARC } as const] : []), { type: "text", ...READING, children: [`CPU ${String(value)}%`] }],
  });

  it("is the same tree when the condition holds", () => {
    expect(meterObjects(42)).toStrictEqual(meterJsx(42));
  });

  it("is the same tree when the condition fails and JSX drops the false", () => {
    expect(meterObjects(0)).toStrictEqual(meterJsx(0));
    expect(meterJsx(0).children).toHaveLength(2);
  });
});

describe("a part around one child", () => {
  it("is the same tree whether the child is passed alone or in an array", () => {
    const words = Words({ text: "‹ Work", label: "● 2", color: "#ffffff" });
    const asJsx = jsx(Breathe, { period: 2000, children: jsx(Words, { text: "‹ Work", label: "● 2", color: "#ffffff" }) });
    expect(Breathe({ period: 2000, children: words })).toStrictEqual(asJsx);
    expect(Breathe({ period: 2000, children: [words] })).toStrictEqual(asJsx);
  });

  it("leaves a prop given as undefined off the node, as if it was not given", () => {
    expect(jsx(Words, { text: "Done", label: undefined, glow: undefined })).toStrictEqual(Words({ text: "Done" }));
    expect(Animate({ start: undefined, duration: 300, children: [] })).toStrictEqual({ type: "animate", duration: 300, children: [] });
  });
});
