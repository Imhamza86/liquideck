/**
 * `fitLine` cuts a line the deck draws itself to a width with `…`, by the
 * widths of Helvetica Bold's glyphs, and returns text that fits unchanged.
 * This is the example `draw-a-key` shows. The widths are in thousandths of
 * the font size: D 722, e 556, s 556, i 278, g 611, n 611, space 278,
 * r 389, v 556, w 778, colon 333.
 *
 * @see https://www.adobe.com/devnet/font/pdfs/5004.AFM_Spec.pdf (AFM `WX`, the advance width)
 */
import { fitLine } from "@liquideck/core";
import { describe, expect, it } from "vitest";

describe("fitLine", () => {
  it("cuts a title to the width left with …", () => {
    // 100 px at 16 is 6250 units. "Design " is 3612 and "rev" adds 389 + 556 + 556 = 1501 → 5113;
    // with … it is 6113 ≤ 6250, but one more glyph, i (278), makes 6391.
    expect(fitLine("Design review: deck layouts", { width: 100, fontSize: 16 })).toBe("Design rev…");
  });

  it("returns a title that fits as it was written", () => {
    // "Design" is 3334 units: 53.3 px at 16.
    expect(fitLine("Design", { width: 100, fontSize: 16 })).toBe("Design");
  });
});
