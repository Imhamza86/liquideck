/** Scrolling controls expose complete titles without advancing the deck clock. */
import {
  Lines,
  STREAM_DECK_PLUS_XL,
  Words,
  at,
  defineDeck,
  page,
  projectTree,
} from "@liquideck/core";
import { startDeck } from "@liquideck/testing";
import { expect, it } from "vitest";

import { titleKey, trackDial } from "../src/keys/scrolling.js";

/** The complete title shown on the key and the slice. */
const TITLE = "Cedar Harbor Evening Broadcast";
/** The fitted key label and the slice's second line. */
const ARTIST = "Seabird Quartet";

it("shows complete text and declares motion on the key and slice without advancing time", async () => {
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL,
    pages: [page("music", [at(0, 0, titleKey(TITLE, ARTIST))])],
    dials: { 1: trackDial([TITLE, ARTIST, "2:14 / 6:08"]) },
  });
  const live = await startDeck(deck, { at: "2026-11-02T10:40" });
  expect(live.key(0, 0).shows).toEqual(
    <Words text={TITLE} label={ARTIST} scroll />,
  );
  expect(live.dial(1).shows).toEqual(
    <Lines lines={[TITLE, ARTIST, "2:14 / 6:08"]} scroll />,
  );
  expect(projectTree(live.key(0, 0).shows).texts).toEqual([TITLE, ARTIST]);
  expect(projectTree(live.key(0, 0).shows).moves).toBeDefined();
  expect(projectTree(live.dial(1).shows).texts).toEqual([
    TITLE, ARTIST, "2:14 / 6:08",
  ]);
  expect(projectTree(live.dial(1).shows).moves).toBeDefined();
  const before = live.key(0, 0).shows;
  await live.advance(5000);
  expect(live.key(0, 0).shows).toEqual(before);
});

it("keeps a fitting title still on the key and the slice", async () => {
  const deck = defineDeck({
    device: STREAM_DECK_PLUS_XL,
    pages: [page("music", [at(0, 0, titleKey("Tide", ARTIST))])],
    dials: { 1: trackDial(["Tide"]) },
  });
  const live = await startDeck(deck, { at: "2026-11-02T10:40" });
  expect(projectTree(live.key(0, 0).shows)).toMatchObject({
    texts: ["Tide", ARTIST],
    moves: undefined,
  });
  expect(projectTree(live.dial(1).shows)).toMatchObject({
    texts: ["Tide"],
    moves: undefined,
  });
});
