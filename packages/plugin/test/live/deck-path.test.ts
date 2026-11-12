/**
 * The PATH a deck's code receives: the system directories first, then the
 * usual user tool directories, with the home directory expanded.
 */
import { describe, expect, it } from "vitest";

import { deckPath } from "../../src/live/deck-path.js";

describe("deckPath", () => {
  it("lists the system directories, then the user tool directories, in order, with the home expanded", () => {
    expect(deckPath("/Users/sentinel")).toBe("/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin:/Users/sentinel/.local/bin:/Users/sentinel/.cargo/bin");
  });

  it("puts the system directories before any user tool directory so a system binary wins", () => {
    const entries = deckPath("/Users/sentinel").split(":");
    expect(entries.slice(0, 4)).toEqual(["/usr/bin", "/bin", "/usr/sbin", "/sbin"]);
  });

  it("keeps directories that do not exist and replaces only the user directories when injected", () => {
    expect(deckPath("/nonexistent", ["/also/nonexistent"])).toBe("/usr/bin:/bin:/usr/sbin:/sbin:/also/nonexistent");
  });
});
