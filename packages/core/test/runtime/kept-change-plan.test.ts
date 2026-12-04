/** The kept plan uses ordered, shape-checked values without committing cancellation or storage. */
import { describe, expect, it, vi } from "vitest";

import { diagnosticOf } from "../../src/diagnostic-error.js";
import { action, defineActions, defineDeck, defineKeptSource, mountDeck, page, STREAM_DECK_PLUS_XL, type DueWork } from "../../src/index.js";
import { refusalError } from "../../src/refusal.js";
import { planKeptChanges } from "../../src/runtime.js";
import { schemaFor } from "../../src/schema.js";
import { flush, later, MONDAY, onePage, recordingWorld } from "./helpers.js";

/** A planner source carries held data and the compiled shape used to admit replacements. */
const stateOf = (value: unknown) => ({ value, kept: { internals: { schema: schemaFor({ n: "integer", revision: "integer", "note?": "string" }) } } });

describe("planning kept changes", () => {
  it("takes back runs in order and keeps the first input and last result of each changed source", () => {
    const first = stateOf({ n: 2, revision: 5, note: "since the press" });
    const second = stateOf({ n: 2, revision: 0, note: "added" });
    const runs = [
      { takeBacks: [{ state: first, before: { n: 1, revision: 0 }, written: { n: 2, revision: 1 } }] },
      { takeBacks: [
        { state: first, before: { n: 0, revision: 0 }, written: { n: 1, revision: 0 } },
        { state: second, before: { n: 2, revision: 0 }, written: { n: 2, revision: 0, note: "added" } },
      ] },
    ];
    const one = vi.fn<(data: unknown) => unknown>(() => ({ n: -0, revision: 6 }));
    const two = vi.fn<(data: unknown) => unknown>(() => ({ n: 7, revision: 6 }));
    const plan = planKeptChanges(runs, [{ state: first, change: one }, { state: first, change: two }]);

    expect(one).toHaveBeenCalledExactlyOnceWith({ n: 0, revision: 5, note: "since the press" });
    expect(two).toHaveBeenCalledExactlyOnceWith({ n: 0, revision: 6 });
    expect(plan).toEqual({
      values: new Map([[first, { n: 7, revision: 6 }], [second, { n: 2, revision: 0 }]]),
      changes: new Map([[first, { state: first, before: { n: 0, revision: 5, note: "since the press" }, written: { n: 7, revision: 6 } }]]),
    });
    expect(first.value).toEqual({ n: 2, revision: 5, note: "since the press" });
    expect(second.value).toEqual({ n: 2, revision: 0, note: "added" });
  });

  it("uses readiness's staged values and simulates a sibling's take-back without changing the stage", () => {
    const state = stateOf({ n: 0, revision: 0 });
    const staged = new Map([[state, { n: 2, revision: 4 }]]);
    const runs = [{ takeBacks: [{ state, before: { n: 0, revision: 0 }, written: { n: 2, revision: 0 } }] }];
    const change = vi.fn<(data: unknown) => unknown>(() => ({ n: 3, revision: 4 }));

    expect(planKeptChanges(runs, [{ state, change }], staged)).toEqual({
      values: new Map([[state, { n: 3, revision: 4 }]]),
      changes: new Map([[state, { state, before: { n: 0, revision: 4 }, written: { n: 3, revision: 4 } }]]),
    });
    expect(change).toHaveBeenCalledExactlyOnceWith({ n: 0, revision: 4 });
    expect(staged.get(state)).toEqual({ n: 2, revision: 4 });
  });

  it("refuses an invalid intermediate change even when the next change would make it valid", () => {
    const first = stateOf({ n: 0, revision: 0 });
    const second = stateOf({ n: 0, revision: 0 });
    const after = vi.fn(() => ({ n: 3, revision: 0 }));
    const plan = planKeptChanges([], [
      { state: first, change: () => ({ n: 1, revision: 0 }) },
      { state: second, change: () => ({ n: 1.5, revision: 0 }) },
      { state: second, change: after },
    ]);

    expect(after).not.toHaveBeenCalled();
    if (!("refusal" in plan)) throw new Error("Expected the intermediate change to be refused");
    expect(plan.state).toBe(second);
    const error = refusalError(plan.refusal);
    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe("a write outside its shape was refused: $.n: expected an integer, got 1.5");
    expect(diagnosticOf(error)).toBeDefined();
    expect(first.value).toEqual({ n: 0, revision: 0 });
  });

  it("retains the updater's refusal text and stops after that change", () => {
    const state = stateOf({ n: 0, revision: 0 });
    const thrown = Object.defineProperty(new Error(), "message", { value: 42 });
    const after = vi.fn(() => ({ n: 3, revision: 0 }));
    const plan = planKeptChanges([], [{ state, change: () => { throw thrown; } }, { state, change: after }]);

    expect(plan).toEqual({ state, refusal: { refused: "42" } });
    expect(after).not.toHaveBeenCalled();
  });

  it("lets readiness skip a non-record take-back and preserves the dispatch invariant", () => {
    const state = stateOf({ n: 0, revision: 0 });
    const runs = [{ takeBacks: [{ state, before: undefined, written: { n: 0, revision: 0 } }] }];
    const change = vi.fn<(data: unknown) => unknown>(() => ({ n: 1, revision: 0 }));
    const changes = [{ state, change }];

    expect(() => planKeptChanges(runs, changes)).toThrow(new TypeError("Kept-source data must be a plain object."));
    expect(change).not.toHaveBeenCalled();
    expect(planKeptChanges(runs, changes, new Map())).toHaveProperty("changes");
    expect(change).toHaveBeenCalledExactlyOnceWith(state.value);
  });
});

describe("committing a kept plan", () => {
  it("takes a failed replacement back to the value held after its predecessor's abort callback", async () => {
    const kept = defineKeptSource({ name: "kept", shape: { n: "integer", revision: "integer" }, initial: { n: 0, revision: 0 } });
    const { first, replace } = defineActions({ exclusive: true }, {
      first: action(() => undefined, { expect: () => kept.patch(data => ({ ...data, n: 1 })) }),
      replace: action(() => undefined, { expect: () => kept.patch(data => ({ ...data, n: 2 })) }),
    });
    const { edit } = defineActions({ edit: action(() => undefined) });
    const recording = recordingWorld();
    const running = mountDeck(onePage(), { at: MONDAY, world: recording.world, log: () => undefined });
    try {
      running.read(kept);
      await flush();
      running.perform([edit(), first()]);
      const [editor, predecessor] = recording.runs;
      if (editor === undefined || predecessor === undefined) throw new Error("Expected both runs to start");
      predecessor.request.context.signal.addEventListener("abort", () => {
        void editor.request.context.write(kept, data => ({ ...data, revision: 3 }));
      }, { once: true });

      running.perform(replace());
      expect(running.read(kept).value).toEqual({ n: 2, revision: 0 });
      const replacement = recording.runs[2];
      if (replacement === undefined) throw new Error("Expected the replacement to start");
      replacement.fail("offline");
      await flush();
      expect(running.read(kept).value).toEqual({ n: 0, revision: 3 });
      expect(recording.stored.get("kept")).toEqual({ n: 0, revision: 3 });
    } finally { running.stop(); }
  });

  it.each(["revision", "n"] as const)("completes due take-back when logging adds a throwing getter on %s", async field => {
    const moment = later(1000);
    const second = defineKeptSource({ name: "second", shape: { n: "integer", revision: "integer" }, initial: { n: 0, revision: 0 } });
    const { due, edit } = defineActions({
      due: action(() => undefined, { expect: () => [first.patch(() => ({ n: 1 })), second.patch(data => ({ ...data, n: 1 }))] }),
      edit: action(() => undefined),
    });
    const first = defineKeptSource({ name: "first", shape: { n: "integer" }, initial: { n: 0 }, due: (): DueWork => ({ at: moment, perform: () => due() }) });
    const recording = recordingWorld();
    const lines: string[] = [];
    const unreadable = vi.fn(() => { throw new Error("the log callback made this field unreadable"); });
    const reporting = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], dueSources: [first] }), {
      at: MONDAY, world: recording.world, log: line => {
        lines.push(line);
        if (line.includes("take-back of first:")) {
          const editor = recording.runs.find(run => run.request.action === "edit");
          if (editor === undefined) throw new Error("Expected the editor to start");
          void editor.request.context.write(second, data => ({ ...data, n: 5 }));
          const held = running.read(second).value;
          if (held === undefined) throw new Error("Expected the editor's value to be held");
          // A log callback can mutate a held object after restoration was planned.
          Object.defineProperty(held, field, { enumerable: true, get: unreadable });
        }
      },
    });
    try {
      running.read(second);
      await flush();
      running.advanceTo(moment);
      running.perform(edit());
      await flush();
      const run = recording.runs.find(run => run.request.action === "due");
      if (run === undefined) throw new Error("Expected due work to start");
      run.fail("offline");
      await flush();

      const prefix = `first: what was due at ${moment.toISOString()}: due failed: offline; take-back of `;
      const takeBack = lines.filter(line => line.includes("take-back of"));
      const firstLine = `${prefix}first: all changed fields restored in memory`;
      if (field === "revision") {
        expect(takeBack).toEqual([firstLine, `${prefix}second: no changed fields restored in memory`]);
        expect(unreadable).not.toHaveBeenCalled();
        expect(reporting).not.toHaveBeenCalled();
      } else {
        expect(takeBack).toEqual([firstLine]);
        expect(unreadable).toHaveBeenCalledTimes(1);
        expect(reporting).toHaveBeenCalledWith(expect.stringContaining("Deck callback failed: Error: the log callback made this field unreadable"));
      }
      expect(running.read(first).expected).toBe(false);
      expect(running.read(second)).toMatchObject({ value: { n: 0, revision: 0 }, expected: false });
      expect(recording.stored.get("first")).toEqual({ n: 0 });
      expect(recording.stored.get("second")).toEqual({ n: 0, revision: 0 });
    } finally {
      running.stop();
      reporting.mockRestore();
    }
  });
});
