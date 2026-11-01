/**
 * The key renderer turns a description into a base64 SVG data URL, the one
 * image form the Stream Deck app renders (`findings/03-dials-and-touch-strip.md`),
 * and does so deterministically.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/URI/Schemes/data
 */
import { describe, expect, it } from "vitest";

import { renderKeyImage, renderSliceImage } from "../src/index.js";

const PREFIX = "data:image/svg+xml;base64,";

/** The SVG document inside a rendered key image. */
function decode(image: string): string {
  expect(image.startsWith(PREFIX)).toBe(true);
  return Buffer.from(image.slice(PREFIX.length), "base64").toString("utf8");
}

describe("renderKeyImage", () => {
  it("returns a base64 SVG data URL, never inline SVG", () => {
    const image = renderKeyImage({ type: "text", text: "1" }, 144);
    expect(image.startsWith(PREFIX)).toBe(true);
    expect(image).not.toContain("<svg");
  });

  it("draws the text in an SVG of the requested size", () => {
    const svg = decode(renderKeyImage({ type: "text", text: "1" }, 144));
    expect(svg.startsWith("<svg")).toBe(true);
    expect(svg).toContain('width="144"');
    expect(svg).toContain('height="144"');
    expect(svg).toContain(">1</tspan>");
  });

  it("is deterministic", () => {
    const first = renderKeyImage({ type: "text", text: "42" }, 144);
    const second = renderKeyImage({ type: "text", text: "42" }, 144);
    expect(first).toBe(second);
  });

  it("gives different text a different image", () => {
    expect(renderKeyImage({ type: "text", text: "1" }, 144)).not.toBe(renderKeyImage({ type: "text", text: "2" }, 144));
  });

  it("escapes characters that would break the SVG", () => {
    const svg = decode(renderKeyImage({ type: "text", text: '<a & "b">' }, 144));
    expect(svg).toContain("&lt;a &amp; &quot;b&quot;&gt;");
    expect(svg.match(/<text/g)).toHaveLength(1);
  });

  it("encodes text outside Latin-1", () => {
    const svg = decode(renderKeyImage({ type: "text", text: "héllo ✓" }, 144));
    expect(svg).toContain(">héllo ✓</tspan>");
  });

  it("shrinks the font for longer text so it fits the key", () => {
    const fontSize = (text: string): number => {
      const svg = decode(renderKeyImage({ type: "text", text }, 144));
      const match = /font-size="(\d+)"/.exec(svg);
      expect(match).not.toBeNull();
      return Number(match?.[1]);
    };
    expect(fontSize("1")).toBeGreaterThan(fontSize("12345"));
    expect(fontSize("12345") * 5 * 0.6).toBeLessThanOrEqual(144);
  });

  it("draws an icon in its colour with a halo whose opacity is the glow", () => {
    const svg = decode(renderKeyImage({ type: "icon", icon: "bell", color: "#ff3b30", glow: 0.5 }, 144));
    expect(svg).toContain('<path');
    expect(svg).toContain('fill="#ff3b30"');
    expect(svg).toContain('stop-opacity="0.5"');
    expect(svg).not.toContain("<text");
  });

  it("gives each glow a different image and clamps glow to 0..1", () => {
    const at = (glow: number): string => renderKeyImage({ type: "icon", icon: "bell", color: "gold", glow }, 144);
    expect(at(0)).not.toBe(at(1));
    expect(at(2)).toBe(at(1));
    expect(at(-1)).toBe(at(0));
  });

  it("escapes a colour that would break the SVG", () => {
    const svg = decode(renderKeyImage({ type: "icon", icon: "bell", color: '"><x', glow: 0 }, 144));
    expect(svg).not.toContain("<x");
  });
});

describe("a ring frame", () => {
  const ring = { type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 } as const;

  /** The SVG `<text>` element carrying the ring's label: the one set in small caps. */
  function labelElement(svg: string): string {
    const match = /<text[^>]*font-variant="small-caps"[^>]*>/.exec(svg);
    expect(match).not.toBeNull();
    return match?.[0] ?? "";
  }

  /** The numeric value of an attribute on one SVG element. */
  function attribute(element: string, name: string): number {
    return Number(new RegExp(`${name}="([\\d.]+)"`).exec(element)?.[1]);
  }

  it("draws a circle stroked in the colour, with the text inside and the label beneath", () => {
    const svg = decode(renderKeyImage(ring, 144));
    expect(svg).toMatch(/<circle[^>]*stroke="#ff3b30"[^>]*fill="none"/);
    expect(svg).toContain(">3</text>");
    expect(svg).toContain(">past due</text>");
    expect(svg).not.toContain("<path");
  });

  it("sets the label in small caps, smaller than the count", () => {
    const svg = decode(renderKeyImage(ring, 144));
    const sizes = [...svg.matchAll(/font-size="(\d+)"/g)].map((match) => Number(match[1]));
    expect(sizes).toHaveLength(2);
    expect(attribute(labelElement(svg), "font-size")).toBe(sizes[1]);
    expect(sizes[1]).toBeLessThan(sizes[0] ?? 0);
  });

  it("puts the label below the ring", () => {
    const svg = decode(renderKeyImage(ring, 144));
    const ringElement = /<circle[^>]*stroke="#ff3b30"[^>]*>/.exec(svg)?.[0] ?? "";
    expect(attribute(labelElement(svg), "y")).toBeGreaterThan(attribute(ringElement, "cy") + attribute(ringElement, "r"));
  });

  it("lights a halo of the colour whose opacity is the glow, and none at rest", () => {
    expect(decode(renderKeyImage(ring, 144))).toContain('stop-color="#ff3b30" stop-opacity="1"');
    expect(decode(renderKeyImage({ ...ring, glow: 0.25 }, 144))).toContain('stop-opacity="0.25"');
    expect(decode(renderKeyImage({ ...ring, glow: 0 }, 144))).toContain('stop-opacity="0"');
  });

  it("draws the ring dimmer at rest than lit, and clamps glow to 0..1", () => {
    const opacityOf = (glow: number): number => {
      const match = /<g opacity="([\d.]+)"/.exec(decode(renderKeyImage({ ...ring, glow }, 144)));
      expect(match).not.toBeNull();
      return Number(match?.[1]);
    };
    expect(opacityOf(0)).toBeLessThan(opacityOf(1));
    expect(opacityOf(0)).toBeGreaterThan(0);
    expect(opacityOf(1)).toBe(1);
    expect(renderKeyImage({ ...ring, glow: 2 }, 144)).toBe(renderKeyImage({ ...ring, glow: 1 }, 144));
    expect(renderKeyImage({ ...ring, glow: -1 }, 144)).toBe(renderKeyImage({ ...ring, glow: 0 }, 144));
  });

  it("shrinks a long count so it stays inside the ring", () => {
    const countSize = (text: string): number => {
      const svg = decode(renderKeyImage({ ...ring, text }, 144));
      return Number(/font-size="(\d+)"/.exec(svg)?.[1]);
    };
    expect(countSize("1234")).toBeLessThan(countSize("3"));
  });

  it("shrinks a long label so it fits the key", () => {
    const labelSize = (label: string): number => attribute(labelElement(decode(renderKeyImage({ ...ring, label }, 144))), "font-size");
    expect(labelSize("past due (stale)")).toBeLessThan(labelSize("past due"));
  });

  it("escapes the text, the label and the colour", () => {
    const svg = decode(renderKeyImage({ type: "ring", color: '"><x', text: "<1>", label: "a & b", glow: 0 }, 144));
    expect(svg).not.toContain("<x");
    expect(svg).toContain(">&lt;1&gt;</text>");
    expect(svg).toContain(">a &amp; b</text>");
  });

  it("is sized by the slice's height and centred in its width on a slice", () => {
    const svg = decode(renderSliceImage(ring, 200, 100));
    expect(svg).toMatch(/<circle[^>]*cx="100"[^>]*stroke="#ff3b30"/);
  });
});

describe("multi-line text", () => {
  it("puts each line of the text on its own line, centred", () => {
    const svg = decode(renderKeyImage({ type: "text", text: "volume\n55" }, 144));
    expect(svg).toContain("<tspan");
    expect(svg).toContain(">volume</tspan>");
    expect(svg).toContain(">55</tspan>");
    expect(svg.match(/<tspan/g)).toHaveLength(2);
  });

  it("shrinks the font so the block of lines fits the height", () => {
    const fontSize = (text: string): number => {
      const match = /font-size="(\d+)"/.exec(decode(renderKeyImage({ type: "text", text }, 144)));
      return Number(match?.[1]);
    };
    expect(fontSize("a\nb")).toBeLessThan(fontSize("a"));
    expect(fontSize("a\nb\nc")).toBeLessThan(fontSize("a\nb"));
  });
});

describe("renderSliceImage", () => {
  it("draws the frame in an SVG of the slice's width and height", () => {
    const svg = decode(renderSliceImage({ type: "text", text: "volume\n55" }, 200, 100));
    expect(svg).toContain('width="200"');
    expect(svg).toContain('height="100"');
    expect(svg).toContain('viewBox="0 0 200 100"');
    expect(svg).toContain(">volume</tspan>");
  });

  it("is deterministic and differs from the key image of the same frame", () => {
    const frame = { type: "text", text: "1" } as const;
    expect(renderSliceImage(frame, 200, 100)).toBe(renderSliceImage(frame, 200, 100));
    expect(renderSliceImage(frame, 200, 100)).not.toBe(renderKeyImage(frame, 144));
  });

  it("sizes an icon by the slice's height and centres it in the width", () => {
    const svg = decode(renderSliceImage({ type: "icon", icon: "bell", color: "#ff0000", glow: 0.5 }, 200, 100));
    expect(svg).toContain('cx="100"');
    expect(svg).toContain('cy="50"');
    expect(svg).toContain(`r="${String(100 * 0.7)}"`);
  });
});
