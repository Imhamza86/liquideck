/** Physical profile dependencies exclude logical page names and strip usage. */
import { expect, it } from "vitest";
import { profileDifference, type ProfileKey } from "../../src/live/live-folder.js";

const installed: ProfileKey = { deviceType: 13, pageCount: 2, name: "Deck" };
it.each([
  [{ deviceType: 1 }, /device/],
  [{ pageCount: 3 }, /adds.*pages/],
  [{ pageCount: 1 }, /removes.*pages/],
  [{ name: "Other" }, /profile name/],
] as const)("names the profile change %j", (change, reason) => {
  expect(profileDifference(installed, { ...installed, ...change })).toMatch(reason);
});
it("same-count names, order and dial use are code-only dependencies", () => { expect(profileDifference(installed, { ...installed })).toBeUndefined(); });
it("never accepts a name-based profile key under the index contract", () => {
  const old = { deviceType: 13, pages: ["Home", "Work"], dials: false, name: "Deck" };
  // Metadata is untrusted JSON; a forged new protocol must not turn old settings into index settings.
  expect(profileDifference(old as unknown as ProfileKey, installed)).toMatch(/reinstall/);
});
