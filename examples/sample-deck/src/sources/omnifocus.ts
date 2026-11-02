/**
 * The OmniFocus client: the counts of tasks past due, due today and due
 * soon, and the action that opens OmniFocus on one of those states.
 *
 * This is a source and an action together, the one client in the project
 * for OmniFocus, the kind of thing in a user project that reaches the
 * outside world. The source says what its data is and how to get it; the
 * base gives it a published schema, a failure shape, logging and a mock. The
 * action opens the app on a state, named as the key that fires it names it.
 * Neither knows anything about keys: the layout decides which keys the
 * counts feed and which key's `open` reaches `openOmniFocus`. Both are
 * stand-ins, the fetch answering with fixed counts and the action logging
 * the state it was asked for, until a client for the real OmniFocus
 * replaces them.
 */
import { defineSource } from "@liquideck/core";

/**
 * How many tasks are past due, due today and due soon.
 */
export const omnifocusCounts = defineSource({
  name: "omnifocus-counts",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  fetch: () => Promise.resolve({ pastDue: 3, dueToday: 0, dueSoon: 7 }),
});

/**
 * Open OmniFocus on the tasks in one state.
 *
 * @param state - The state to open on, as the key names it: "past due",
 * "due today" or "due soon".
 */
export function openOmniFocus(state: string): void {
  console.log(`omnifocus: open ${state}`);
}
