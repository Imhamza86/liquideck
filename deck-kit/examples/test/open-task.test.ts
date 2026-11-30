/** Task IDs stay opaque when the cascade turns an Open tap into an action. */
import { serving, startDeck, type TestDeck } from "@liquideck/testing";
import { expect, test } from "vitest";
import deck from "../src/deck.js";
import { omnifocus } from "../src/sources/omnifocus.js";
import { DUE } from "./data.js";
import { MORNING } from "./world.js";

/** Select the only task in a recording deck, leaving its Open action ready to press. */
async function chooseTask(id: string): Promise<TestDeck> {
  const live = await startDeck(deck, {
    at: MORNING,
    data: [serving(omnifocus, { pastDue: [{ id, title: "Send the invoice", due: DUE }], dueToday: [], dueSoon: [] })],
  });
  await live.key(0, 0).tap();
  await live.key(1, 0).tap();
  expect(live.key(1, 2).texts).toContain("Open");
  return live;
}

test.for([".", "..", ""])("refuses %j on Open without firing an action or closing the row", async (id) => {
  const live = await chooseTask(id);
  await expect(live.key(1, 2).tap()).rejects.toThrow(RangeError);
  expect(live.fired).toEqual([]);
  expect(live.key(1, 0).texts).toContain("Send the invoice");
});

test("requests a task URL with path delimiters in its id encoded in one segment", async () => {
  const live = await chooseTask("../../forecast?#%2e");
  await live.key(1, 2).tap();

  expect(live.fired).toEqual([{ action: "openUrl", payload: "omnifocus:///task/..%2F..%2Fforecast%3F%23%252e" }]);
});
