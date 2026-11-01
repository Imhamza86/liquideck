/**
 * The task list: the open tasks, and the action that completes one.
 *
 * This is a source and an action together, the one client in the project
 * for the task app. The source says what its data is (a list of tasks, each
 * an id and a title) and how to get it; the action completes a task by id.
 * Neither knows anything about keys or flows: the layout decides which flow
 * the list feeds and which flow's `complete` reaches `completeTask`. Both
 * are stand-ins over a list kept here, until a client for a real task app
 * replaces them; completing a task removes it from the list, so the next
 * fetch agrees with what the deck did.
 */
import { defineSource } from "@liquideck/core";

/** The open tasks, newest last. */
const open = [
  { id: "t1", title: "Pay rent" },
  { id: "t2", title: "Call mum" },
  { id: "t3", title: "Review PR" },
  { id: "t4", title: "Water plants" },
];

/**
 * The open tasks, as a list of id and title.
 */
export const taskList = defineSource({
  name: "task-list",
  shape: { tasks: [{ id: "string", title: "string" }] },
  fetch: () => Promise.resolve({ tasks: [...open] }),
});

/**
 * Complete a task: it leaves the open list.
 *
 * @param id - The task's id, as the list gave it.
 */
export function completeTask(id: string): void {
  const index = open.findIndex((task) => task.id === id);
  if (index >= 0) {
    open.splice(index, 1);
  }
  console.log(`tasks: completed ${id}`);
}
