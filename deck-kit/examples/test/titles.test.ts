/**
 * A task's title on the cascade's row takes two lines at most, as the design
 * asks, so a long title is cut with `…` rather than shrunk onto a third.
 */
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, test } from "vitest";
import deck from "../src/deck.js";
import { focus } from "../src/sources/focus.js";
import { omnifocus } from "../src/sources/omnifocus.js";
import { DUE, LISTS } from "./data.js";
import { MORNING } from "./world.js";

/** Longer than two lines hold at the smallest size, shorter than three. */
const LONG = "Prepare the quarterly planning review";

describe("a task's title on the cascade", () => {
  test("is cut with … when it needs a third line", async () => {
    const live = await startDeck(deck, {
      at: MORNING,
      data: [serving(omnifocus, { ...LISTS, pastDue: [{ id: "a", title: LONG, due: DUE }] }), serving(focus, { endsAt: undefined, pausedLeftMs: undefined })],
    });
    await live.key(0, 0).tap();
    const [title] = live.key(1, 0).texts;
    expect(title?.endsWith("…")).toBe(true);
    expect(LONG.startsWith((title ?? "").slice(0, -1).trim())).toBe(true);
  });

  test("is shown whole when two lines hold it", async () => {
    const live = await startDeck(deck, { at: MORNING, data: [serving(omnifocus, LISTS), serving(focus, { endsAt: undefined, pausedLeftMs: undefined })] });
    await live.key(0, 0).tap();
    expect(live.key(1, 0).texts.join(" ")).toContain("Send the invoice");
  });
});
