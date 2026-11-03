/**
 * The two forms mean the same: started at the same moments with the same
 * data and pressed the same way, the JSX deck and the object deck draw
 * identical trees on every key, dial and the strip. This is what lets the
 * validation run compare the forms on authoring alone; the behaviour tests
 * are in ../../deck/test/ and hold for both.
 */
import { serving, startDeck, type TestDeck } from "@liquideck/testing/next";
import { claude } from "../../model-a-deck-jsx/src/shared/sources/claude.js";
import { focus } from "../../model-a-deck-jsx/src/shared/sources/focus.js";
import { govee } from "../../model-a-deck-jsx/src/shared/sources/govee.js";
import { notifications } from "../../model-a-deck-jsx/src/shared/sources/notifications.js";
import { omnifocus } from "../../model-a-deck-jsx/src/shared/sources/omnifocus.js";
import { system } from "../../model-a-deck-jsx/src/shared/sources/system.js";
import { BUILD_DONE, CLAUDE_NORMAL, FOCUS_STOPPED, GOVEE_NORMAL, OMNIFOCUS_NORMAL, SYSTEM_NORMAL } from "../../model-a-deck-jsx/src/shared/test-data.js";
import { describe, expect, it } from "vitest";
import jsxDeck from "../../model-a-deck-jsx/src/deck.js";
import objectDeck from "../src/deck.js";

const ALL_DATA = [
  serving(omnifocus, OMNIFOCUS_NORMAL),
  serving(claude, CLAUDE_NORMAL),
  serving(govee, GOVEE_NORMAL),
  serving(focus, FOCUS_STOPPED),
  serving(system, SYSTEM_NORMAL),
];

/** Everything the deck draws on the page showing: 36 keys, 6 dials and the strip layer. */
const everything = (live: TestDeck) => ({
  page: live.page,
  keys: Array.from({ length: 4 }, (_, row) => Array.from({ length: 9 }, (_, column) => live.key(row, column).shows)),
  dials: ([1, 2, 3, 4, 5, 6] as const).map((number) => live.dial(number).shows),
  strip: live.strip.layer,
});

/** The same presses on both decks, then the same comparison. */
const script: readonly ((live: TestDeck) => Promise<void>)[] = [
  () => Promise.resolve(),
  (live) => live.key(0, 5).tap(),
  (live) => live.key(1, 0).tap(),
  (live) => live.emit(notifications, BUILD_DONE),
  (live) => live.dial(3).turn(3),
  (live) => live.key(3, 5).tap(),
  (live) => live.advance(1_500),
  (live) => live.key(3, 4).tap(),
  (live) => live.key(0, 0).tap(),
  (live) => live.key(3, 8).tap(),
  (live) => live.key(3, 8).tap(),
  (live) => live.key(3, 1).tap(),
];

describe("the JSX and object forms", () => {
  for (const at of ["2026-11-02T10:40", "2026-11-02T19:15", "2026-11-07T23:30"]) {
    it(`draw the same at ${at}, step by step`, async () => {
      const [jsx, objects] = await Promise.all([startDeck(jsxDeck, { at, data: ALL_DATA }), startDeck(objectDeck, { at, data: ALL_DATA })]);
      for (const step of script) {
        await step(jsx);
        await step(objects);
        expect(everything(objects)).toEqual(everything(jsx));
      }
    });
  }
});
