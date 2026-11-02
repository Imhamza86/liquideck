/**
 * An action that carries nothing, on the headless deck: a key and a flow
 * fire it, the sink the layout binds is called once with no argument, and
 * the recorder shows it as `{ action }` with no payload, so a test asserts
 * that it fired without writing a value nobody sent.
 */
import { STREAM_DECK_PLUS_XL, defineDataButton, defineFlow, defineLayout, defineSource } from "@liquideck/core";
import { describe, expect, it, vi } from "vitest";

import { createHeadlessDeck, mockSource } from "../src/index.js";

/** The client the past-due key reads; the deck mounts a mock in its place. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { pastDue: "integer" },
  fetch: () => Promise.reject(new Error("never fetched")),
});

/** A key showing the past-due count that opens the Forecast on any press. */
const pastDue = defineDataButton({
  accepts: { pastDue: "integer" },
  actions: { openForecast: "none" },
  onPress: (_press, act) => {
    act.openForecast();
  },
  render: (counts) => ({ type: "text", text: counts ? String(counts.pastDue) : "…" }),
});

/** A dial that counts turns and starts over on a press, saying so with an action that carries nothing. */
const turns = defineFlow({
  actions: { startedOver: "none" },
  initialState: 0,
  onEvent: (n, event, act) => {
    if (event.type === "press") {
      act.startedOver();
      return 0;
    }
    return event.type === "rotate" ? n + event.ticks : n;
  },
  surface: (n) => ({ strip: { type: "text", text: String(n) } }),
});

const PAST_DUE = { row: 0, column: 0 } as const;

/** The deck, with each sink a spy run for real so the test sees what it was called with. */
function mount(): { deck: ReturnType<typeof createHeadlessDeck>; openForecast: ReturnType<typeof vi.fn>; startedOver: ReturnType<typeof vi.fn> } {
  const openForecast = vi.fn();
  const startedOver = vi.fn();
  const layout = defineLayout({
    device: STREAM_DECK_PLUS_XL,
    keys: [{ slot: PAST_DUE, button: pastDue, source: taskCounts, actions: { openForecast } }],
    flows: [{ flow: turns, dial: 0, actions: { startedOver } }],
  });
  return { deck: createHeadlessDeck(layout, { sources: [mockSource(taskCounts, { seed: 1 })], real: [openForecast, startedOver] }), openForecast, startedOver };
}

describe("an action that carries nothing, on the headless deck", () => {
  it("fires from a key into its sink once, with nothing, and is recorded with no payload", () => {
    const { deck, openForecast } = mount();
    deck.tap(PAST_DUE);
    expect(openForecast.mock.calls).toEqual([[]]);
    expect(deck.key(PAST_DUE).fired).toStrictEqual([{ action: "openForecast" }]);
  });

  it("fires from a flow into its sink once, with nothing, and is recorded with no payload", () => {
    const { deck, startedOver } = mount();
    deck.dial(0).rotate(3);
    expect(deck.dial(0).press()).toEqual({ strip: { type: "text", text: "0" } });
    expect(startedOver.mock.calls).toEqual([[]]);
    expect(deck.dial(0).fired).toStrictEqual([{ action: "startedOver" }]);
  });
});
