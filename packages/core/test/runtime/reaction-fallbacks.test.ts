/** Fresh starts have one diagnostic cause, selected after all required data is usable. */
import { expect, it } from "vitest";
import { STREAM_DECK_PLUS_XL, action, defineActions, defineDeck, defineKeptSource, defineSource, mountDeck, page, reaction, type View } from "../../src/index.js";
import { historyOf, snapshotOf } from "../../src/reaction-history.js";
import { MONDAY, flush, later, recordingWorld } from "./helpers.js";

it.each(["changed", "renamed", "unfinished"] as const)("explains a %s predecessor reading separately", async kind => {
  const polled = defineSource({ name: "unfinished", shape: { n: "integer" }, fetch: () => Promise.resolve({ n: 0 }) });
  const read = (view: View) => kind === "unfinished" ? view.data(polled).value?.n : 1;
  const old = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], reactions: [reaction({ name: "mode", read, enter: [] })] }), { at: MONDAY, world: recordingWorld().world });
  const logs: string[] = [];
  const candidate = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], reactions: [reaction({ name: kind === "renamed" ? "other" : "mode", read: kind === "changed" ? () => 1 : read, enter: [] })] }), { at: later(1_000), committed: false, world: { ...recordingWorld().world, fetch: () => Promise.resolve({ n: 0 }) }, log: line => { logs.push(line); } });
  candidate.commit(old.detach()); await flush();
  const name = kind === "renamed" ? "other" : "mode";
  const reason = kind === "changed" ? "its reading changed" : kind === "renamed" ? "no matching predecessor reaction" : "no completed predecessor reading";
  expect(logs).toEqual([`the reaction ${name}: starting fresh on push: ${reason}`]);
  old.stop(); candidate.stop();
});

it.each(["failed", "timeout"] as const)("takes a cold provenance root when predecessor history is %s", async unavailable => {
  const source = defineKeptSource({ name: "fallback", shape: { n: "integer" }, initial: { n: 0 } });
  const logs: string[] = [];
  const mounted = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], reactions: [reaction({ name: "fallback", read: view => view.data(source).value?.n, enter: [] })] }), { at: MONDAY, committed: false, world: recordingWorld().world, log: line => { logs.push(line); } });
  mounted.commit({ opaque: undefined, unavailable }); await flush();
  const reason = unavailable === "failed" ? "the predecessor failed" : "the predecessor did not reply within its grace";
  expect(logs).toEqual([`the reaction fallback: starting fresh on push: ${reason}`]);
  expect(snapshotOf(mounted.detach()).kept[0]?.held?.revision).toBe(0);
  mounted.stop();
});

it.each(["reset", "unknown", "omitted", "older"] as const)("orders a shape reset with %s evidence independently of read order", async cause => {
  for (const reverse of [false, true]) {
    const reset = defineKeptSource({ name: "resetSource", shape: { n: "integer" }, initial: { n: 0 } });
    const other = defineKeptSource({ name: "otherSource", shape: { n: "integer" }, initial: { n: 0 } });
    const { update } = defineActions({ update: action(() => undefined, { expect: () => other.patch(() => ({ n: 1 })) }) });
    const read = (view: View) => {
      const omitted = cause === "omitted" && view.now.getTime() >= later(1_000).getTime();
      if (reverse && !omitted) view.data(other);
      const value = view.data(reset).value?.n;
      if (!reverse && !omitted) view.data(other);
      return value;
    };
    const definition = defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("home", [])], reactions: [reaction({ name: "shape", read, enter: [] })] });
    const old = mountDeck(definition, { at: MONDAY, world: recordingWorld().world }); await flush(); old.perform(update()); await flush();
    const snapshot = snapshotOf(old.detach());
    // The older variant is comparator evidence, not a claim about reply-time file contents.
    const history = historyOf({ ...snapshot, kept: snapshot.kept.map(report => report.name !== other.name ? report : cause === "unknown" ? { ...report, saved: undefined } : cause === "older" && report.held !== undefined ? { ...report, held: { ...report.held, revision: 0 }, saved: { ...report.held, revision: 0 } } : report) });
    const logs: string[] = [];
    const candidate = mountDeck(definition, { at: later(1_000), committed: false, world: { ...recordingWorld().world, load: source => Promise.resolve(source.name === reset.name ? { n: "invalid" } : { n: 0 }) }, log: line => { logs.push(line); } });
    candidate.commit(history); await flush();
    const reason = cause === "unknown" ? "its kept revision could not be established" : cause === "omitted" ? "a carried kept source is no longer read" : "its kept data was reset for a changed shape";
    expect(logs.filter(line => line.startsWith("the reaction"))).toEqual([`the reaction shape: starting fresh on push: ${reason}`]);
    old.stop(); candidate.stop();
  }
});
