/**
 * A data button on the headless surface: before the first data its render
 * gets nothing, after data it gets the data, and after a failure the last
 * data is marked stale. A press fires its action and changes nothing the
 * key shows.
 */
import { defineDataButton } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessSurface } from "../src/index.js";

/** A key showing the past-due count, opening OmniFocus on a hold. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { open: "string" },
  onPress: (press, act) => {
    if (press.type === "hold") act.open("past due");
  },
  render: (counts, { stale }) => ({ type: "text", text: counts === undefined ? "nothing yet" : `${String(counts.pastDue)}${stale ? " (stale)" : ""}` }),
});

describe("a data button on the headless surface", () => {
  it("renders nothing-yet at mount, the data once it arrives, and the last data stale after a failure", () => {
    const surface = createHeadlessSurface(pastDue);
    surface.deliver({ type: "data", data: { pastDue: 3, dueToday: 5 } });
    surface.deliver({ type: "failure", message: "OmniFocus is not running" });
    expect(surface.renders).toEqual([
      { type: "text", text: "nothing yet" },
      { type: "text", text: "3" },
      { type: "text", text: "3 (stale)" },
    ]);
  });

  it("fires its action on a hold and changes nothing it renders", () => {
    const surface = createHeadlessSurface(pastDue);
    surface.deliver({ type: "data", data: { pastDue: 3 } });
    expect(surface.deliver({ type: "hold" })).toEqual({ type: "text", text: "3" });
    expect(surface.deliver({ type: "tap" })).toEqual({ type: "text", text: "3" });
    expect(surface.fired).toEqual([{ action: "open", payload: "past due" }]);
  });
});
