/**
 * The task cascade borrows the second row and gives it back. Proven on the
 * headless deck with the layout mounted as the deck would mount it, a mock
 * of the task list serving four known tasks, and a recorder in place of the
 * task action: every frame below is written by hand from the flow and the
 * layout as they are written, not read back from a run.
 */
import { BLANK_KEY } from "@liquideck/core";
import { createHeadlessDeck, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { taskCascade } from "../src/flows/task-cascade.js";
import layout from "../src/layout.js";
import { taskList } from "../src/sources/tasks.js";

/** The cascade's home key and the slots of its region, as the layout places them: what a key shows is read by slot. */
const HOME = { row: 1, column: 3 };
const REGION = [4, 5, 6, 7, 8].map((column) => ({ row: 1, column }));
/** The counter under the region's first slot, and the toggle under its third. */
const UNDER_COUNTER = { row: 1, column: 4 };
const UNDER_TOGGLE = { row: 1, column: 6 };

/** The tasks the mock serves, in the order the row shows them. */
const tasks = [
  { id: "t1", title: "Pay rent" },
  { id: "t2", title: "Call mum" },
  { id: "t3", title: "Review PR" },
  { id: "t4", title: "Water plants" },
];

const text = (text: string) => ({ type: "text", text }) as const;

/** The layout on a headless deck fed the four tasks, its first frames shown, with the task action recorded. */
async function deckWithTasks() {
  const completed: string[] = [];
  const deck = createHeadlessDeck(layout, {
    sources: [mockSource(taskList, { data: { tasks } })],
    actions: [
      {
        home: HOME,
        actions: {
          complete: (id: string) => {
            completed.push(id);
          },
        },
      },
    ],
  });
  await deck.advance(taskList.cadenceMs);
  return { deck, cascade: deck.home(taskCascade), completed };
}

/** What every slot of the region shows right now. */
function regionShows(deck: Awaited<ReturnType<typeof deckWithTasks>>["deck"]) {
  return REGION.map((slot) => deck.shown(slot).at(-1));
}

describe("the task cascade", () => {
  it("shows the count of open tasks on its home key, and the counter and toggle under its region as themselves", async () => {
    const { deck, cascade } = await deckWithTasks();
    expect(cascade.surfaces.at(-1)).toEqual({ home: text("4 tasks"), keys: [] });
    expect(deck.shown(HOME).at(-1)).toEqual(text("4 tasks"));
    expect(regionShows(deck)).toEqual([text("0"), undefined, text("off"), undefined, undefined]);
  });

  it("lays one key per task over the region on a home tap, blank where there is no task, and says close", async () => {
    const { deck, cascade } = await deckWithTasks();
    cascade.tap("home");
    await deck.advance(0);
    expect(deck.shown(HOME).at(-1)).toEqual(text("4 tasks\nclose"));
    expect(regionShows(deck)).toEqual([text("Pay rent"), text("Call mum"), text("Review PR"), text("Water plants"), BLANK_KEY]);
  });

  it("shows the tapped task alone with done beside it, and completes it on done", async () => {
    const { deck, cascade, completed } = await deckWithTasks();
    cascade.tap("home");
    cascade.tap("t2");
    await deck.advance(0);
    expect(regionShows(deck)).toEqual([text("Call mum"), text("done"), BLANK_KEY, BLANK_KEY, BLANK_KEY]);
    expect(completed).toEqual([]);
    cascade.tap("done");
    await deck.advance(0);
    expect(completed).toEqual(["t2"]);
    expect(cascade.fired).toEqual([{ action: "complete", payload: "t2" }]);
    expect(deck.shown(HOME).at(-1)).toEqual(text("3 tasks"));
    expect(regionShows(deck)).toEqual([text("0"), BLANK_KEY, text("off"), BLANK_KEY, BLANK_KEY]);
  });

  it("gives every covered key back as it was when the home key closes the row, the counter with the count it kept", async () => {
    const { deck, cascade } = await deckWithTasks();
    deck.tap(UNDER_COUNTER);
    deck.tap(UNDER_COUNTER);
    deck.tap(UNDER_TOGGLE);
    await deck.advance(0);
    expect(regionShows(deck)).toEqual([text("2"), undefined, text("on"), undefined, undefined]);
    cascade.tap("home");
    await deck.advance(0);
    expect(regionShows(deck)).toEqual([text("Pay rent"), text("Call mum"), text("Review PR"), text("Water plants"), BLANK_KEY]);
    // A tap on the covered counter's slot is the flow's now: it opens Pay rent, not the counter.
    deck.tap(UNDER_COUNTER);
    await deck.advance(0);
    expect(regionShows(deck)).toEqual([text("Pay rent"), text("done"), BLANK_KEY, BLANK_KEY, BLANK_KEY]);
    cascade.tap("home");
    await deck.advance(0);
    expect(deck.shown(HOME).at(-1)).toEqual(text("4 tasks"));
    expect(regionShows(deck)).toEqual([text("2"), BLANK_KEY, text("on"), BLANK_KEY, BLANK_KEY]);
    expect(deck.key(UNDER_COUNTER).renders.at(-1)).toEqual(text("2"));
    expect(deck.key(UNDER_TOGGLE).renders.at(-1)).toEqual(text("on"));
  });

  it("closes the row when the shown task is tapped again, completing nothing", async () => {
    const { deck, cascade, completed } = await deckWithTasks();
    cascade.tap("home");
    cascade.tap("t3");
    cascade.tap("t3");
    await deck.advance(0);
    expect(completed).toEqual([]);
    expect(regionShows(deck)).toEqual([text("0"), BLANK_KEY, text("off"), BLANK_KEY, BLANK_KEY]);
    expect(() => cascade.tap("done")).toThrow(RangeError);
  });

  it("marks the count stale on its home key once the task list stops answering", async () => {
    const mock = mockSource(taskList, { data: { tasks } });
    const deck = createHeadlessDeck(layout, { sources: [mock] });
    await deck.advance(taskList.cadenceMs);
    mock.fail("the task app is not running");
    await deck.advance(taskList.cadenceMs);
    expect(deck.home(taskCascade).surfaces.at(-1)).toEqual({ home: text("4 tasks (stale)"), keys: [] });
  });

  it("leaves the first row alone: the slots the cascade never borrows are not its", async () => {
    const { deck, cascade } = await deckWithTasks();
    cascade.tap("home");
    await deck.advance(0);
    expect(deck.key({ row: 0, column: 0 }).renders).toEqual([text("0")]);
    expect(deck.shown({ row: 0, column: 0 })).toEqual([text("0")]);
  });
});
