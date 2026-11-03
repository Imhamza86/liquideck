/**
 * The page keys, object form: as ../../../deck/src/keys/pages.tsx.
 */
import { Breathe, Words, key, showPage } from "@liquideck/core/next";
import { NEEDS_ME, PALETTE } from "../../../model-a-deck-jsx/src/shared/domain.js";
import { claude } from "../../../model-a-deck-jsx/src/shared/sources/claude.js";
import { govee } from "../../../model-a-deck-jsx/src/shared/sources/govee.js";
import { roles } from "../../../model-a-deck-jsx/src/roles.js";

export const toHome = key({
  read: (view) => view.data(govee).value?.lights.filter((light) => light.online && light.on).length ?? 0,
  role: roles.page,
  show: (lightsOn) => Words({ text: "Home ›", label: lightsOn > 0 ? `${String(lightsOn)} on` : undefined }),
  tap: showPage("home"),
});

export const toWork = key({
  read: (view) => view.data(claude).value?.sessions.filter((session) => NEEDS_ME.includes(session.state)).length ?? 0,
  role: roles.page,
  show: (waiting) =>
    waiting > 0
      ? Breathe({ period: 2000, children: Words({ text: "‹ Work", label: `● ${String(waiting)}`, color: PALETTE.white }) })
      : Words({ text: "‹ Work" }),
  tap: showPage("work"),
});

export const toTasks = key({
  role: roles.page,
  show: () => Words({ text: "Tasks" }),
  tap: showPage("tasks"),
});
