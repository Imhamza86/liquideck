/**
 * The button model: a live button holds its own state, applies input events
 * through the definition's `onInput`, and renders through `render`. A button
 * that declares the data it accepts receives a source's events as input,
 * typed by that shape; one that declares none receives taps alone.
 */
import { describe, expect, it } from "vitest";

import { createButton, defineButton } from "../src/index.js";
import type { ButtonDefinition, FailureEvent, InputEvent } from "../src/index.js";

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
  /** A key showing a count that a source delivers, with a marker once the source has failed. */
  const count = defineButton({
    accepts: { overdue: "integer" },
    initialState: { shown: undefined as number | undefined, stale: false },
    onInput: (state, event) => {
      switch (event.type) {
        case "data":
          return { shown: event.data.overdue, stale: false };
        case "failure":
          return { ...state, stale: true };
        case "tap":
          return state;
      }
    },
    render: ({ shown, stale }) => ({ type: "text", text: `${shown === undefined ? "?" : String(shown)}${stale ? "!" : ""}` }),
  });

  it("types the data event by its accepts shape and receives it as input beside taps", () => {
    const button = createButton(count);
    expect(button.deliver({ type: "data", data: { overdue: 4, dueToday: 9 } })).toEqual({ type: "text", text: "4" });
    expect(button.deliver({ type: "failure", message: "gone" })).toEqual({ type: "text", text: "4!" });
    expect(button.deliver(tap)).toEqual({ type: "text", text: "4!" });
    expect(button.deliver({ type: "data", data: { overdue: 2 } })).toEqual({ type: "text", text: "2" });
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

  it("gives a button that accepts no data taps alone", () => {
    defineButton({
      initialState: 0,
      onInput: (n, event) => {
        // @ts-expect-error The event is a tap; no source event can reach this button.
        const failure: FailureEvent = event;
        return n + failure.message.length;
      },
      render: (n) => ({ type: "text", text: String(n) }),
    });
  });
});
