/**
 * The layout module guard accepts a value shaped like a `DeckLayout` and
 * rejects everything else, so the plugin never mounts something a user
 * project exported by mistake.
 */
import { STREAM_DECK_PLUS_XL, defineButton } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { isDeckLayout } from "../src/layout-module.js";

const button = defineButton({ initialState: 0, onInput: (n) => n + 1, render: (n) => ({ type: "text", text: String(n) }) });

describe("isDeckLayout", () => {
  it("accepts a layout with placements", () => {
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button }] })).toBe(true);
  });

  it("accepts an empty layout", () => {
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [] })).toBe(true);
  });

  it("rejects non-objects, arrays and class instances", () => {
    expect(isDeckLayout(undefined)).toBe(false);
    expect(isDeckLayout(null)).toBe(false);
    expect(isDeckLayout("layout")).toBe(false);
    expect(isDeckLayout([])).toBe(false);
    expect(isDeckLayout(new Date())).toBe(false);
  });

  it("rejects an unknown device type", () => {
    expect(isDeckLayout({ device: 7, keys: [] })).toBe(false);
    expect(isDeckLayout({ device: "13", keys: [] })).toBe(false);
  });

  it("rejects placements without a whole slot or a whole button", () => {
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0 }, button }] })).toBe(false);
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0.5, column: 0 }, button }] })).toBe(false);
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: -1, column: 0 }, button }] })).toBe(false);
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 }, button: { render: () => ({ type: "text", text: "" }) } }] })).toBe(false);
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: { row: 0, column: 0 } }] })).toBe(false);
  });

  it("rejects keys that are not a list", () => {
    expect(isDeckLayout({ device: STREAM_DECK_PLUS_XL, keys: {} })).toBe(false);
  });
});
