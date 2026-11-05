/** Every reinstall trigger is one of the design's four profile dependencies. */
import { expect, it } from "vitest";
import { profileDifference, type ProfileKey } from "../../src/live/live-folder.js";

const installed: ProfileKey = { deviceType: 13, pages: ["Home", "Work"], dials: false, name: "Deck" };
it.each([
  [{ deviceType: 1 }, /device/],
  [{ pages: ["Home", "Work", "tasks"] }, /adds the page "tasks"/],
  [{ pages: ["Home"] }, /removes the page "Work"/],
  [{ pages: ["Renamed", "Work"] }, /page/],
  [{ pages: ["Work", "Home"] }, /order/],
  [{ dials: true }, /dial/],
  [{ name: "Other" }, /profile name/],
] as const)("names the profile change %j", (change, reason) => {
  expect(profileDifference(installed, { ...installed, ...change })).toMatch(reason);
});
it("code-only changes have no profile difference", () => { expect(profileDifference(installed, { ...installed })).toBeUndefined(); });
