/**
 * The cascade, as the design says: a tap on a ring lays its list over
 * row 1; a tap on a task offers Done, Open and Back; Done hides the task at
 * once, because `completeTask` expects it gone, and a refusal brings it
 * back; Open opens the task in OmniFocus and closes the row. Twenty seconds
 * with no tap closes the row.
 */
import { serving, startDeck } from "@liquideck/testing";
import { describe, expect, it } from "vitest";
import deck from "../src/deck.js";
import { completeTask, omnifocus } from "../src/sources/omnifocus.js";
import { LISTS } from "./data.js";

/** The deck on a weekday morning, with OmniFocus answering the test lists. */
const started = () => startDeck(deck, { at: "2026-11-02T10:40", data: [serving(omnifocus, LISTS)] });

const words = (texts: readonly string[]) => texts.join(" ");

describe("the cascade", () => {
  it("hides a task at once on Done, and shows it again when OmniFocus refuses", async () => {
    const live = await started();
    await live.key(0, 0).tap();
    expect(words(live.key(1, 0).texts)).toContain("Send the invoice");

    await live.key(1, 0).tap();
    await live.key(1, 1).tap();
    expect(live.fired).toEqual([{ action: "completeTask", payload: "a" }]);
    expect(words(live.key(1, 0).texts)).toContain("Call the bank");
    expect(words(live.key(0, 0).texts)).toContain("1");

    await live.failRun(completeTask, "OmniFocus is not running");
    expect(words(live.key(1, 0).texts)).toContain("Send the invoice");
  });

  it("opens the task in OmniFocus on Open, and closes the row", async () => {
    const live = await startDeck(deck, { at: "2026-11-02T10:40", data: [serving(omnifocus, LISTS)] });
    await live.key(0, 0).tap();
    await live.key(1, 0).tap();
    await live.key(1, 2).tap();
    expect(live.fired).toEqual([{ action: "openUrl", payload: "omnifocus:///task/a" }]);
    expect(live.key(1, 0).shows).toBeNull();
  });

  it("closes 20 s after the last tap in it", async () => {
    const live = await started();
    await live.key(0, 0).tap();
    await live.advance(20_000);
    expect(live.key(1, 0).shows).toBeNull();
  });
});
