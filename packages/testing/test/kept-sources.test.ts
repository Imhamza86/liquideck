/**
 * Kept sources on the test deck. The test deck holds kept sources in
 * memory, starts each at its `initial` unless served, applies a press's
 * change at the press, and takes it back when the test fails the run.
 * Every expectation comes from `docs/research/kept-sources.md` §7 (the test
 * deck's table) and §9 (`@liquideck/testing`: no new member, the changed
 * meanings of `serving`, `serve`, `fail`, `emit`, `disconnect`, `replug`,
 * and `read` covering kept sources).
 *
 * @see ../../../docs/research/kept-sources.md
 */
import { STREAM_DECK_PLUS_XL, action, at, defineActions, defineDeck, defineKeptSource, key, page, type Feed, type Node } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { serving, startDeck } from "../src/index.js";

const AT = "2026-11-02T10:40";

const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

const focus = defineKeptSource({
  name: "focus",
  shape: { "endsAt?": "date", "pausedLeftMs?": "integer" },
  initial: { endsAt: undefined, pausedLeftMs: undefined },
});

const ENDS = new Date("2026-11-02T11:05:00.000Z");

const { startFocus, pauseFocus } = defineActions(
  { exclusive: true },
  {
    startFocus: action<{ readonly endsAt: Date }>(() => undefined, { expect: ({ endsAt }) => focus.patch(() => ({ endsAt, pausedLeftMs: undefined })) }),
    pauseFocus: action<number>(() => undefined, { expect: (left) => focus.patch(() => ({ endsAt: undefined, pausedLeftMs: left })) }),
  },
);

/** One key that shows the focus timer: running, paused, or stopped, and stale or expected. */
const timer = key({
  read: (view) => view.data(focus),
  show: ({ value, stale, expected }) => {
    const what = value === undefined ? "…" : value.endsAt !== undefined ? "running" : value.pausedLeftMs !== undefined ? `paused ${String(value.pausedLeftMs)}` : "stopped";
    return label(`${what}${stale ? " stale" : ""}${expected ? " expected" : ""}`);
  },
  tap: startFocus({ endsAt: ENDS }),
  hold: pauseFocus(42_000),
});

const deck = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, timer)])] });

describe("a kept source on the test deck (§7)", () => {
  it("starts at initial, with nothing served", async () => {
    const running = await startDeck(deck, { at: AT });
    expect(running.key(0, 0).texts).toEqual(["stopped"]);
    expect(await running.read(focus)).toEqual({ value: { endsAt: undefined, pausedLeftMs: undefined }, stale: false, expected: false, missingSecret: undefined });
  });

  it("starts with what serving sets as kept, as after a restart mid-timer", async () => {
    const running = await startDeck(deck, { at: AT, data: [serving(focus, { endsAt: ENDS, pausedLeftMs: undefined })] });
    expect(running.key(0, 0).texts).toEqual(["running"]);
    expect((await running.read(focus)).value?.endsAt).toEqual(ENDS);
  });

  it("applies a press's change at the press, records the run, and keeps it open", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    expect(running.key(0, 0).texts).toEqual(["running expected"]);
    expect(running.fired).toEqual([{ action: "startFocus", payload: { endsAt: ENDS } }]);
    expect((await running.read(focus)).value).toEqual({ endsAt: ENDS });
  });

  it("takes the change back when the test fails the run, as live", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.failRun(startFocus, "Do Not Disturb would not turn on");
    expect(running.key(0, 0).texts).toEqual(["stopped"]);
    expect(running.logged).toEqual(["startFocus failed: Do Not Disturb would not turn on"]);
  });

  it("supersedes in an exclusive group: the later press's change is what is kept", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.key(0, 0).hold();
    expect(running.key(0, 0).texts).toEqual(["paused 42000 expected"]);
  });

  it("delivers effects with no key, and read sees what is kept", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.perform(pauseFocus(42_000));
    expect((await running.read(focus)).value).toEqual({ endsAt: undefined, pausedLeftMs: 42_000 });
  });

  it("serve stands in for a mid-run write: it settles as worked the open runs that expect it, then sets what is kept", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.serve(focus, { endsAt: undefined, pausedLeftMs: 1_000 });
    expect(running.key(0, 0).texts).toEqual(["paused 1000"]);
    await expect(running.failRun(startFocus, "too late")).rejects.toThrow("No run of startFocus is open to fail.");
    expect(running.fired).toEqual([{ action: "startFocus", payload: { endsAt: ENDS } }]);
    expect(running.logged).toEqual([]);
  });

  it("serve sets what is kept with no run open", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.serve(focus, { endsAt: ENDS, pausedLeftMs: undefined });
    expect(running.key(0, 0).texts).toEqual(["running"]);
    expect(running.fired).toEqual([]);
  });

  it("refuses to serve data outside the kept source's shape, and keeps what it held", async () => {
    const running = await startDeck(deck, { at: AT });
    await expect(running.serve(focus, { endsAt: undefined, pausedLeftMs: 1.5 })).rejects.toThrow(/\$\.pausedLeftMs: expected an integer, got 1\.5/);
    expect(running.key(0, 0).texts).toEqual(["stopped"]);
  });

  it("fail makes it stale at its next save, with the last value held, until the next serve", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.fail(focus, "disk full");
    expect(running.key(0, 0).texts).toEqual(["running expected"]);
    await running.key(0, 0).hold();
    expect(running.key(0, 0).texts).toEqual(["paused 42000 stale expected"]);
    await running.serve(focus, { endsAt: undefined, pausedLeftMs: 5_000 });
    expect(running.key(0, 0).texts).toEqual(["paused 5000"]);
    expect(running.logged).toEqual(["focus: could not be kept: disk full", "focus: recovered"]);
  });

  it("fail before the deck reads a kept source makes it unreadable: no value, stale", async () => {
    const unread = defineKeptSource({ name: "unread", shape: { n: "integer" }, initial: { n: 0 } });
    const running = await startDeck(deck, { at: AT });
    await running.fail(unread, "permission denied");
    expect(await running.read(unread)).toEqual({ value: undefined, stale: true, expected: false, missingSecret: undefined });
    expect(running.logged).toEqual(["unread: could not be read: permission denied"]);
  });

  it("does not count fail as a write: a failed run's change is still taken back", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.fail(focus, "disk full");
    await running.failRun(startFocus, "no");
    expect(running.key(0, 0).texts).toEqual(["stopped stale"]);
  });

  it("leaves kept data alone at a replug", async () => {
    const running = await startDeck(deck, { at: AT });
    await running.key(0, 0).tap();
    await running.replug();
    expect(running.key(0, 0).texts).toEqual(["running expected"]);
  });

  it("refuses emit and disconnect for a kept source", async () => {
    const running = await startDeck(deck, { at: AT });
    const asFeed = focus as unknown as Feed<unknown>;
    await expect(running.emit(asFeed, {})).rejects.toThrow(TypeError);
    await expect(running.disconnect(asFeed)).rejects.toThrow(TypeError);
  });

  it("keeps each test deck's kept data to itself", async () => {
    const first = await startDeck(deck, { at: AT });
    await first.key(0, 0).tap();
    const second = await startDeck(deck, { at: AT });
    expect(second.key(0, 0).texts).toEqual(["stopped"]);
  });
});
