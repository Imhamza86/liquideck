/**
 * The clock and Night mode, object form: as ../../../deck/src/keys/time.tsx.
 */
import { Icon, Words, key } from "@liquideck/core/next";
import { PALETTE, clockText, dateText } from "../../../model-a-deck-jsx/src/shared/domain.js";
import { openApp } from "../../../model-a-deck-jsx/src/shared/sources/mac.js";
import { roles } from "../../../model-a-deck-jsx/src/roles.js";
import { night } from "../../../model-a-deck-jsx/src/state/night.js";

export const clockKey = key({
  read: (view) => view.now,
  role: roles.clock,
  show: (now) => Words({ text: clockText(now), label: dateText(now), size: "large" }),
  tap: openApp("com.apple.clock"),
});

export const nightKey = key({
  read: (view) => view.state(night).on,
  role: roles.night,
  show: (on) => Icon({ name: "moon", color: PALETTE.indigo, glow: on ? 1 : 0, label: "night" }),
  tap: night.toggle(),
});
