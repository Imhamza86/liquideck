/**
 * An action whose payload carries a date, fired from a key and recorded by
 * the test deck (#133): a "snooze until tomorrow morning" key on a task
 * whose snooze is data, `"snoozedUntil?": "date"`.
 *
 * What is expected, from the contract: the press hands the action its
 * payload as the key made it, so `fired` records the date as a `Date`, the
 * same moment, never a string; the action's `expect` is given the same
 * payload, so the date is laid over the source's data at once and a key
 * reads it back as a `Date`; a refusal drops it, and a report fetched after
 * the run worked replaces it.
 *
 * @see ../src/index.ts for `fired`, `failRun` and `serve`.
 * @see https://github.com/mike-north/liquideck/issues/133
 */
import { STREAM_DECK_PLUS_XL, action, at, days, defineActions, defineDeck, defineSource, key, page } from "@liquideck/core";
import type { Node } from "@liquideck/core";
import { describe, expect, it } from "vitest";

import { serving, startDeck } from "../src/index.js";

/** The local time the deck starts at: Monday morning. */
const AT = "2026-11-02T10:40";

/** Tomorrow at 09:00 local time, as the key computes it from the deck's clock at {@link AT}. */
const TOMORROW_NINE = new Date("2026-11-03T09:00");

const label = (text: string): Node => ({ type: "text", x: 72, y: 72, children: [text] });

/** One task and the moment it is snoozed until, which is data: the app holds it. */
const task = defineSource({
  name: "task",
  shape: { id: "string", "snoozedUntil?": "date" },
  fetch: () => Promise.resolve({ id: "a", snoozedUntil: undefined }),
});

/** What the snooze would do to the world if it ran; stays empty, since the test deck records runs and never performs them. */
const snoozedUntil: Date[] = [];

const { snooze } = defineActions({
  snooze: action(({ until }: { readonly id: string; readonly until: Date }) => { snoozedUntil.push(until); }, {
    expect: ({ until }) => task.patch((data) => ({ ...data, snoozedUntil: until })),
  }),
});

/** 09:00 on the day after the one `now` falls in. */
const nextMorning = (now: Date): Date => new Date(days(now, 1).start.getTime() + 9 * 3_600_000);

/**
 * The snooze key: what it is snoozed until, written as the hour and the
 * date's ISO day so the assertion can name it exactly; a tap snoozes the
 * task until tomorrow at 09:00.
 */
const snoozeKey = key({
  read: (view) => ({ reading: view.data(task), now: view.now }),
  show: ({ reading }) => {
    const until = reading.value?.snoozedUntil;
    return label(until instanceof Date ? `until ${String(until.getDate())}/${String(until.getMonth() + 1)} ${String(until.getHours())}:00` : "awake");
  },
  tap: ({ reading, now }) => (reading.value === undefined ? undefined : snooze({ id: reading.value.id, until: nextMorning(now) })),
});

const deck = () => defineDeck({ device: STREAM_DECK_PLUS_XL, pages: [page("p", [at(0, 0, snoozeKey)])] });

describe("an action whose payload carries a date (#133)", () => {
  it("records the date it was fired with as a Date at that moment, not as a string", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(task, { id: "a", snoozedUntil: undefined })] });
    await live.key(0, 0).tap();
    expect(live.fired).toEqual([{ action: "snooze", payload: { id: "a", until: TOMORROW_NINE } }]);
    const [fired] = live.fired;
    const until = (fired?.payload as { readonly until: unknown } | undefined)?.until;
    expect(until).toBeInstanceOf(Date);
    expect(until).not.toBe("2026-11-03T09:00");
    expect(snoozedUntil).toEqual([]);
  });

  it("lays the date over the data at once, read back as a Date, and drops it when the run is refused", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(task, { id: "a", snoozedUntil: undefined })] });
    expect(live.key(0, 0).texts).toEqual(["awake"]);
    await live.key(0, 0).tap();
    expect(live.key(0, 0).texts).toEqual(["until 3/11 9:00"]);
    await live.failRun(snooze, "the app refused");
    expect(live.key(0, 0).texts).toEqual(["awake"]);
  });

  it("shows the date the source reports once the run worked and the deck fetched again", async () => {
    const live = await startDeck(deck(), { at: AT, data: [serving(task, { id: "a", snoozedUntil: undefined })] });
    await live.key(0, 0).tap();
    // The app snoozed it to a different moment than the deck asked for: the report wins at the next fetch, 30 s on.
    await live.serve(task, { id: "a", snoozedUntil: new Date("2026-11-03T10:00") });
    await live.advance(30_000);
    expect(live.key(0, 0).texts).toEqual(["until 3/11 10:00"]);
  });
});
