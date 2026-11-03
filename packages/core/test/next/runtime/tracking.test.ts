/**
 * Tracked reads: a control is drawn again when what its `read` touched
 * changes, and on each beat if it read `now`; the style's look is computed
 * once a frame, again only when what it read changed. `show` is a pure
 * function of what `read` returned, so a control whose read is unchanged
 * keeps the tree it drew.
 *
 * @see /Users/mnorth/Development/liquideck/.claude/worktrees/paradigm-inventory/scratch/paradigm-simplification.md, section 2, decision 7, "Redrawing"
 */
import { describe, expect, it } from "vitest";

import { BEAT_MS, at, defineDeck, defineRoles, defineSource, defineStyle, key, mountDeck, page, state } from "../../../src/next/index.js";
import { MONDAY, label, onePage, oneKey } from "./helpers.js";

const tasks = defineSource({ name: "tasks", shape: { count: "integer" }, fetch: () => Promise.resolve({ count: 0 }) });

describe("tracked reads", () => {
  it("draws a key that reads only data again when the data changes, not when the clock moves", async () => {
    let shown = 0;
    const counted = key({
      read: (view) => view.data(tasks).value?.count,
      show: (count) => {
        shown += 1;
        return label(String(count));
      },
    });
    const running = mountDeck(oneKey(counted), { at: MONDAY, mode: "record" });
    await running.report(tasks, { count: 3 });
    running.key(0, 0);
    const before = shown;
    await running.advance(60_000);
    running.key(0, 0);
    expect(shown).toBe(before);
    await running.report(tasks, { count: 4 });
    expect(running.key(0, 0).texts).toEqual(["4"]);
    expect(shown).toBe(before + 1);
  });

  it("draws a key that reads the clock again on each beat, and not within one", async () => {
    let shown = 0;
    const clock = key({
      read: (view) => view.now,
      show: (now) => {
        shown += 1;
        return label(now.toISOString());
      },
    });
    const running = mountDeck(oneKey(clock), { at: MONDAY, mode: "record" });
    running.key(0, 0);
    const before = shown;
    running.key(0, 0);
    expect(shown).toBe(before);
    await running.advance(BEAT_MS);
    running.key(0, 0);
    expect(shown).toBe(before + 1);
  });

  it("draws a key that reads UI state again when that state changes, and not when another does", async () => {
    let shown = 0;
    const mine = state({ initial: 0, on: { up: (n: number) => n + 1 } });
    const other = state({ initial: 0, on: { up: (n: number) => n + 1 } });
    const reads = key({
      read: (view) => view.state(mine),
      show: (n) => {
        shown += 1;
        return label(String(n));
      },
    });
    const running = mountDeck(onePage(at(0, 0, reads), at(0, 1, key({ show: () => null, tap: other.up() })), at(0, 2, key({ show: () => null, tap: mine.up() }))), {
      at: MONDAY,
      mode: "record",
    });
    running.key(0, 0);
    const before = shown;
    await running.pressKey(0, 1, "tap");
    running.key(0, 0);
    expect(shown).toBe(before);
    await running.pressKey(0, 2, "tap");
    expect(running.key(0, 0).texts).toEqual(["1"]);
    expect(shown).toBe(before + 1);
  });

  it("computes the style's look once while what it read is unchanged, however many keys it restyles", () => {
    let looks = 0;
    const roles = defineRoles("plain");
    const style = defineStyle(roles, {
      look: (view) => {
        looks += 1;
        return view.page;
      },
      key: (tree) => tree,
    });
    const keys = [0, 1, 2].map((column) => at(0, column, key({ role: roles.plain, show: () => label(String(column)) })));
    const running = mountDeck(defineDeck({ device: "stream-deck-plus-xl", pages: [page("p", keys)], style }), { at: MONDAY, mode: "record" });
    const before = looks;
    for (const column of [0, 1, 2]) running.key(0, column);
    expect(looks).toBe(before);
  });
});
