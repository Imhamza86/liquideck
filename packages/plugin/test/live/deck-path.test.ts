/**
 * The PATH a deck's code receives: the system directories first, then the
 * usual user tool directories, with the home directory expanded.
 */
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";
import { describe, expect, it, vi } from "vitest";

import { deckEnvironment, deckPath } from "../../src/live/deck-path.js";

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

  it("leaves out the directories under a home that is not an absolute path rather than add relative ones", () => {
    expect(deckPath("")).toBe("/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin");
  });
});

describe("deckEnvironment", () => {
  const SYSTEM = "/usr/bin:/bin:/usr/sbin:/sbin";

  it("expands the user directories under the environment's HOME and keeps every other variable", () => {
    const env = deckEnvironment({ HOME: "/Users/sentinel", OTHER: "kept", PATH: "/replaced" });
    expect(env["PATH"]).toBe(`${SYSTEM}:/opt/homebrew/bin:/usr/local/bin:/Users/sentinel/.local/bin:/Users/sentinel/.cargo/bin`);
    expect(env["OTHER"]).toBe("kept");
    expect(env["HOME"]).toBe("/Users/sentinel");
  });

  it("takes the home from the operating system when the environment has no HOME, and does not invent one", () => {
    const env = deckEnvironment({ OTHER: "kept" });
    expect(env["PATH"]).toBe(deckPath(homedir()));
    expect(env["PATH"]).toContain(join(homedir(), ".local/bin"));
    expect(env["HOME"]).toBeUndefined();
  });

  it("starts from the app's own environment when none is given, keeping all of it", () => {
    vi.stubEnv("LIQUIDECK_DECK_PATH_SENTINEL", "from-app");
    vi.stubEnv("HOME", "/Users/sentinel");
    try {
      const env = deckEnvironment(undefined);
      expect(env["LIQUIDECK_DECK_PATH_SENTINEL"]).toBe("from-app");
      expect(env["PATH"]).toBe(`${SYSTEM}:/opt/homebrew/bin:/usr/local/bin:/Users/sentinel/.local/bin:/Users/sentinel/.cargo/bin`);
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it("leaves the home-based directories out when HOME is empty, so no entry is relative", () => {
    const entries = (deckEnvironment({ HOME: "" })["PATH"] ?? "").split(":");
    expect(entries).toEqual(["/usr/bin", "/bin", "/usr/sbin", "/sbin", "/opt/homebrew/bin", "/usr/local/bin"]);
    expect(entries.every(entry => isAbsolute(entry))).toBe(true);
  });
});
