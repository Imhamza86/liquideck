/**
 * A sink that fails on the deck. The adapter binds the layout's sinks
 * through core, so a sink that rejects or throws reaches the plugin's sink
 * log once, with the action's name and the placement that fired it, and the
 * plugin's log line names both the way the input log names controls. The
 * adapter keeps handling events: the key still counts the press, the next
 * press is handled, and a dial still turns. Proven against the fake SDK
 * with sinks written for this test that fail on purpose; nothing is
 * installed and nothing real runs.
 */
import { KEY_IMAGE_MS, STREAM_DECK_PLUS_XL, defineButton, defineFlow, defineLayout, level } from "@liquideck/core";
import type { SinkFailure } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { describeSinkFailure, mountLayout } from "../src/adapter.js";
import type { Ticker } from "../src/adapter.js";
import { createFakeSdk } from "./fake-sdk.js";
import failingSinkDeck from "./failing-sink-deck/layout.js";

/** A key that counts its taps and opens a list on each. */
const opener = defineButton({
  actions: { open: "string" },
  initialState: 0,
  onInput: (count, event, act) => {
    act.open("past due");
    return event.type === "tap" ? count + 1 : count;
  },
  render: (count) => ({ type: "text", text: String(count) }),
});

/** A dial turning the volume, or the brightness after a press. */
const startMode = "volume" as "volume" | "brightness";
const avDial = defineFlow({
  children: { volume: level({ from: 50 }), brightness: level({ from: 80 }) },
  initialState: startMode,
  onEvent: (mode, event) => (event.type === "press" ? (mode === "volume" ? "brightness" : "volume") : mode),
  route: (mode) => mode,
  surface: (mode, levels) => ({ strip: { type: "text", text: `${mode}\n${String(levels[mode])}` } }),
});

const OPENER = { row: 0, column: 2 };

/** A clock that moves only when the test says, and a timer that never fires on its own. */
function stillTicker(): Ticker & { advance(ms: number): void } {
  let time = 0;
  return {
    now: () => time,
    after: () => () => undefined,
    advance: (ms) => {
      time += ms;
    },
  };
}

/** The lines of text a key or slice image shows. */
function linesOf(image: string | undefined): string[] {
  const svg = Buffer.from((image ?? "").slice("data:image/svg+xml;base64,".length), "base64").toString("utf8");
  return [...svg.matchAll(/<tspan[^>]*>([^<]*)<\/tspan>/g)].map((match) => match[1] ?? "");
}

/** Wait for every promise already settled to have its handlers run. */
async function settle(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe("a failing sink on the deck", () => {
  /** The layout mounted on the fake deck with the given sinks, and what the plugin's sink log heard. */
  function mounted(open: (list: string) => unknown, setVolume: (n: number) => unknown = () => undefined) {
    const keyPlacement = { slot: OPENER, button: opener, actions: { open } } as const;
    const dialPlacement = { flow: avDial, dial: 0, actions: { volume: { set: setVolume }, brightness: { set: () => undefined } } } as const;
    const layout = defineLayout({ device: STREAM_DECK_PLUS_XL, keys: [keyPlacement], flows: [dialPlacement] });
    const failures: SinkFailure[] = [];
    const ticker = stillTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, layout, { ticker, sinkLog: (failure) => failures.push(failure) });
    return { sdk, ticker, failures, keyPlacement, dialPlacement };
  }

  it("logs a rejected sink once with the action and the key, and keeps handling presses", async () => {
    const error = new Error("OmniFocus is not installed");
    const { sdk, ticker, failures, keyPlacement } = mounted(() => Promise.reject(error));
    const key = sdk.appear(OPENER);

    sdk.tap(key);
    expect(linesOf(sdk.imageAt(key))).toEqual(["1"]);
    await settle();
    expect(failures).toEqual([{ action: "open", placement: keyPlacement, message: "OmniFocus is not installed", cause: error }]);
    expect(failures.map(describeSinkFailure)).toEqual(['Action "open" on key 0,2 failed: OmniFocus is not installed']);

    ticker.advance(KEY_IMAGE_MS);
    sdk.tap(key);
    await settle();
    expect(linesOf(sdk.imageAt(key))).toEqual(["2"]);
    expect(failures).toHaveLength(2);
  });

  it("logs a sink that throws without the throw reaching the SDK's event", () => {
    const { sdk, failures } = mounted(() => {
      throw new Error("no such list");
    });
    const key = sdk.appear(OPENER);

    expect(() => {
      sdk.tap(key);
    }).not.toThrow();
    expect(linesOf(sdk.imageAt(key))).toEqual(["1"]);
    expect(failures.map(describeSinkFailure)).toEqual(['Action "open" on key 0,2 failed: no such list']);
  });

  it("logs a flow's failing child action by its dotted name and the dial, and the dial keeps turning", async () => {
    const { sdk, ticker, failures, dialPlacement } = mounted(
      () => undefined,
      () => Promise.reject(new Error("the speakers are gone")),
    );
    const dial = sdk.appear({ row: 0, column: 0 }, "Encoder");

    sdk.rotate(dial, 3);
    await settle();
    expect(failures.map((failure) => failure.placement)).toEqual([dialPlacement]);
    expect(failures.map(describeSinkFailure)).toEqual(['Action "volume.set" on dial 0 failed: the speakers are gone']);

    ticker.advance(KEY_IMAGE_MS);
    sdk.rotate(dial, 1);
    expect(linesOf(sdk.imageAt(dial))).toEqual(["volume", "54"]);
  });

  it("logs the manual-check deck's failing sink on every tap, and the key keeps counting", async () => {
    const failures: SinkFailure[] = [];
    const ticker = stillTicker();
    const sdk = createFakeSdk({ now: ticker.now });
    mountLayout(sdk, failingSinkDeck, { ticker, sinkLog: (failure) => failures.push(failure) });
    const key = sdk.appear({ row: 0, column: 0 });

    sdk.tap(key);
    ticker.advance(KEY_IMAGE_MS);
    sdk.tap(key);
    await settle();
    expect(linesOf(sdk.imageAt(key))).toEqual(["2"]);
    expect(failures.map(describeSinkFailure)).toEqual([
      'Action "open" on key 0,0 failed: this sink fails on purpose',
      'Action "open" on key 0,0 failed: this sink fails on purpose',
    ]);
  });
});
