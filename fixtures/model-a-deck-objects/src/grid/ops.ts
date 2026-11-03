/**
 * Four columns of three, object form: as ../../../deck/src/grid/ops.tsx.
 */
import { Words, key, state, type Color, type Do, type Message } from "@liquideck/core/next";
import { PALETTE, cut } from "../../../model-a-deck-jsx/src/shared/domain.js";
import { completeTask, deferToTomorrow, omnifocus, openTask, type List } from "../../../model-a-deck-jsx/src/shared/sources/omnifocus.js";
import { roles } from "../../../model-a-deck-jsx/src/roles.js";

export const LISTS: readonly List[] = ["pastDue", "dueToday", "dueSoon", "flagged"];

/** How each list's column looks. */
const COLUMNS: Readonly<Record<List, { readonly color: Color; readonly label: string }>> = {
  pastDue: { color: "#ff3b30", label: "past due" },
  dueToday: { color: "#ff9500", label: "today" },
  dueSoon: { color: "#ffcc00", label: "soon" },
  flagged: { color: PALETTE.orange, label: "⚑" },
};

export type Op = "done" | "tomorrow" | "open";

export const OPS_IN_ORDER: readonly Op[] = ["done", "tomorrow", "open"];

/** Each operation: its word, what it does to a task, and whether it takes a second tap. */
const OPS: Readonly<Record<Op, { readonly word: string; readonly perform: (id: string) => Do; readonly confirms: boolean }>> = {
  done: { word: "Done", perform: completeTask, confirms: true },
  tomorrow: { word: "Tomorrow", perform: deferToTomorrow, confirms: true },
  open: { word: "Open", perform: openTask, confirms: false },
};

const ARMED_MS = 3_000;

/** Which key is armed, and since when: one value, owned wherever `armedState()` is called. */
export const armedState = () =>
  state({
    initial: { target: "", at: new Date(0) },
    on: {
      arm: (_, { now, payload: target }: Message<string>) => ({ target, at: now }),
      disarm: () => ({ target: "", at: new Date(0) }),
    },
  });

export type Armed = ReturnType<typeof armedState>;

export function opKey(list: List, op: Op, armed: Armed) {
  const target = `${list}/${op}`;
  const { word, perform, confirms } = OPS[op];
  const { color, label } = COLUMNS[list];
  return key({
    read: (view) => {
      const armedNow = view.state(armed);
      return { task: view.data(omnifocus).value?.[list][0], isArmed: armedNow.target === target && view.now.getTime() - armedNow.at.getTime() < ARMED_MS };
    },
    role: roles.omnifocus,
    show: ({ task, isArmed }) =>
      task === undefined
        ? Words({ text: word, color: PALETTE.darkGrey, label, glow: 0 })
        : Words({ text: isArmed ? `${word}?` : word, color, label: `${label} · ${cut(task.title, 1)}`, glow: isArmed ? 1 : 0.6 }),
    tap: ({ task, isArmed }) => (task === undefined ? undefined : !confirms || isArmed ? [perform(task.id), armed.disarm()] : armed.arm(target)),
  });
}
