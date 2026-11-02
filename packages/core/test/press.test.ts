/**
 * Press gestures: how long a key or a dial was held decides whether the
 * press was short or a hold. The line is the runtime's, one constant every
 * surface measures against, and it sits at the threshold itself: held for
 * exactly the threshold is a hold, one ms less is not.
 */
import { describe, expect, it } from "vitest";

import { LONG_PRESS_MS, isLongPress } from "../src/index.js";

describe("isLongPress", () => {
  it("calls a press one ms under the threshold short", () => {
    expect(isLongPress(LONG_PRESS_MS - 1)).toBe(false);
  });

  it("calls a press held for exactly the threshold a hold", () => {
    expect(isLongPress(LONG_PRESS_MS)).toBe(true);
  });

  it("calls a press one ms over the threshold a hold", () => {
    expect(isLongPress(LONG_PRESS_MS + 1)).toBe(true);
  });

  it("calls an instant press short", () => {
    expect(isLongPress(0)).toBe(false);
  });

  it("holds the threshold at half a second, the common long-press line", () => {
    expect(LONG_PRESS_MS).toBe(500);
  });
});
