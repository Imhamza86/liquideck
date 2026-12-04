/** Refused writes preserve the error seen by callers and the order of refusal reporting. */
import { describe, expect, it } from "vitest";

import { diagnostic } from "../../src/diagnostic.js";
import { diagnosticError } from "../../src/diagnostic-error.js";
import { action, defineActions, defineDeck, defineKeptSource, mountDeck, page, STREAM_DECK_PLUS_XL, type DueWork, type World } from "../../src/index.js";
import { flush, later, MONDAY, recordingWorld } from "./helpers.js";

type Origin = "ordinary" | "due";

/** A recorded run exposes write promises directly, without action-body error handling. */
function writer(origin: Origin, options: { readonly load?: World["load"]; readonly onLog?: (line: string) => void } = {}) {
  const moment = later(1000);
  const { change } = defineActions({ change: action(() => undefined) });
  const clock = defineKeptSource({ name: "clock", shape: { n: "integer" }, initial: { n: 0 },
    ...(origin === "due" ? { due: () => ({ at: moment, perform: () => change() }) } : {}),
  });
  const recording = recordingWorld();
  const lines: string[] = [];
  const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], dueSources: origin === "due" ? [clock] : [] }), {
    at: MONDAY, world: { ...recording.world, load: source => options.load?.(source) ?? recording.world.load(source) },
    log: line => { lines.push(line); options.onLog?.(line); },
  });
  const open = async () => {
    running.read(clock);
    await flush();
    if (origin === "due") running.advanceTo(moment);
    else running.perform(change());
    const context = recording.runs[0]?.request.context;
    if (context === undefined) throw new Error("Expected the write's run to dispatch");
    return context;
  };
  return { clock, lines, open, running };
}

/** Follow ready work through its microtasks, with a distinct outcome if the promise stays pending. */
function writeOutcome(writing: Promise<void>): Promise<unknown> {
  return Promise.race([writing.catch((error: unknown) => error), flush().then(() => "write still pending")]);
}

describe("kept write refusals", () => {
  it.each(["ordinary", "due"] as const)("rejects a write when the %s run's updater throws an Error with a numeric message", async origin => {
    const { clock, lines, open, running } = writer(origin);
    try {
      const { write } = await open();
      const thrown = Object.defineProperty(new Error(), "message", { value: 42 });
      const outcome = await writeOutcome(write(clock, () => { throw thrown; }));
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).message).toBe("clock: 42");
      expect(lines).toEqual([origin === "ordinary"
        ? "clock: a write from the run of change failed: clock: 42"
        : `clock: what was due at ${later(1000).toISOString()}: change: its write of clock was refused: clock: 42`]);
    } finally { running.stop(); }
  });

  it("reports a due expectation whose updater throws an Error with a numeric message", async () => {
    const moment = later(1000);
    const thrown = Object.defineProperty(new Error(), "message", { value: 42 });
    const { change } = defineActions({ change: action(() => undefined, { expect: () => clock.patch(() => { throw thrown; }) }) });
    const clock = defineKeptSource({ name: "clock", shape: { n: "integer" }, initial: { n: 0 }, due: (): DueWork => ({ at: moment, perform: () => change() }) });
    const recording = recordingWorld();
    const lines: string[] = [];
    const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], dueSources: [clock] }), {
      at: MONDAY, world: recording.world, log: line => lines.push(line),
    });
    try {
      await flush();
      running.advanceTo(moment);
      expect(lines).toContain(`clock: what was due at ${moment.toISOString()} was not performed: its effects were refused: clock: 42`);
      expect(recording.runs).toEqual([]);
    } finally { running.stop(); }
  });

  it.each(["ordinary", "due"] as const)("logs a forwarded diagnostic from the %s run and rejects the write with the original error without reading its message", async origin => {
    const fresh = defineKeptSource({ name: "fresh", shape: { n: "integer" }, initial: { n: 0 } });
    const error = diagnosticError(diagnostic("kept data unavailable"));
    Object.defineProperty(error, "message", { get: () => { throw new Error("message getter was read"); } });
    const { lines, open, running } = writer(origin, {
      load: source => {
        const loaded = Promise.resolve(undefined);
        // The failure occurs while the runtime subscribes to a fresh source's load.
        return source === fresh ? Object.defineProperty(loaded, "then", { get: () => { throw error; } }) : loaded;
      },
    });
    try {
      const { write } = await open();
      expect(await writeOutcome(write(fresh, data => data))).toBe(error);
      expect(lines).toEqual([origin === "ordinary"
        ? "fresh: a write from the run of change failed: kept data unavailable"
        : `clock: what was due at ${later(1000).toISOString()}: change: its write of fresh was refused: kept data unavailable`]);
    } finally { running.stop(); }
  });

  it("captures a shape-invalid due write's error stack before publishing its refusal", async () => {
    const previousLimit = Error.stackTraceLimit;
    const { clock, open, running } = writer("due", {
      onLog: line => { if (line.includes("its write of clock was refused")) Error.stackTraceLimit = 0; },
    });
    try {
      const { write } = await open();
      // A logger can change the stack limit before the rejected write is delivered.
      Error.stackTraceLimit = 10;
      const outcome = await writeOutcome(write(clock, () => ({ n: 1.5 })));
      const limitAfterRefusal = Error.stackTraceLimit;
      Error.stackTraceLimit = previousLimit;
      expect(limitAfterRefusal).toBe(0);
      expect(outcome).toBeInstanceOf(Error);
      expect((outcome as Error).message).toBe("clock: a write outside its shape was refused: $.n: expected an integer, got 1.5");
      expect((outcome as Error).stack).toMatch(/\n\s+at /);
    } finally {
      Error.stackTraceLimit = previousLimit;
      running.stop();
    }
  });
});
