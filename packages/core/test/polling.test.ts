/**
 * The source poller refreshes every live source it is given on that source's
 * cadence, driven by the surface's clock: each source is refreshed at the
 * first tick, then again once its cadence has passed, never while a refresh
 * of it is still in flight, and `tick` says how long until the next one is
 * due so a surface can sleep until then. `settled` lets a test wait for the
 * refreshes a tick started to deliver.
 */
import { describe, expect, it } from "vitest";

import { DEFAULT_CADENCE_MS, createSource, createSourcePoller, defineSource } from "../src/index.js";
import type { SourceEvent } from "../src/index.js";

/** A client that counts its fetches and answers the count, with a cadence when given one. */
function counting(name: string, cadenceMs?: number) {
  let fetches = 0;
  const source = createSource(
    defineSource({
      name,
      shape: { n: "integer" },
      fetch: () => {
        fetches += 1;
        return Promise.resolve({ n: fetches });
      },
      ...(cadenceMs === undefined ? {} : { cadenceMs }),
    }),
    { log: () => undefined },
  );
  const heard: SourceEvent<{ readonly n: number }>[] = [];
  source.subscribe((event) => heard.push(event));
  return { source, heard, fetches: () => fetches };
}

describe("createSourcePoller", () => {
  it("refreshes every source once at the first tick, whatever the time is", async () => {
    const a = counting("a");
    const b = counting("b");
    const poller = createSourcePoller([a.source, b.source]);

    poller.tick(1_000);
    await poller.settled();

    expect(a.heard).toEqual([{ type: "data", data: { n: 1 } }]);
    expect(b.heard).toEqual([{ type: "data", data: { n: 1 } }]);
  });

  it("refreshes a source again only once its cadence has passed since the last refresh started", async () => {
    const a = counting("a", 100);
    const poller = createSourcePoller([a.source]);

    poller.tick(0);
    poller.tick(50);
    poller.tick(99);
    await poller.settled();
    expect(a.fetches()).toBe(1);

    poller.tick(100);
    await poller.settled();
    expect(a.fetches()).toBe(2);
  });

  it("uses the default cadence for a source whose client named none", async () => {
    const a = counting("a");
    const poller = createSourcePoller([a.source]);

    expect(poller.tick(0)).toBe(DEFAULT_CADENCE_MS);
    poller.tick(DEFAULT_CADENCE_MS - 1);
    await poller.settled();
    expect(a.fetches()).toBe(1);
    poller.tick(DEFAULT_CADENCE_MS);
    await poller.settled();
    expect(a.fetches()).toBe(2);
  });

  it("says how long until the soonest source is next due, and nothing when it has no sources", () => {
    const fast = counting("fast", 100);
    const slow = counting("slow", 1_000);
    const poller = createSourcePoller([fast.source, slow.source]);

    expect(poller.tick(0)).toBe(100);
    expect(poller.tick(40)).toBe(60);
    expect(poller.tick(100)).toBe(100);
    expect(poller.tick(950)).toBe(50);
    expect(createSourcePoller([]).tick(0)).toBeUndefined();
  });

  it("polls a source given twice once, as two placements sharing one live source would", async () => {
    const a = counting("a");
    const poller = createSourcePoller([a.source, a.source]);

    poller.tick(0);
    await poller.settled();

    expect(a.fetches()).toBe(1);
  });

  it("skips a refresh that falls due while the last one is still in flight, and resumes afterwards", async () => {
    let release: (() => void) | undefined;
    let fetches = 0;
    const source = createSource(
      defineSource({
        name: "slow",
        shape: { n: "integer" },
        cadenceMs: 100,
        fetch: () => {
          fetches += 1;
          const n = fetches;
          return new Promise<{ n: number }>((resolve) => {
            release = () => {
              resolve({ n });
            };
          });
        },
      }),
      { log: () => undefined },
    );
    const poller = createSourcePoller([source]);

    poller.tick(0);
    expect(poller.tick(100)).toBe(100);
    poller.tick(200);
    expect(fetches).toBe(1);

    release?.();
    await poller.settled();
    poller.tick(300);
    expect(fetches).toBe(2);
  });

  it("settles at once when nothing is in flight, and only after every started refresh has delivered", async () => {
    const a = counting("a");
    const poller = createSourcePoller([a.source]);

    await poller.settled();
    expect(a.heard).toEqual([]);

    poller.tick(0);
    expect(a.heard).toEqual([]);
    await poller.settled();
    expect(a.heard).toHaveLength(1);
  });

  it("reports a refresh that rejected, such as a subscriber that threw, instead of failing the tick", async () => {
    const a = counting("a");
    a.source.subscribe(() => {
      throw new Error("the button's onInput threw");
    });
    const reported: unknown[] = [];
    const poller = createSourcePoller([a.source], {
      report: (error) => {
        reported.push(error);
      },
    });

    poller.tick(0);
    await poller.settled();

    expect(reported).toEqual([new Error("the button's onInput threw")]);
  });
});
