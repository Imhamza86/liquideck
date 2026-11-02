/**
 * The button model: a live button holds its own state, applies input events
 * through the definition's `onInput`, and renders through `render`. A button
 * that declares the data it accepts receives a source's data as input, typed
 * by that shape, and is handed the data's freshness when it renders: a
 * source's failure never reaches `onInput`, it marks the last data stale. A
 * button that declares no data receives presses alone, taps and holds, and
 * is always fresh. A button that declares actions fires them through `act`
 * into the sinks it was mounted with, after `onInput` has returned.
 */
import { describe, expect, it } from "vitest";

import { createButton, defineButton } from "../src/index.js";
import type { ButtonDefinition, DataEvent, FailureEvent, InputEvent } from "../src/index.js";

/** A button that remembers every event it has received, as text. */
const recorder = defineButton({
  initialState: [] as readonly string[],
  onInput: (seen, event) => [...seen, event.type],
  render: (seen) => ({ type: "text", text: seen.join(",") }),
});

const tap: InputEvent = { type: "tap" };

describe("defineButton", () => {
  it("returns the definition it was given, so authoring adds no wrapper", () => {
    const definition: ButtonDefinition<number> = {
      initialState: 0,
      onInput: (n) => n + 1,
      render: (n) => ({ type: "text", text: String(n) }),
    };
    expect(defineButton(definition)).toBe(definition);
  });
});

describe("createButton", () => {
  it("renders the initial state before any input", () => {
    expect(createButton(recorder).render()).toEqual({ type: "text", text: "" });
  });

  it("applies each delivered event in order and renders the state after it", () => {
    const button = createButton(recorder);
    expect(button.deliver(tap)).toEqual({ type: "text", text: "tap" });
    expect(button.deliver(tap)).toEqual({ type: "text", text: "tap,tap" });
    expect(button.render()).toEqual({ type: "text", text: "tap,tap" });
  });

  it("gives each mounted instance its own state", () => {
    const first = createButton(recorder);
    const second = createButton(recorder);
    first.deliver(tap);
    expect(second.render()).toEqual({ type: "text", text: "" });
  });

  it("leaves the state alone when onInput returns it unchanged", () => {
    const ignoring = defineButton({
      initialState: "idle",
      onInput: (state) => state,
      render: (state) => ({ type: "text", text: state }),
    });
    const button = createButton(ignoring);
    expect(button.deliver(tap)).toEqual({ type: "text", text: "idle" });
  });
});

describe("a button that accepts data", () => {
  /** A key showing a count that a source delivers, with a marker while the data is stale. */
  const count = defineButton({
    accepts: { overdue: "integer" },
    initialState: undefined as number | undefined,
    onInput: (shown, event) => (event.type === "data" ? event.data.overdue : shown),
    render: (shown, { stale }) => ({ type: "text", text: `${shown === undefined ? "?" : String(shown)}${stale ? "!" : ""}` }),
  });

  it("types the data event by its accepts shape and receives it as input beside taps", () => {
    const button = createButton(count);
    expect(button.deliver({ type: "data", data: { overdue: 4, dueToday: 9 } })).toEqual({ type: "text", text: "4" });
    expect(button.deliver(tap)).toEqual({ type: "text", text: "4" });
    expect(button.deliver({ type: "data", data: { overdue: 2 } })).toEqual({ type: "text", text: "2" });
  });

  it("keeps the last data and renders it stale after the source fails, without consulting onInput", () => {
    const seen: string[] = [];
    const watched = defineButton({
      accepts: { overdue: "integer" },
      initialState: count.initialState,
      render: (shown, freshness) => count.render(shown, freshness),
      onInput: (shown, event, act) => {
        seen.push(event.type);
        return count.onInput(shown, event, act);
      },
    });
    const button = createButton(watched);
    button.deliver({ type: "data", data: { overdue: 4 } });

    expect(button.deliver({ type: "failure", message: "OmniFocus is not running" })).toEqual({ type: "text", text: "4!" });
    expect(button.render()).toEqual({ type: "text", text: "4!" });
    expect(seen).toEqual(["data"]);
  });

  it("clears the stale mark when data arrives again", () => {
    const button = createButton(count);
    button.deliver({ type: "data", data: { overdue: 4 } });
    button.deliver({ type: "failure", message: "gone" });
    expect(button.deliver({ type: "data", data: { overdue: 5 } })).toEqual({ type: "text", text: "5" });
  });

  it("marks nothing stale before the first data: a failure then leaves the key as it was", () => {
    const button = createButton(count);
    expect(button.deliver({ type: "failure", message: "gone" })).toEqual({ type: "text", text: "?" });
    expect(button.deliver({ type: "data", data: { overdue: 1 } })).toEqual({ type: "text", text: "1" });
  });

  it("renders a button that accepts no data as fresh, whatever a surface delivers", () => {
    const freshness: boolean[] = [];
    const watching = defineButton({
      initialState: 0,
      onInput: (n) => n + 1,
      render: (n, { stale }) => {
        freshness.push(stale);
        return { type: "text", text: String(n) };
      },
    });
    const button = createButton(watching);
    button.render();
    button.deliver(tap);
    button.deliver({ type: "failure", message: "stray" });
    expect(freshness).toEqual([false, false, false]);
  });

  it("holds onInput to the declared shape", () => {
    defineButton({
      accepts: { overdue: "integer" },
      initialState: 0,
      onInput: (n, event) => {
        if (event.type === "data") {
          // @ts-expect-error `dueToday` is not a field the button accepts.
          return String(event.data.dueToday).length;
        }
        return n;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });

  it("never shows a data button a failure event: onInput sees taps and data alone", () => {
    defineButton({
      accepts: { overdue: "integer" },
      initialState: 0,
      onInput: (n, event) => {
        // @ts-expect-error A failure is not input; the runtime turns it into freshness.
        const failure: FailureEvent = event;
        return n + failure.message.length;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });

  it("gives a button that accepts no data taps alone", () => {
    defineButton({
      initialState: 0,
      onInput: (n, event) => {
        // @ts-expect-error The event is a tap; no source event can reach this button.
        const data: DataEvent<unknown> = event;
        return n + String(data.data).length;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });
});

describe("a button that fires actions", () => {
  /** A key that opens its app on a hold and counts its taps. */
  const opener = defineButton({
    actions: { open: "string" },
    initialState: 0,
    onInput: (taps, event, act) => {
      if (event.type === "hold") act.open("past due");
      return event.type === "tap" ? taps + 1 : taps;
    },
    render: (taps) => ({ type: "text", text: String(taps) }),
  });

  it("fires a declared action into the bound sink on a hold, and nothing on a tap", () => {
    const opened: string[] = [];
    const button = createButton(opener, {
      open: (state: string) => {
        opened.push(state);
      },
    });
    expect(button.deliver(tap)).toEqual({ type: "text", text: "1" });
    expect(opened).toEqual([]);
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "1" });
    expect(opened).toEqual(["past due"]);
  });

  it("performs recorded actions only after onInput has returned, in the order fired", () => {
    const order: string[] = [];
    const twice = defineButton({
      actions: { first: "string", second: "string" },
      initialState: 0,
      onInput: (n, _event, act) => {
        act.first("a");
        act.second("b");
        order.push("reduced");
        return n + 1;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
    const button = createButton(twice, {
      first: (s: string) => {
        order.push(`first ${s}`);
      },
      second: (s: string) => {
        order.push(`second ${s}`);
      },
    });
    button.deliver(tap);
    expect(order).toEqual(["reduced", "first a", "second b"]);
  });

  it("fires nothing and changes nothing when onInput throws", () => {
    const opened: string[] = [];
    const throwing = defineButton({
      actions: { open: "string" },
      initialState: 0,
      onInput: (_n, _event, act) => {
        act.open("x");
        throw new Error("no");
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
    const button = createButton(throwing, {
      open: (s: string) => {
        opened.push(s);
      },
    });
    expect(() => button.deliver(tap)).toThrow("no");
    expect(opened).toEqual([]);
    expect(button.render()).toEqual({ type: "text", text: "0" });
  });

  it("refuses to mount when a declared action has no sink", () => {
    expect(() => createButton(opener)).toThrow(/fires the action "open", but no sink is bound/);
  });

  it("refuses to mount when a sink is bound to an action nothing declares", () => {
    expect(() => createButton(recorder, { open: () => undefined })).toThrow(/bound to "open", but the button declares no such action/);
  });

  it("types act by the declared actions and their payload kinds", () => {
    defineButton({
      actions: { open: "string" },
      initialState: 0,
      onInput: (n, _event, act) => {
        // @ts-expect-error `open` carries a string, not a number.
        act.open(1);
        return n;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });

  it("gives a button that declares no actions nothing to fire", () => {
    defineButton({
      initialState: 0,
      onInput: (n, _event, act) => {
        // @ts-expect-error no action is declared.
        act.open("x");
        return n;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });
});

describe("a button hears a hold as it hears a tap", () => {
  it("delivers a hold to onInput as its own event kind", () => {
    const button = createButton(recorder);
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "hold" });
    expect(button.deliver(tap)).toEqual({ type: "text", text: "hold,tap" });
  });

  it("reaches a button that leaves the event unread, so it hears a tap and a hold alike", () => {
    const counting = defineButton({
      initialState: 0,
      onInput: (n) => n + 1,
      render: (n) => ({ type: "text", text: String(n) }),
    });
    const button = createButton(counting);
    button.deliver(tap);
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "2" });
  });
});
