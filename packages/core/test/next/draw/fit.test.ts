/**
 * Text fitting: the largest font size at which the text wraps at spaces
 * onto the lines allowed, else the smallest size with the text cut by `…`.
 * Widths are estimated at 0.6 × the font size per glyph, so every expected
 * value here is worked out by hand from that rule:
 * glyphs per line = floor(width / (0.6 × size)), and lines in a height
 * = floor((height − size) / (1.2 × size)) + 1.
 *
 * @see https://unicode.org/reports/tr29/ (a glyph is a grapheme cluster)
 */
import { describe, expect, it } from "vitest";

import { fitLine, fitText, lineSize } from "../../../src/next/draw/index.js";

describe("fitText", () => {
  it("keeps a short word on one line at the largest size", () => {
    // 4 glyphs × 0.6 × 32 = 76.8 ≤ 121.
    expect(fitText("Done", { width: 121, height: 120, maxLines: 3, maxSize: 32, minSize: 12 })).toEqual({ lines: ["Done"], fontSize: 32 });
  });

  it("shrinks until the longest word fits, then wraps at spaces", () => {
    // "application" is 11 glyphs: 121 / (0.6 × s) ≥ 11 first holds at s = 18,
    // where a line holds 11 glyphs, so the three words take a line each,
    // and 95 px holds floor((95 − 18) / 21.6) + 1 = 4 lines.
    expect(fitText("Renew passport application", { width: 121, height: 95, maxLines: 3, maxSize: 32, minSize: 12 })).toEqual({
      lines: ["Renew", "passport", "application"],
      fontSize: 18,
    });
  });

  it("puts words on one line while they fit", () => {
    // At 30 a line holds floor(121 / 18) = 6 glyphs: "Go to" (5) | "bed".
    expect(fitText("Go to bed", { width: 121, height: 120, maxLines: 2, maxSize: 30, minSize: 12 })).toEqual({ lines: ["Go to", "bed"], fontSize: 30 });
  });

  it("starts a new line at a newline the author wrote", () => {
    expect(fitText("desk\nwarm", { width: 121, height: 40, maxLines: 2, maxSize: 16, minSize: 10 }).lines).toEqual(["desk", "warm"]);
  });

  it("cuts after the last line allowed, ending it in …, when even the smallest size needs more lines", () => {
    // At 12 a line holds floor(60 / 7.2) = 8 glyphs: "one two" | "three" | "four" | "five".
    expect(fitText("one two three four five", { width: 60, height: 100, maxLines: 2, maxSize: 12, minSize: 12 })).toEqual({
      lines: ["one two", "three…"],
      fontSize: 12,
    });
  });

  it("cuts the last line to make room for … when it is already full", () => {
    // 8 glyphs a line; "abcdefgh" is full, so it becomes "abcdefg…".
    expect(fitText("abcdefgh ijk", { width: 60, height: 12, maxLines: 1, maxSize: 12, minSize: 12 }).lines).toEqual(["abcdefg…"]);
  });

  it("cuts a word too long for a line at the smallest size, rather than breaking it", () => {
    expect(fitText("Supercalifragilistic", { width: 60, height: 12, maxLines: 1, maxSize: 12, minSize: 12 }).lines).toEqual(["Superca…"]);
  });

  it("counts an emoji as one glyph", () => {
    // Two glyphs at 30: 2 × 18 = 36 ≤ 40.
    expect(fitText("👍🏽👍🏽", { width: 40, height: 40, maxLines: 1, maxSize: 30, minSize: 10 })).toEqual({ lines: ["👍🏽👍🏽"], fontSize: 30 });
  });

  it("fits empty text as one empty line", () => {
    expect(fitText("", { width: 100, height: 40, maxLines: 2, maxSize: 20, minSize: 10 })).toEqual({ lines: [""], fontSize: 20 });
  });
});

describe("fitLine and lineSize", () => {
  it("sizes one line to its width, within the bounds", () => {
    // 176 / (9 glyphs × 0.6) = 32.6 → 32; capped at 30.
    expect(lineSize("bright 80", 176, 30, 12)).toBe(30);
    expect(lineSize("bright 80", 176, 40, 12)).toBe(32);
    expect(lineSize("a very long strip line indeed", 176, 40, 12)).toBe(12);
  });

  it("cuts a line too long at its size", () => {
    // 176 / (0.6 × 12) = 24 glyphs.
    expect(fitLine("a very long strip line indeed", 176, 12)).toBe("a very long strip line…");
    expect(fitLine("short", 176, 12)).toBe("short");
  });
});
