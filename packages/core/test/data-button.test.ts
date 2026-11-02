/**
 * The data button: a button whose state is the data it accepts. Its render
 * is handed the last data, or `undefined` before the first, beside the
 * freshness every button gets; a press fires actions and changes nothing the
 * key shows. The definition needs no annotation and no cast, and the result
 * is an ordinary button definition the layout and every surface accept.
 */
import { describe, expect, it } from "vitest";

import { createButton, defineDataButton, defineLayout, STREAM_DECK_PLUS_XL, defineSource } from "../src/index.js";
import type { ButtonDefinition, Freshness } from "../src/index.js";

/** A key showing an overdue count, with a marker while the data is stale. */
const overdue = defineDataButton({
  accepts: { overdue: "integer" },
  actions: { open: "string" },
  onPress: (press, act) => {
    if (press.type === "hold") act.open("overdue");
  },
  render: (counts, { stale }) => ({ type: "text", text: `${counts ? String(counts.overdue) : "…"}${stale ? "!" : ""}` }),
});

describe("defineDataButton", () => {
  it("renders the key with no data before anything arrives", () => {
    const button = createButton(overdue, { open: () => undefined });
    expect(button.render()).toEqual({ type: "text", text: "…" });
  });

  it("shows each delivery's data, the newest replacing the last", () => {
    const button = createButton(overdue, { open: () => undefined });
    expect(button.deliver({ type: "data", data: { overdue: 4 } })).toEqual({ type: "text", text: "4" });
    expect(button.deliver({ type: "data", data: { overdue: 2 } })).toEqual({ type: "text", text: "2" });
  });

  it("keeps the last data after a failure and marks it stale, then clears the mark on new data", () => {
    const button = createButton(overdue, { open: () => undefined });
    button.deliver({ type: "data", data: { overdue: 4 } });
    expect(button.deliver({ type: "failure", message: "OmniFocus is not running" })).toEqual({ type: "text", text: "4!" });
    expect(button.deliver({ type: "data", data: { overdue: 5 } })).toEqual({ type: "text", text: "5" });
  });

  it("marks nothing stale on a failure before the first data", () => {
    const button = createButton(overdue, { open: () => undefined });
    expect(button.deliver({ type: "failure", message: "gone" })).toEqual({ type: "text", text: "…" });
  });

  it("fires on the gesture onPress names and leaves what the key shows alone", () => {
    const opened: string[] = [];
    const button = createButton(overdue, { open: (state: string) => void opened.push(state) });
    button.deliver({ type: "data", data: { overdue: 3 } });

    expect(button.deliver({ type: "tap" })).toEqual({ type: "text", text: "3" });
    expect(opened).toEqual([]);
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "3" });
    expect(opened).toEqual(["overdue"]);
  });

  it("ignores a press on a key that names no onPress", () => {
    const bare = defineDataButton({
      accepts: { overdue: "integer" },
      render: (counts) => ({ type: "text", text: counts ? String(counts.overdue) : "…" }),
    });
    const button = createButton(bare);
    button.deliver({ type: "data", data: { overdue: 1 } });
    expect(button.deliver({ type: "tap" })).toEqual({ type: "text", text: "1" });
    expect(button.deliver({ type: "hold" })).toEqual({ type: "text", text: "1" });
  });

  it("fires nothing and keeps the data when onPress throws", () => {
    const opened: string[] = [];
    const throwing = defineDataButton({
      accepts: { overdue: "integer" },
      actions: { open: "string" },
      onPress: (_press, act) => {
        act.open("overdue");
        throw new Error("broken");
      },
      render: (counts) => ({ type: "text", text: counts ? String(counts.overdue) : "…" }),
    });
    const button = createButton(throwing, { open: (state: string) => void opened.push(state) });
    button.deliver({ type: "data", data: { overdue: 2 } });
    expect(() => button.deliver({ type: "tap" })).toThrow("broken");
    expect(opened).toEqual([]);
    expect(button.render()).toEqual({ type: "text", text: "2" });
  });

  it("hands render the data as typed by accepts, or undefined, beside freshness, with no annotation", () => {
    const seen: [unknown, Freshness][] = [];
    const watching = defineDataButton({
      accepts: { overdue: "integer" },
      render: (counts, freshness) => {
        seen.push([counts, freshness]);
        const count: number | undefined = counts?.overdue;
        return { type: "text", text: String(count) };
      },
    });
    const button = createButton(watching);
    button.render();
    button.deliver({ type: "data", data: { overdue: 7 } });
    button.deliver({ type: "failure", message: "gone" });
    expect(seen).toEqual([
      [undefined, { stale: false }],
      [{ overdue: 7 }, { stale: false }],
      [{ overdue: 7 }, { stale: true }],
    ]);
  });

  it("is a button definition whose state is the last data, accepted by the layout like any data button", () => {
    const definition: ButtonDefinition<{ readonly overdue: number } | undefined, { readonly overdue: number }, { readonly open: "string" }> = overdue;
    const counts = defineSource({ name: "counts", shape: { overdue: "integer", dueToday: "integer" }, fetch: () => Promise.resolve({ overdue: 1, dueToday: 2 }) });
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 0, column: 0 }, button: definition, source: counts, actions: { open: () => undefined } }],
    });
    expect(layout.keys).toHaveLength(1);
  });

  it("rejects a render that reads a field accepts does not declare", () => {
    defineDataButton({
      accepts: { overdue: "integer" },
      render: (counts) => ({
        type: "text",
        // @ts-expect-error `dueToday` is not a field the button accepts.
        text: String(counts?.dueToday),
      }),
    });
  });

  it("rejects an action fired with the wrong payload or not declared", () => {
    defineDataButton({
      accepts: { overdue: "integer" },
      actions: { open: "string" },
      onPress: (_press, act) => {
        // @ts-expect-error `open` carries a string, not a number.
        act.open(3);
      },
      render: () => ({ type: "text", text: "" }),
    });
    defineDataButton({
      accepts: { overdue: "integer" },
      onPress: (_press, act) => {
        // @ts-expect-error no action is declared.
        act.open("overdue");
      },
      render: () => ({ type: "text", text: "" }),
    });
  });

  it("requires accepts: a key with no data is written with defineButton", () => {
    // @ts-expect-error A data button must say what it accepts.
    defineDataButton({ render: () => ({ type: "text", text: "" }) });
  });
});
