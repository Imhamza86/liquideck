/** The authenticated account source is served as data; no credential or request reaches the world. */
import { Ring, STREAM_DECK_PLUS_XL, at, defineDeck, key, page } from "@liquideck/core";
import { serving, startDeck } from "@liquideck/testing";
import { expect, it, vi } from "vitest";
import { account } from "../src/sources/account.js";

/** A single account key, kept here because only this test deck uses it. */
const deck = defineDeck({
  device: STREAM_DECK_PLUS_XL,
  pages: [page("account", [at(0, 0, key({
    read: (view) => view.data(account),
    show: ({ value, missingSecret }) => <Ring color="#5e5ce6" glow={0} text={missingSecret ? "needs key" : value?.login ?? "…"} />,
  }))])],
});

it("serves an authenticated source without running its client, including after a replug", async () => {
  const request = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("test sentinel: no network"));
  try {
    const live = await startDeck(deck, { at: "2026-11-04T10:00", data: [serving(account, { login: "sentinel" })] });
    expect(live.key(0, 0).texts).toEqual(["sentinel"]);
    await live.replug();
    expect(live.key(0, 0).texts).toEqual(["sentinel"]);
    expect(request).not.toHaveBeenCalled();
  } finally {
    request.mockRestore();
  }
});

it("reports a missing declared secret even when data was served", async () => {
  const live = await startDeck(deck, { at: "2026-11-04T10:00", data: [serving(account, { login: "sentinel" })], missingSecrets: ["accountToken"] });
  expect(live.key(0, 0).texts).toEqual(["needs key"]);
});
