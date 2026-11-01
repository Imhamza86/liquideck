/**
 * The task cascade: a home key that opens a row of the open tasks over the
 * keys beside it, one key per task; a tap on a task shows that task alone
 * with a `done` key beside it; `done` completes the task and the row goes
 * away, giving the keys underneath back. The home key says how many tasks
 * are open, and `close` while the row is out; a tap on it at any step, or
 * on the task again, closes the row.
 *
 * This is a flow: which step the cascade is at changes what a tap does. It
 * reads the tasks from the data it accepts, names the action it fires, and
 * places its keys relative to the region the layout lends it, so it names
 * no source, no sink and no slot.
 */
import { defineFlow } from "@liquideck/core";

/** One open task, as the list serves it. */
interface Task {
  readonly id: string;
  readonly title: string;
}

/** Where the cascade is: closed, open with a key per task, or confirming one task. */
type Step = "closed" | "open" | { readonly confirm: Task };

/** The open tasks as last served, and the step. */
interface Cascade {
  readonly tasks: readonly Task[];
  readonly step: Step;
}

/** Before any data: no tasks, closed. */
const closed: Cascade = { tasks: [], step: "closed" };

/**
 * The cascade: home opens a row of tasks, a task opens its `done` key,
 * `done` completes it.
 */
export const taskCascade = defineFlow({
  accepts: { tasks: [{ id: "string", title: "string" }] },
  actions: { complete: "string" },
  initialState: closed,
  onEvent: (state, event, act): Cascade => {
    if (event.type === "data") return { ...state, tasks: event.data.tasks };
    if (event.type !== "tap") return state;
    const { tasks, step } = state;
    if (event.key === "home") return { tasks, step: step === "closed" ? "open" : "closed" };
    if (step === "open") {
      const task = tasks.find((candidate) => candidate.id === event.key);
      return task === undefined ? state : { tasks, step: { confirm: task } };
    }
    if (typeof step === "object" && event.key === "done") {
      act.complete(step.confirm.id);
      return { tasks: tasks.filter((task) => task.id !== step.confirm.id), step: "closed" };
    }
    return { tasks, step: "closed" };
  },
  surface: ({ tasks, step }, _children, { stale }) => ({
    home: { type: "text", text: `${String(tasks.length)} tasks${stale ? " (stale)" : ""}${step === "closed" ? "" : "\nclose"}` },
    keys:
      step === "closed"
        ? []
        : step === "open"
          ? tasks.map((task, column) => ({ at: { row: 0, column }, key: task.id, show: { type: "text", text: task.title } }))
          : [
              { at: { row: 0, column: 0 }, key: step.confirm.id, show: { type: "text", text: step.confirm.title } },
              { at: { row: 0, column: 1 }, key: "done", show: { type: "text", text: "done" } },
            ],
  }),
});
