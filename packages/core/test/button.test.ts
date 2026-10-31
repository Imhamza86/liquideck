/**
 * The button model: a live button holds its own state, applies input events
 * through the definition's `onInput`, and renders through `render`.
 */
import { describe, expect, it } from "vitest";

import { createButton, defineButton } from "../src/index.js";
import type { ButtonDefinition, InputEvent } from "../src/index.js";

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
