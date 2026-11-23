/** Owed timer work is selected by the deck clock; the test deck records bodies without executing them. */
import {
  defineDeck,
  page,
  reaction,
  STREAM_DECK_PLUS_XL,
} from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it, vi } from "vitest";
import deck from "../src/deck.js";
import {
  chime,
  endFocus,
  endFocusAfterUndo,
  focus,
  startFocus,
} from "../src/sources/focus.js";

/** A completed marker is an entry even when the source's due plan omitted old feedback. */
const unconditionalEndedChime = reaction({
  name: "ended chime",
  read: (view) =>
    view.data(focus).value?.ended === true ? "ended" : undefined,
  enter: chime(),
});

/** Optional feedback guards its own entry with the same clock used by due selection. */
const timelyEndedChime = reaction({
  name: "timely ended chime",
  read: (view) => {
    const timer = view.data(focus).value;
    return timer?.ended === true &&
      timer.endsAt !== undefined &&
      view.now.getTime() - timer.endsAt.getTime() <= 1000
      ? "ended"
      : undefined;
  },
  enter: chime(),
});

// Clock and restart boundaries are repeated without wall-clock delays in the test.
describe.each(Array.from({ length: 20 }, (_, index) => index + 1))(
  "focus obligation repetition %i",
  () => {
    it.each(["success", "undo failure", "write refusal"] as const)(
      "marks required undo only after external success (%s)",
      async (outcome) => {
        const undone = Promise.withResolvers<undefined>();
        const write = vi
          .fn<Parameters<typeof endFocusAfterUndo>[1]["write"]>()
          .mockResolvedValue(undefined);
        if (outcome === "write refusal")
          write.mockRejectedValue(new Error("write refused"));
        const finishing = endFocusAfterUndo(() => undone.promise, { write });
        const observed = finishing.catch((error: unknown) => error);
        expect(write).not.toHaveBeenCalled();
        if (outcome === "undo failure") undone.reject(new Error("undo failed"));
        else undone.resolve(undefined);
        const result = await observed;
        if (outcome === "undo failure") {
          expect(write).not.toHaveBeenCalled();
          expect(result).toEqual(new Error("undo failed"));
        } else {
          expect(write).toHaveBeenCalledOnce();
          const call = write.mock.calls[0];
          if (call === undefined) throw new Error("Missing acknowledgement");
          expect(call[0]).toBe(focus);
          const endsAt = new Date("2026-11-02T11:05");
          expect(
            call[1]({ endsAt, pausedLeftMs: undefined, ended: undefined }),
          ).toEqual({ endsAt, pausedLeftMs: undefined, ended: true });
          expect(result).toEqual(
            outcome === "write refusal"
              ? new Error("write refused")
              : undefined,
          );
        }
      },
    );

    it("a restart from the acknowledged record owes no end", async () => {
      const live = await startDeck(deck, {
        at: "2026-11-02T11:25",
        data: [
          serving(focus, {
            endsAt: new Date("2026-11-02T11:05"),
            pausedLeftMs: undefined,
            ended: true,
          }),
        ],
      });
      expect(live.fired).toEqual([]);
    });
    it("records the end after a settled start and selects a chime only after the end works", async () => {
      const live = await startDeck(deck, { at: "2026-11-02T10:40" });
      await live.key(0, 3).tap();
      await live.workRun(startFocus);
      await live.advance(25 * 60_000);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
      ]);
      await live.workRun(endFocus);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
        "chime",
      ]);
    });
    it("waits for the start to settle, then selects its end at the moment", async () => {
      const live = await startDeck(deck, { at: "2026-11-02T10:40" });
      await live.key(0, 3).tap();
      await live.advance(25 * 60_000);
      expect(live.fired.map((fired) => fired.action)).toEqual(["startFocus"]);
      await live.workRun(startFocus);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
      ]);
      await live.workRun(endFocus);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
        "chime",
      ]);
    });
    it("ends a timer loaded late without selecting an old chime", async () => {
      const live = await startDeck(deck, {
        at: "2026-11-02T11:10",
        data: [
          serving(focus, {
            endsAt: new Date("2026-11-02T11:05"),
            pausedLeftMs: undefined,
            ended: undefined,
          }),
        ],
      });
      expect(live.fired).toEqual([{ action: "endFocus" }]);
      expect(
        live.logged.some((line) => line.includes("endFocus began late")),
      ).toBe(true);
      await live.workRun(endFocus);
      expect(live.fired).toEqual([{ action: "endFocus" }]);
    });
    it("waits beyond the end for the start's outcome and then ends once without old feedback", async () => {
      const live = await startDeck(deck, { at: "2026-11-02T10:40" });
      await live.key(0, 3).tap();
      await live.advance(45 * 60_000);
      expect(live.fired.map((fired) => fired.action)).toEqual(["startFocus"]);
      // Waiting for the timer's exclusive group must leave an unrelated page press usable.
      await live.key(3, 8).tap();
      expect(live.page).toBe("tasks");
      expect(live.fired.map((fired) => fired.action)).toEqual(["startFocus"]);
      await live.workRun(startFocus);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
      ]);
      expect(live.logged).toContain(
        `focus: what was due at ${new Date("2026-11-02T11:05").toISOString()}: endFocus began late, at ${new Date("2026-11-02T11:25").toISOString()}`,
      );
      await live.workRun(endFocus);
      await live.advance(60_000);
      expect(live.fired.map((fired) => fired.action)).toEqual([
        "startFocus",
        "endFocus",
      ]);
    });

    it.each([false, true])(
      "a feedback reaction makes its own late choice (clock guard: %s)",
      async (guarded) => {
        const definition = defineDeck({
          device: STREAM_DECK_PLUS_XL,
          dueSources: [focus],
          pages: [page("home", [])],
          reactions: [guarded ? timelyEndedChime : unconditionalEndedChime],
        });
        const live = await startDeck(definition, {
          at: "2026-11-02T11:25",
          data: [
            serving(focus, {
              endsAt: new Date("2026-11-02T11:05"),
              pausedLeftMs: undefined,
              ended: undefined,
            }),
          ],
        });
        expect(live.fired.map((fired) => fired.action)).toEqual(
          guarded ? ["endFocus"] : ["endFocus", "chime"],
        );
        await live.workRun(endFocus);
        expect(live.fired.map((fired) => fired.action)).toEqual(
          guarded ? ["endFocus"] : ["endFocus", "chime"],
        );
      },
    );
  },
);
