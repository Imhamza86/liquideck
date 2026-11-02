/**
 * A set of data buttons that share one look: keys that differ only in data,
 * written as that data and one look. Each key shows the field it is named
 * for, in what its own entry says, and is an ordinary data button the layout
 * places, feeds and binds one by one.
 *
 * The three keys below are the OmniFocus count keys from the scenario's third
 * run (`scenarios/omnifocus-counts`, run 3), rewritten in this shape. In the
 * run they were a `countRing` helper with its four parameters typed by hand
 * and three files that each passed a field, a colour and a label into it
 * (#80, #81). Every expected value here is written by hand from those three
 * keys as the run's user agreed them: a ring in red, orange or yellow with the
 * count inside, grey and unlit at zero, `…` before any count, `99+` past 99,
 * `(stale)` after the label once the source fails, and Forecast opened by any
 * press.
 */
import { describe, expect, expectTypeOf, it } from "vitest";

import { STREAM_DECK_PLUS_XL, bindActions, createButton, defineDataButtonSet, defineLayout, defineSource } from "../src/index.js";
import type { ActionShape, ButtonDefinition, RenderDescription } from "../src/index.js";

/** The run's source: the three counts, one field each. Its fetch is never reached here. */
const omnifocus = defineSource({
  name: "omnifocus",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  fetch: () => Promise.reject(new Error("never fetched")),
});

const GREY = "#8e8e93";

/** The most digits a ring holds; a larger count reads `99+`. */
const MAX_SHOWN = 99;

/**
 * The three count keys: a ring in the key's colour with the count inside and
 * the label beneath, grey and unlit at zero. Any press opens Forecast.
 */
const { pastDue, dueToday, dueSoon } = defineDataButtonSet({
  kind: "integer",
  buttons: {
    pastDue: { color: "#ff3b30", label: "past due" },
    dueToday: { color: "#ff9500", label: "due today" },
    dueSoon: { color: "#ffcc00", label: "due soon" },
  },
  actions: { openForecast: "none" },
  onPress: (_press, act) => {
    act.openForecast();
  },
  render: (count, { stale }, { color, label }) => ({
    type: "ring",
    color: count ? color : GREY,
    text: count === undefined ? "…" : count > MAX_SHOWN ? `${String(MAX_SHOWN)}+` : String(count),
    label: stale ? `${label} (stale)` : label,
    glow: count ? 1 : 0,
  }),
});

/** One delivery of the run's source, as each of the three keys would receive it. */
const counts = { pastDue: 3, dueToday: 5, dueSoon: 7 };

/** The three keys, in the order the run placed them. */
const KEYS: readonly ButtonDefinition<unknown, unknown, ActionShape>[] = [pastDue, dueToday, dueSoon];

/** The three keys mounted with nothing bound, each fed `data`. */
function fed(data: { pastDue: number; dueToday: number; dueSoon: number }): RenderDescription[] {
  return KEYS.map((button) => createButton(button, { openForecast: () => undefined }).deliver({ type: "data", data }));
}

describe("defineDataButtonSet", () => {
  it("draws each key from its own field, in its own colour and label, from one delivery", () => {
    expect(fed(counts)).toEqual([
      { type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 },
      { type: "ring", color: "#ff9500", text: "5", label: "due today", glow: 1 },
      { type: "ring", color: "#ffcc00", text: "7", label: "due soon", glow: 1 },
    ]);
  });

  it("hands the look nothing before the first data, so each key shows … unlit", () => {
    expect(createButton(dueToday, { openForecast: () => undefined }).render()).toEqual({ type: "ring", color: GREY, text: "…", label: "due today", glow: 0 });
  });

  it("dims a zero to grey, shortens a large count, and shows 99 whole", () => {
    expect(fed({ pastDue: 0, dueToday: 99, dueSoon: 1234 })).toEqual([
      { type: "ring", color: GREY, text: "0", label: "past due", glow: 0 },
      { type: "ring", color: "#ff9500", text: "99", label: "due today", glow: 1 },
      { type: "ring", color: "#ffcc00", text: "99+", label: "due soon", glow: 1 },
    ]);
  });

  it("keeps each key's last value and marks it stale when the source fails", () => {
    const button = createButton(dueSoon, { openForecast: () => undefined });
    button.deliver({ type: "data", data: counts });
    expect(button.deliver({ type: "failure", message: "OmniFocus is not running" })).toEqual({
      type: "ring",
      color: "#ffcc00",
      text: "7",
      label: "due soon (stale)",
      glow: 1,
    });
  });

  it("fires the pressed key's action into that key's own sink, on a tap or a hold", () => {
    const opened: string[] = [];
    const past = createButton(pastDue, { openForecast: () => void opened.push("past due") });
    const soon = createButton(dueSoon, { openForecast: () => void opened.push("due soon") });

    soon.deliver({ type: "tap" });
    past.deliver({ type: "hold" });

    expect(opened).toEqual(["due soon", "past due"]);
  });

  it("hands a press the pressed button's own entry, so each key fires with what is its own", () => {
    const { overdue, flagged } = defineDataButtonSet({
      kind: "integer",
      buttons: { overdue: { perspective: "Forecast" }, flagged: { perspective: "Flagged" } },
      actions: { open: "string" },
      onPress: (press, act, { perspective }) => {
        if (press.type === "hold") act.open(perspective);
      },
      render: (count) => ({ type: "text", text: String(count) }),
    });
    const opened: string[] = [];
    const open = (perspective: string) => void opened.push(perspective);

    createButton(flagged, { open }).deliver({ type: "hold" });
    createButton(overdue, { open }).deliver({ type: "tap" });
    createButton(overdue, { open }).deliver({ type: "hold" });

    expect(opened).toEqual(["Flagged", "Forecast"]);
  });

  it("ignores a press on keys that name no onPress", () => {
    const { pastDue: bare } = defineDataButtonSet({
      kind: "integer",
      buttons: { pastDue: {} },
      render: (count) => ({ type: "text", text: String(count) }),
    });
    const button = createButton(bare);
    button.deliver({ type: "data", data: { pastDue: 2 } });
    expect(button.deliver({ type: "tap" })).toEqual({ type: "text", text: "2" });
  });

  it("hands the look undefined after data for a field marked ? that the source did not have", () => {
    const { due } = defineDataButtonSet({
      kind: "date",
      buttons: { "due?": { label: "next due" } },
      render: (when, _freshness, { label }) => ({ type: "text", text: `${label}: ${when ? when.toISOString() : "none"}` }),
    });
    const button = createButton(due);
    expect(button.deliver({ type: "data", data: { due: new Date("2026-11-02T17:00:00.000Z") } })).toEqual({
      type: "text",
      text: "next due: 2026-11-02T17:00:00.000Z",
    });
    expect(button.deliver({ type: "data", data: { due: undefined } })).toEqual({ type: "text", text: "next due: none" });
  });

  it("refuses a name that is empty or only ?, or a field named both with and without ?, naming the field", () => {
    expect(() =>
      defineDataButtonSet({
        kind: "integer",
        buttons: { "": {} },
        render: () => ({ type: "text", text: "" }),
      }),
    ).toThrow(new RangeError(`A data button set names a field ""; a field needs a name.`));
    expect(() =>
      defineDataButtonSet({
        kind: "integer",
        buttons: { "?": {} },
        render: () => ({ type: "text", text: "" }),
      }),
    ).toThrow(new RangeError(`A data button set names a field "?"; a field needs a name.`));
    expect(() =>
      defineDataButtonSet({
        kind: "date",
        buttons: { due: {}, "due?": {} },
        render: () => ({ type: "text", text: "" }),
      }),
    ).toThrow(new RangeError(`A data button set names the field "due" twice, with and without "?"; name it once.`));
  });

  it("names a button for a field that shares its name with an object's built-ins, such as toString or constructor", () => {
    // Regression: the duplicate check once looked names up through the prototype, so these threw "named twice".
    const set = defineDataButtonSet({
      kind: "integer",
      buttons: { toString: { label: "to string" }, constructor: { label: "constructor" } },
      render: (count, _freshness, { label }) => ({ type: "text", text: `${label}: ${String(count)}` }),
    });
    expect(createButton(set.toString).deliver({ type: "data", data: { toString: 2 } })).toEqual({ type: "text", text: "to string: 2" });
    expect(createButton(set.constructor).deliver({ type: "data", data: { constructor: 5 } })).toEqual({ type: "text", text: "constructor: 5" });

    // The look reads the field from the data alone, so a missing one is undefined, not the object's built-in.
    const { toString: missing } = defineDataButtonSet({
      kind: "integer",
      buttons: { "toString?": {} },
      render: (count) => ({ type: "text", text: count === undefined ? "none" : String(count) }),
    });
    expect(createButton(missing).deliver({ type: "data", data: {} })).toEqual({ type: "text", text: "none" });
  });

  it("gives the layout one key per button, fed from one source and each bound to its own sinks", () => {
    const opened: string[] = [];
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 1 }, button: pastDue, source: omnifocus, actions: { openForecast: () => void opened.push("past due") } },
        { slot: { row: 0, column: 2 }, button: dueToday, source: omnifocus, actions: { openForecast: () => void opened.push("due today") } },
        { slot: { row: 0, column: 3 }, button: dueSoon, source: omnifocus, actions: { openForecast: () => void opened.push("due soon") } },
      ],
    });
    const sinks = bindActions(layout);
    for (const placement of layout.keys) createButton(placement.button, sinks.get(placement)).deliver({ type: "tap" });

    expect(opened).toEqual(["past due", "due today", "due soon"]);
  });
});

describe("the types of a set of data buttons that share one look", () => {
  it("infers the look's parameters from kind and the entries, with no annotation", () => {
    defineDataButtonSet({
      kind: "integer",
      buttons: {
        pastDue: { color: "#ff3b30", label: "past due" },
        dueSoon: { color: "#ffcc00", label: "due soon" },
      },
      actions: { open: "string" },
      onPress: (press, act, entry) => {
        expectTypeOf(press.type).toEqualTypeOf<"tap" | "hold">();
        expectTypeOf(entry.label).toEqualTypeOf<"past due" | "due soon">();
        act.open(entry.label);
      },
      render: (count, freshness, entry) => {
        expectTypeOf(count).toEqualTypeOf<number | undefined>();
        expectTypeOf(freshness.stale).toEqualTypeOf<boolean>();
        expectTypeOf(entry).toEqualTypeOf<
          { readonly color: "#ff3b30"; readonly label: "past due" } | { readonly color: "#ffcc00"; readonly label: "due soon" }
        >();
        return { type: "text", text: entry.label };
      },
    });
  });

  it("types each button as a data button that accepts its entry field and fires the shared actions", () => {
    expectTypeOf(pastDue).toEqualTypeOf<
      ButtonDefinition<{ readonly pastDue: number } | undefined, { readonly pastDue: number }, { readonly openForecast: "none" }>
    >();
    expectTypeOf(dueSoon).toEqualTypeOf<
      ButtonDefinition<{ readonly dueSoon: number } | undefined, { readonly dueSoon: number }, { readonly openForecast: "none" }>
    >();
  });

  it("refuses a misspelt field: in the look, among the buttons, or at the layout", () => {
    const shared = defineDataButtonSet({
      kind: "integer",
      buttons: { pastDue: { color: "#ff3b30" }, pastDeu: { color: "#ff9500" } },
      render: (count, _freshness, entry) => ({
        type: "text",
        // @ts-expect-error the entries carry `color`, not `colour`.
        text: `${String(count)} ${String(entry.colour)}`,
      }),
    });
    // @ts-expect-error there is no button named `dueTody`.
    const { dueTody } = shared;
    expect(dueTody).toBeUndefined();
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: shared.pastDue, source: omnifocus },
        // @ts-expect-error the source serves no `pastDeu`.
        { slot: { row: 0, column: 1 }, button: shared.pastDeu, source: omnifocus },
      ],
    });
  });

  it("makes each key bind its own action at the layout, checked against what it carries", () => {
    const openForecast = () => undefined;
    const openFlagged = () => undefined;
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 1 }, button: pastDue, source: omnifocus, actions: { openForecast } },
        { slot: { row: 0, column: 2 }, button: dueSoon, source: omnifocus, actions: { openForecast: openFlagged } },
      ],
    });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        // @ts-expect-error every key binds the actions it fires.
        { slot: { row: 0, column: 1 }, button: pastDue, source: omnifocus },
      ],
    });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        // @ts-expect-error `openForecast` carries nothing, and this sink needs a perspective.
        { slot: { row: 0, column: 1 }, button: dueToday, source: omnifocus, actions: { openForecast: (perspective: string) => perspective } },
      ],
    });
  });

  it("names a button for a field marked ? without the ?, as the data names the field", () => {
    const set = defineDataButtonSet({
      kind: "date",
      buttons: { "due?": { label: "next due" }, start: { label: "starts" } },
      render: (when) => ({ type: "text", text: when ? when.toISOString() : "none" }),
    });
    expectTypeOf<keyof typeof set>().toEqualTypeOf<"due" | "start">();
    expectTypeOf(set.due).toEqualTypeOf<ButtonDefinition<{ readonly due: Date | undefined } | undefined, { readonly due: Date | undefined }>>();
    // @ts-expect-error the button is named `due`; the `?` is not part of the name.
    expect(set["due?"]).toBeUndefined();

    const tasks = defineSource({
      name: "tasks",
      shape: { "due?": "date", start: "date" },
      fetch: () => Promise.reject(new Error("never fetched")),
    });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        { slot: { row: 0, column: 0 }, button: set.due, source: tasks },
        { slot: { row: 0, column: 1 }, button: set.start, source: tasks },
      ],
    });
  });

  it("refuses an action fired with the wrong payload, and a kind that is no kind of data", () => {
    defineDataButtonSet({
      kind: "integer",
      buttons: { pastDue: { label: "past due" } },
      actions: { open: "string" },
      onPress: (_press, act) => {
        // @ts-expect-error `open` carries a string, not a number.
        act.open(3);
      },
      render: () => ({ type: "text", text: "" }),
    });
    defineDataButtonSet({
      // @ts-expect-error "none" is no kind of data.
      kind: "none",
      buttons: { pastDue: {} },
      render: () => ({ type: "text", text: "" }),
    });
  });
});
