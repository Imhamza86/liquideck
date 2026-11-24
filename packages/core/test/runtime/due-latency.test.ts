/**
 * Latency independence of due pieces: which moments run, which are skipped
 * and which run late depends only on the data, the input and the clock,
 * never on how long other work takes. Each schedule runs once with nothing
 * else happening, and again with unrelated activity on the same source (a
 * touch that expects a change of another field, an edit that writes another
 * field, and an edit whose save is slow) placed at many offsets. Every body
 * takes a fixed time from the moment it starts, so unrelated activity can
 * delay work but never shortens it. Each variant must decide exactly what its
 * baseline decides.
 *
 * @see ../../../../docs/research/due-work.md (§4 "A moment that elapses behind an open piece")
 */
import { describe, expect, it } from "vitest";
import { action, defineActions, defineDeck, defineKeptSource, mountDeck, page, STREAM_DECK_PLUS_XL, type DataOf, type Do, type DueWork, type KeptSource, type World } from "../../src/index.js";
import { MONDAY, later, recordingWorld, type RecordedRun } from "./helpers.js";

/** Deliver deferred outcomes using microtasks only; the mounted clock owns all timing. */
async function deliver(): Promise<void> { for (let turn = 0; turn < 40; turn += 1) await Promise.resolve(); }

/** The clock advances in steps this long, in milliseconds. */
const STEP = 50;
/** Every schedule has finished well before this, in milliseconds after `MONDAY`. */
const END = 9000;

type Item = "a" | "b" | "c" | "d";
const ITEMS: readonly Item[] = ["a", "b", "c", "d"];
const REMINDERS = { "a?": "date", "b?": "date", "c?": "date", "d?": "date", note: "integer" } as const;
type Reminders = DataOf<typeof REMINDERS>;
const without = (data: Reminders, id: Item): Reminders => ({ ...data, ...{ [id]: undefined } });
const present = (data: Reminders): readonly (readonly [Item, Date])[] => ITEMS.flatMap(id => { const moment = data[id]; return moment === undefined ? [] : [[id, moment] as const]; }).sort((one, other) => one[1].getTime() - other[1].getTime());

/** One reminder schedule: the items' moments in milliseconds, how they are consumed and how long each body takes. */
interface Schedule {
  readonly items: Partial<Record<Item, number>>;
  /** `expect` consumes an item when its run is admitted; `body` writes it away when its run starts. */
  readonly consume: "expect" | "body";
  /** How long each item's `remind` body takes. */
  readonly remind: Partial<Record<Item, number>>;
  /** What an item's body returns: `press` resolves to a run in the same group, `chime` declares a follow-on. */
  readonly continuation?: { readonly item: Item; readonly kind: "press" | "chime"; readonly takes: number };
  /** An item whose own save takes this long. */
  readonly slowSave?: { readonly item: Item; readonly takes: number };
}

/** Unrelated activity on the reminders source, opened at `at` for `takes` milliseconds. */
interface Activity {
  /** `touch` expects a change of `note`; `edit` writes `note` from its body; `save` is an edit whose save is the slow part. */
  readonly kind: "touch" | "edit" | "save";
  readonly at: number;
  readonly takes: number;
}

/** What a run decided: the reminders performed in order, and every line saying a moment was not performed or not repeated. */
interface Decisions { readonly performed: readonly unknown[]; readonly lines: readonly string[] }

/** Run one schedule to the end with the given unrelated activity. */
async function run(schedule: Schedule, activity: Activity | undefined): Promise<{ readonly decisions: Decisions; readonly begins: ReadonlyMap<Item, number> }> {
  const at = (id: Item): Date | undefined => { const moment = schedule.items[id]; return moment === undefined ? undefined : later(moment); };
  const initial: Reminders = { a: at("a"), b: at("b"), c: at("c"), d: at("d"), note: 0 };
  const source: KeptSource<Reminders> = defineKeptSource({ name: "reminders", shape: REMINDERS, initial,
    due: (data): DueWork | undefined => {
      const first = present(data)[0];
      if (first === undefined) return undefined;
      return { at: first[1], perform: () => {
        const effect = remind(first[0]);
        return schedule.continuation?.item === first[0] && schedule.continuation.kind === "chime" ? effect.whenWorked(chime()) : effect;
      } };
    } });
  const { remind, press, chime } = defineActions({
    remind: action<Item>(() => undefined, schedule.consume === "expect" ? { expect: id => source.patch(data => without(data, id)) } : {}),
    press: action(() => undefined),
    chime: action(() => undefined),
  });
  const { touch, edit } = defineActions({ touch: action(() => undefined, { expect: () => source.patch(data => ({ ...data, note: data.note + 1 })) }), edit: action(() => undefined) });
  const recording = recordingWorld();
  let clock = 0;
  const releases: { readonly at: number; readonly release: () => void }[] = [];
  let holdNext: number | undefined;
  const world: World = { ...recording.world, keep: (kept, data) => {
    const takes = holdNext; holdNext = undefined;
    if (takes === undefined) return recording.world.keep(kept, data);
    return new Promise<void>(resolve => { releases.push({ at: clock + takes, release: resolve }); }).then(() => recording.world.keep(kept, data));
  } };
  const logs: string[] = [];
  const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, dueSources: [source], pages: [page("home", [])] }), { at: MONDAY, world, log: line => { logs.push(line); } });
  const started = new Map<RecordedRun, number>();
  const settled = new Set<RecordedRun>();
  const takes = (each: RecordedRun): number => {
    const name = each.request.action;
    if (name === "remind") return schedule.remind[each.request.payload as Item] ?? 500;
    if (name === "press" || name === "chime") return schedule.continuation?.takes ?? 100;
    return name === "edit" && activity?.kind === "save" ? 100 : activity?.takes ?? 0;
  };
  // A body starts the moment its run is dispatched, and makes its write then.
  const observe = async (): Promise<void> => {
    for (let found = true; found;) {
      found = false;
      for (const each of recording.runs) {
        if (started.has(each)) continue;
        found = true;
        started.set(each, clock);
        const name = each.request.action;
        const item = each.request.payload as Item;
        if (name === "remind") begins.set(item, clock);
        if (name === "edit") {
          if (activity?.kind === "save") holdNext = activity.takes;
          void each.request.context.write(source, data => ({ ...data, note: data.note + 1 }));
        }
        if (name === "remind" && schedule.consume === "body") {
          if (schedule.slowSave?.item === item) holdNext = schedule.slowSave.takes;
          void each.request.context.write(source, data => without(data, item));
        }
        await deliver();
      }
    }
  };
  const begins = new Map<Item, number>();
  await deliver(); await observe();
  for (clock = 0; clock <= END; clock += STEP) {
    running.advanceTo(later(clock)); await deliver(); await observe();
    if (activity?.at === clock) {
      running.perform(activity.kind === "touch" ? touch() : edit()); await deliver(); await observe();
    }
    for (const due of releases.filter(each => each.at <= clock)) { releases.splice(releases.indexOf(due), 1); due.release(); }
    await deliver(); await observe();
    for (const [each, at] of [...started]) {
      if (settled.has(each) || clock < at + takes(each)) continue;
      settled.add(each);
      const item = each.request.payload as Item;
      const resolved: Do | undefined = each.request.action === "remind" && schedule.continuation?.item === item && schedule.continuation.kind === "press" ? press() : undefined;
      each.work(resolved); await deliver(); await observe();
    }
  }
  running.stop();
  return {
    decisions: {
      performed: recording.runs.filter(each => each.request.action === "remind").map(each => each.request.payload),
      lines: logs.filter(line => line.includes("was not performed") || line.includes("not repeated")),
    },
    begins,
  };
}

/**
 * A, B and C, where A's body resolves to a run in its group. On its own the
 * run starts at once; behind an unrelated edit it waits for admission.
 */
const PROBE: Schedule = { items: { a: 1000, b: 2000, c: 3000 }, consume: "expect", remind: { a: 500, b: 1500, c: 500 }, continuation: { item: "a", kind: "press", takes: 100 } };

/** Moments are kept to the eighth of a second, so every moment here is a multiple of 125 ms. */
const SCHEDULES: readonly (readonly [string, Schedule])[] = [
  ["the A/B/C probe", PROBE],
  // A outlasts B's moment, so B catches up; C elapses behind B and is skipped; D is future and runs.
  ["a piece that catches up", { items: { a: 1000, b: 2000, c: 3250, d: 4500 }, consume: "expect", remind: { a: 2000, b: 1000, c: 500, d: 500 } }],
  // B catches up and its own save outlasts C's moment; C is still future when B's run settles.
  ["a piece with a slow save", { items: { a: 1000, b: 2000, c: 3750 }, consume: "body", remind: { a: 2000, b: 500, c: 500 }, slowSave: { item: "b", takes: 1500 } }],
  // A declares a follow-on that outlasts B's moment; B catches up and C, elapsing behind it, is skipped.
  ["a piece with a continuation", { items: { a: 1000, b: 2000, c: 3250, d: 5000 }, consume: "expect", remind: { a: 600, b: 1000, d: 500 }, continuation: { item: "a", kind: "chime", takes: 900 } }],
];

/** Offsets that cross begins, run settlements, continuation admissions and saves of the schedules above. */
const OFFSETS: readonly number[] = [500, 900, 1050, 1200, 1300, 1400, 1450, 1550, 1700, 1900, 2050, 2600, 2950, 3050, 3400, 3900];
const ACTIVITIES: readonly Activity[] = (["touch", "edit", "save"] as const).flatMap(kind => OFFSETS.flatMap(at => [300, 500, 1100].map(takes => ({ kind, at, takes }))));

/**
 * Whether the activity moved a piece's begin. A piece waits to begin until
 * another operation's change of its source has settled, and §4 divides the
 * work at the moment the piece actually begins, when its plan sees `now`.
 * Unrelated activity that moves the begin of a piece that begins either way,
 * directly or through the work before it, changes what that plan sees, so such a variant is not compared here.
 * Every other variant must decide exactly what the baseline decides.
 */
const movesABegin = (variant: ReadonlyMap<Item, number>, baseline: ReadonlyMap<Item, number>): boolean => [...variant].some(([item, at]) => baseline.has(item) && baseline.get(item) !== at);

describe.each(Array.from({ length: 20 }, (_, index) => index + 1))("latency independence repetition %i", () => {
  it.each(SCHEDULES)("%s decides the same whatever unrelated activity overlaps it", async (_, schedule) => {
    const baseline = await run(schedule, undefined);
    const differing: string[] = [];
    let compared = 0;
    for (const activity of ACTIVITIES) {
      const variant = await run(schedule, activity);
      if (movesABegin(variant.begins, baseline.begins)) continue;
      compared += 1;
      if (JSON.stringify(variant.decisions) !== JSON.stringify(baseline.decisions)) differing.push(`${activity.kind} at +${String(activity.at)} ms for ${String(activity.takes)} ms: ${JSON.stringify(variant.decisions)}`);
    }
    expect({ baseline: baseline.decisions, differing }).toEqual({ baseline: baseline.decisions, differing: [] });
    expect(compared).toBeGreaterThan(ACTIVITIES.length / 3);
  });
});
