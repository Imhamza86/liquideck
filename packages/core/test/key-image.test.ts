/**
 * The key renderer turns a description into a base64 SVG data URL, the one
 * image form the Stream Deck app renders (`findings/03-dials-and-touch-strip.md`),
 * and does so deterministically.
 *
 * @see https://developer.mozilla.org/en-US/docs/Web/URI/Schemes/data
 */
import { describe, expect, it } from "vitest";

import { renderKeyImage } from "../src/index.js";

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
    expect(svg).toContain(">1</text>");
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
    expect(svg).toContain(">héllo ✓</text>");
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
});
