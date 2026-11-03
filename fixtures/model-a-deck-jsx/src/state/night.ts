/**
 * Night mode: on from a tap until the next tap or 08:00. It is UI state,
 * Mike's call: losing it on an unplug is acceptable, and it changes nothing
 * in the world. As data it would be a Focus mode the toggle sets through a
 * Shortcut and a source reads back, so Night would survive a replug and
 * follow the Mac's own schedule.
 */
import { state } from "@liquideck/core/next";
import { nextMorning } from "../shared/domain.js";

export const night = state({
  initial: { on: false, until: undefined as Date | undefined },
  on: {
    toggle: (night, { now }) => (night.on ? { on: false, until: undefined } : { on: true, until: nextMorning(now) }),
  },
  expires: (night) => night.until,
});
