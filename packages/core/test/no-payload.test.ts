/**
 * An action that carries nothing: declared `"none"`, fired as `act.name()`,
 * and bound at the layout to a sink that takes nothing. The compiler holds
 * the contract at both ends, and at mount the sink is called with no
 * argument, so nothing stands in for a payload anywhere. `"none"` is a word
 * of actions alone: no source serves it and no key accepts it.
 */
import { describe, expect, it, vi } from "vitest";

import { STREAM_DECK_PLUS_XL, createButton, createFlow, defineDataButton, defineFlow, defineLayout, defineSource } from "../src/index.js";

/** The client the past-due key reads; its fetch is never reached here. */
const taskCounts = defineSource({
  name: "task-counts",
  shape: { pastDue: "integer" },
  fetch: () => Promise.resolve({ pastDue: 3 }),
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

/** The sink the run bound its open-Forecast action to. */
const openForecast = (): void => undefined;

describe("an action that carries nothing, in the types", () => {
  it("is fired with no argument, and refuses one", () => {
    defineDataButton({
      accepts: { pastDue: "integer" },
      actions: { openForecast: "none" },
      onPress: (_press, act) => {
        act.openForecast();
        // @ts-expect-error `openForecast` carries nothing, so it takes no argument.
        act.openForecast(true);
      },
      render: () => ({ type: "text", text: "" }),
    });
  });

  it("binds at the layout to a sink that takes nothing, on a key and on a flow", () => {
    const layout = defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [{ slot: { row: 0, column: 0 }, button: pastDue, source: taskCounts, actions: { openForecast } }],
      flows: [{ flow: turns, dial: 0, actions: { startedOver: () => undefined } }],
    });
    expect(layout.keys).toHaveLength(1);
  });

  it("refuses at the layout a sink that needs an argument", () => {
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [
        // @ts-expect-error `openForecast` carries nothing, and this sink needs a perspective.
        { slot: { row: 0, column: 0 }, button: pastDue, source: taskCounts, actions: { openForecast: (perspective: string) => perspective.length } },
      ],
    });
    defineLayout({
      device: STREAM_DECK_PLUS_XL,
      keys: [],
      // @ts-expect-error `startedOver` carries nothing, and this sink needs a count.
      flows: [{ flow: turns, dial: 0, actions: { startedOver: (count: number) => count + 1 } }],
    });
  });

  it("is no kind a source can serve or a key can accept", () => {
    defineSource({
      name: "nothing",
      // @ts-expect-error "none" is no kind of data.
      shape: { forecast: "none" },
      fetch: () => Promise.reject(new Error("never fetched")),
    });
    defineDataButton({
      // @ts-expect-error "none" is no kind of data.
      accepts: { forecast: "none" },
      render: () => ({ type: "text", text: "" }),
    });
  });
});

describe("an action that carries nothing, at mount", () => {
  it("reaches a key's sink once, with no argument", () => {
    const sink = vi.fn();
    const button = createButton(pastDue, { openForecast: sink });
    button.deliver({ type: "tap" });
    expect(sink.mock.calls).toEqual([[]]);
  });

  it("reaches a flow's sink once, with no argument", () => {
    const sink = vi.fn();
    const flow = createFlow(turns, { startedOver: sink });
    flow.deliver({ type: "rotate", ticks: 2 });
    flow.deliver({ type: "press" });
    expect(sink.mock.calls).toEqual([[]]);
  });
});
