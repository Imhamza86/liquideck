/**
 * OmniFocus: the tasks past due, due today and due soon, and what a key can
 * do to one. The lists come through `@ofocus/sdk` (route 2 of the
 * integrations guide, since the user runs no `macts` server); opening
 * Forecast or a task is `openUrl` on OmniFocus's URL scheme (route 3),
 * because neither package opens a perspective.
 *
 * Which tasks count as past due, due today and due soon is decided here and
 * nowhere else. Due soon is the three days after today: the route does not
 * expose OmniFocus's own Due Soon setting, so the window is the deck's.
 *
 * Completing a task says what the lists become, so every key that reads
 * them hides the task at once, and shows it again if OmniFocus refuses.
 */
import { action, days, defineActions, defineSource, openUrl } from "@liquideck/core";
import { completeTask as complete, queryTasks, type CliOutput, type TaskQueryOptions } from "@ofocus/sdk";

/** The lists, by the name a ring, a column and the cascade use. A deck whose keys never pick a list by name declares no such type. */
export type List = "pastDue" | "dueToday" | "dueSoon";

/** A task as the deck reads it: its due date is missing when OmniFocus has none. */
const task = { id: "string", title: "string", "due?": "date" } as const;

/** An answer from `@ofocus/sdk`, or the rejection that makes the refresh or the action fail. */
function answer<T>(output: CliOutput<T>): T {
  if (!output.success || output.data === null) throw new Error(output.error?.message ?? "OmniFocus did not answer");
  return output.data;
}

/** How often the deck fetches the three lists. The source and every test that waits for a fetch read it here. */
export const OMNIFOCUS_CADENCE_MS = 30_000;

/**
 * The three lists as OmniFocus holds them at `now`. The fetch is this
 * function and one call of it, so the logic is a function a test can call.
 * `query` is the client's call, taken as a parameter with no default: the
 * fetch hands the real call (built from `secrets` when the client needs a
 * key), and a test hands a stand-in and checks what the lists ask for and
 * what they make of the answer, with no module mocked.
 */
export async function listsAt(now: Date, query: typeof queryTasks) {
  /** The tasks a query matches, open ones only. */
  const tasksDue = async (range: Pick<TaskQueryOptions, "dueBefore" | "dueAfter">) => {
    const result = answer(await query({ ...range, notCompleted: true, notDropped: true, limit: 100 }));
    if (result.kind !== "list") throw new Error(`OmniFocus answered a ${result.kind}, not a list`);
    return result.items.map((each) => ({ id: each.id, title: each.name, due: each.dueDate === null ? undefined : new Date(each.dueDate) }));
  };
  const today = days(now);
  const soon = days(now, 1, 3);
  const [pastDue, dueToday, dueSoon] = await Promise.all([
    tasksDue({ dueBefore: now.toISOString() }),
    tasksDue({ dueAfter: now.toISOString(), dueBefore: today.end.toISOString() }),
    tasksDue({ dueAfter: soon.start.toISOString(), dueBefore: soon.end.toISOString() }),
  ]);
  return { pastDue, dueToday, dueSoon };
}

/** The three lists, fetched every {@link OMNIFOCUS_CADENCE_MS}. */
export const omnifocus = defineSource({
  name: "omnifocus",
  cadenceMs: OMNIFOCUS_CADENCE_MS,
  shape: { pastDue: [task], dueToday: [task], dueSoon: [task] },
  fetch: () => listsAt(new Date(), queryTasks),
});

/** The lists without one task: what completing it makes them. */
const expectGone = (id: string) =>
  omnifocus.patch((lists) => ({
    pastDue: lists.pastDue.filter((each) => each.id !== id),
    dueToday: lists.dueToday.filter((each) => each.id !== id),
    dueSoon: lists.dueSoon.filter((each) => each.id !== id),
  }));

export const { completeTask } = defineActions({
  completeTask: action(
    async (id: string) => {
      answer(await complete(id));
    },
    { expect: expectGone },
  ),
});

/** Forecast shows past due and due today together; the Mac has no URL for one state alone. */
export const openForecast = () => openUrl("omnifocus:///forecast");

/** One task, by the id OmniFocus gave it. */
export const openTask = (id: string) => openUrl(`omnifocus:///task/${encodeURIComponent(id)}`);
