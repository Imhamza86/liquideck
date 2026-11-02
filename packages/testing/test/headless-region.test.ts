/**
 * A flow on keys on the headless deck: it is tapped by the names it gave
 * its keys, its keys are laid over the region through core's overlay, and
 * the buttons underneath keep their state and emit into their own records
 * while covered, their slots showing them again once the region is given
 * back. Every expected frame below is worked by hand from the flow and the
 * layout as written.
 */
import { BLANK_KEY, LONG_PRESS_MS, STREAM_DECK_PLUS_XL, defineButton, defineFlow, defineLayout, defineSource } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { createHeadlessDeck, mockSource } from "../src/index.js";

/** What one open task looks like to the flow. */
interface Task {
  readonly id: string;
  readonly title: string;
}

/** Closed, or open with one key per task. */
interface Cascade {
  readonly tasks: readonly Task[];
  readonly open: boolean;
}

const closed: Cascade = { tasks: [], open: false };

/** The task list the layout feeds the flow from; its fetch is never reached. */
const taskList = defineSource({
  name: "task-list",
  shape: { tasks: [{ id: "string", title: "string" }] },
  fetch: () => Promise.resolve({ tasks: [] }),
});

/** Home toggles the row; a task key completes that task and closes the row. */
const cascade = defineFlow({
  accepts: { tasks: [{ id: "string", title: "string" }] },
  actions: { complete: "string" },
  initialState: closed,
  onEvent: (state, event, act) => {
    if (event.type === "data") return { ...state, tasks: event.data.tasks };
    if (event.type !== "tap") return state;
    if (event.key === "home") return { ...state, open: !state.open };
    act.complete(event.key);
    return { tasks: state.tasks.filter((task) => task.id !== event.key), open: false };
  },
  surface: ({ tasks, open }, _children, { stale }) => ({
    home: { type: "text", text: `${String(tasks.length)}${stale ? "!" : ""}${open ? "\nclose" : ""}` },
    keys: open ? tasks.map((task, column) => ({ at: { row: 0, column }, key: task.id, show: { type: "text", text: task.title } })) : [],
  }),
});

const counter = defineButton({
  initialState: 0,
  onInput: (count) => count + 1,
  render: (count) => ({ type: "text", text: String(count) }),
});

const HOME = { row: 1, column: 3 };
const REGION = { from: { row: 1, column: 4 }, to: { row: 1, column: 6 } };
/** The counter sits under the middle of the region. */
const COUNTER = { row: 1, column: 5 };
/** A counter outside the region, which the flow never touches. */
const OUTSIDE = { row: 0, column: 0 };

const tasks = [
  { id: "t1", title: "Pay rent" },
  { id: "t2", title: "Call mum" },
];

const layout = defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: COUNTER, button: counter },
    { slot: OUTSIDE, button: counter },
  ],
  flows: [{ flow: cascade, home: HOME, region: REGION, source: taskList, actions: { complete: () => undefined } }],
});

const text = (text: string) => ({ type: "text", text }) as const;

/** A deck whose flow has been fed the two tasks and whose first frames have landed. */
async function fedDeck() {
  const deck = createHeadlessDeck(layout, { sources: [mockSource(taskList, { data: { tasks } })] });
  await deck.advance(taskList.cadenceMs);
  return deck;
}

describe("createHeadlessDeck with a flow on keys", () => {
  it("shows the flow's home at mount and the buttons under the region as themselves", async () => {
    const deck = createHeadlessDeck(layout, { sources: [mockSource(taskList, { data: { tasks } })] });
    expect(deck.home(HOME).surfaces).toEqual([{ home: text("0"), keys: [] }]);
    await deck.advance(0);
    // The first advance also refreshes the source, so the home shows its mount look and then the count.
    expect(deck.shown(HOME)).toEqual([text("0"), text("2")]);
    expect(deck.shown(COUNTER)).toEqual([text("0")]);
    expect(deck.shown({ row: 1, column: 4 })).toEqual([]);
  });

  it("feeds the flow from its source as it feeds a key, and shows the data on the home key", async () => {
    const deck = await fedDeck();
    expect(deck.home(HOME).surfaces.at(-1)).toEqual({ home: text("2"), keys: [] });
    expect(deck.shown(HOME)).toEqual([text("0"), text("2")]);
  });

  it("lays the tasks over the region on a home tap, blanking the slot no task is on", async () => {
    const deck = await fedDeck();
    deck.home(HOME).tap("home");
    await deck.advance(0);
    expect(deck.shown(HOME).at(-1)).toEqual(text("2\nclose"));
    expect(deck.shown({ row: 1, column: 4 }).at(-1)).toEqual(text("Pay rent"));
    expect(deck.shown(COUNTER).at(-1)).toEqual(text("Call mum"));
    expect(deck.shown({ row: 1, column: 6 }).at(-1)).toEqual(BLANK_KEY);
  });

  it("routes a tap on a region slot to the flow by the key's name, and on an uncovered slot to its button", async () => {
    const deck = await fedDeck();
    deck.home(HOME).tap("home");
    deck.tap(COUNTER);
    expect(deck.home(HOME).fired).toEqual([{ action: "complete", payload: "t2" }]);
    expect(deck.key(COUNTER).renders).toEqual([text("0")]);
    deck.tap(OUTSIDE);
    expect(deck.key(OUTSIDE).renders).toEqual([text("0"), text("1")]);
  });

  it("swallows a tap on a blank slot of the region and on the home by slot reaches the flow", async () => {
    const deck = await fedDeck();
    deck.tap(HOME);
    deck.tap({ row: 1, column: 6 });
    expect(deck.home(HOME).surfaces.at(-1)?.keys).toHaveLength(2);
    expect(deck.home(HOME).fired).toEqual([]);
  });

  it("keeps a covered button mounted and fed, drawing nothing of it until the region is given back", async () => {
    const deck = await fedDeck();
    deck.key(COUNTER).deliver({ type: "tap" });
    await deck.advance(0);
    deck.home(HOME).tap("home");
    await deck.advance(0);
    deck.key(COUNTER).deliver({ type: "tap" });
    deck.key(COUNTER).deliver({ type: "tap" });
    await deck.advance(0);
    expect(deck.key(COUNTER).renders).toEqual([text("0"), text("1"), text("2"), text("3")]);
    expect(deck.shown(COUNTER)).toEqual([text("0"), text("1"), text("Call mum")]);
    deck.home(HOME).tap("home");
    await deck.advance(0);
    expect(deck.shown(COUNTER).at(-1)).toEqual(text("3"));
    expect(deck.shown({ row: 1, column: 4 }).at(-1)).toEqual(BLANK_KEY);
    expect(deck.shown(HOME).at(-1)).toEqual(text("2"));
  });

  it("refuses to tap a key the flow is not showing, and a flow on a dial has no keys", async () => {
    const deck = await fedDeck();
    expect(() => deck.home(HOME).tap("t1")).toThrow(/shows no key named "t1"/);
    expect(() => deck.home({ row: 0, column: 0 })).toThrow(/No flow has its home key at slot 0,0/);
    expect(() => deck.shown({ row: 3, column: 8 })).toThrow(/uses slot 3,8 for nothing/);
    expect(() => {
      deck.tap({ row: 3, column: 8 });
    }).toThrow(/places nothing at slot 3,8/);
  });

  it("marks the home stale when the source fails, with the flow's own look", async () => {
    const mock = mockSource(taskList, { data: { tasks }, log: () => undefined });
    const deck = createHeadlessDeck(layout, { sources: [mock] });
    await deck.advance(taskList.cadenceMs);
    mock.fail();
    await deck.advance(taskList.cadenceMs);
    expect(deck.home(HOME).surfaces.at(-1)).toEqual({ home: text("2!"), keys: [] });
  });

  it("takes stand-in sinks for a flow by its home key", async () => {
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
    deck.home(HOME).tap("home");
    deck.home(HOME).tap("t1");
    expect(completed).toEqual(["t1"]);
  });
});

describe("createHeadlessDeck presses on a flow's keys", () => {
  it("delivers a hold on a borrowed slot to the flow as a tap by the key's name, and refuses a dial press on the flow", async () => {
    const deck = await fedDeck();
    deck.home(HOME).tap("home");
    deck.down(COUNTER);
    await deck.advance(LONG_PRESS_MS);
    deck.up(COUNTER);
    expect(deck.home(HOME).fired).toEqual([{ action: "complete", payload: "t2" }]);
    expect(deck.key(COUNTER).renders).toEqual([text("0")]);
    expect(() => {
      deck.home(HOME).down();
    }).toThrow(RangeError);
  });

  it("swallows a hold on a blank slot of the region, and lets an uncovered slot hear its hold", async () => {
    const deck = await fedDeck();
    deck.home(HOME).tap("home");
    deck.down({ row: 1, column: 6 });
    await deck.advance(LONG_PRESS_MS);
    deck.up({ row: 1, column: 6 });
    expect(deck.home(HOME).fired).toEqual([]);
    deck.down(OUTSIDE);
    await deck.advance(LONG_PRESS_MS);
    deck.up(OUTSIDE);
    expect(deck.key(OUTSIDE).renders.at(-1)).toEqual(text("1"));
  });
});
