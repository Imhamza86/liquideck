/**
 * Latency independence of due pieces: which moments run, which are skipped
 * and which run late depends only on the data, the input and the clock,
 * never on how long other work takes. Each schedule runs once with nothing
 * else happening, and again with unrelated activity on the same source (a
 * touch that expects a change of another field, an edit that writes another
 * field, and an edit whose save is slow): single activities at many offsets,
 * pairs of touches, and seeded random sequences of two or three. Every body
 * takes a fixed time from the moment it starts, so unrelated activity can
 * delay work but never shortens it. Each activity's hold is classed by the
 * piece it held. A variant whose holds each cover at most one moment must
 * decide exactly what its baseline decides. One with a longer hold is
 * catch-up: no moment runs twice, and of the moments that elapsed during a
 * hold, at most one beyond the held piece still runs.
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

/** One run of a schedule: its decisions, and when each item's work began and ended, its follow-on included. */
interface Outcome {
  readonly decisions: Decisions;
  readonly work: ReadonlyMap<Item, { readonly began: number; ended: number }>;
  /** When each activity's own work ended: its run, or its save if that is slower. */
  readonly activityEnded: ReadonlyMap<Activity, number>;
}

/** Run one schedule to the end with the given unrelated activities, each opened at its own offset. */
async function run(schedule: Schedule, activities: readonly Activity[]): Promise<Outcome> {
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
  const releases: { readonly at: number; readonly release: () => void; readonly activity: Activity | undefined }[] = [];
  let holdNext: { readonly takes: number; readonly activity: Activity | undefined } | undefined;
  const world: World = { ...recording.world, keep: (kept, data) => {
    const held = holdNext; holdNext = undefined;
    if (held === undefined) return recording.world.keep(kept, data);
    return new Promise<void>(resolve => { releases.push({ at: clock + held.takes, release: resolve, activity: held.activity }); }).then(() => recording.world.keep(kept, data));
  } };
  const activityEnded = new Map<Activity, number>();
  const logs: string[] = [];
  const running = mountDeck(defineDeck({ device: STREAM_DECK_PLUS_XL, dueSources: [source], pages: [page("home", [])] }), { at: MONDAY, world, log: line => { logs.push(line); } });
  const started = new Map<RecordedRun, number>();
  const settled = new Set<RecordedRun>();
  // Activities' runs start in the order they were performed.
  const performed: Activity[] = [];
  const activityOf = new Map<RecordedRun, Activity>();
  const takes = (each: RecordedRun): number => {
    const name = each.request.action;
    if (name === "remind") return schedule.remind[each.request.payload as Item] ?? 500;
    if (name === "press" || name === "chime") return schedule.continuation?.takes ?? 100;
    const activity = activityOf.get(each);
    return activity?.kind === "save" ? 100 : activity?.takes ?? 0;
  };
  const work = new Map<Item, { readonly began: number; ended: number }>();
  let current: Item | undefined;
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
        if (name === "remind") { work.set(item, { began: clock, ended: clock }); current = item; }
        const activity = name === "touch" || name === "edit" ? performed.shift() : undefined;
        if (activity !== undefined) activityOf.set(each, activity);
        if (name === "edit") {
          if (activity?.kind === "save") holdNext = { takes: activity.takes, activity };
          void each.request.context.write(source, data => ({ ...data, note: data.note + 1 }));
        }
        if (name === "remind" && schedule.consume === "body") {
          if (schedule.slowSave?.item === item) holdNext = { takes: schedule.slowSave.takes, activity: undefined };
          void each.request.context.write(source, data => without(data, item));
        }
        await deliver();
      }
    }
  };
  await deliver(); await observe();
  for (clock = 0; clock <= END; clock += STEP) {
    running.advanceTo(later(clock)); await deliver(); await observe();
    for (const activity of activities.filter(each => each.at === clock)) {
      performed.push(activity);
      running.perform(activity.kind === "touch" ? touch() : edit()); await deliver(); await observe();
    }
    for (const due of releases.filter(each => each.at <= clock)) {
      releases.splice(releases.indexOf(due), 1); due.release();
      if (due.activity !== undefined) activityEnded.set(due.activity, Math.max(activityEnded.get(due.activity) ?? clock, clock));
    }
    await deliver(); await observe();
    for (const [each, at] of [...started]) {
      if (settled.has(each) || clock < at + takes(each)) continue;
      settled.add(each);
      const item = each.request.payload as Item;
      const name = each.request.action;
      const owner = name === "remind" ? work.get(item) : name === "press" || name === "chime" ? current === undefined ? undefined : work.get(current) : undefined;
      if (owner !== undefined) owner.ended = clock;
      const activity = activityOf.get(each);
      if (activity !== undefined) activityEnded.set(activity, Math.max(activityEnded.get(activity) ?? clock, clock));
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
    work,
    activityEnded,
  };
}

/**
 * A, B and C, where A's body resolves to a run in its group. On its own the
 * run starts at once; behind an unrelated edit it waits for admission.
 */
const PROBE: Schedule = { items: { a: 1000, b: 2000, c: 3000 }, consume: "expect", remind: { a: 500, b: 1500, c: 500 }, continuation: { item: "a", kind: "press", takes: 100 } };

/** A, B and C a second apart, where A's body outlasts B's moment. */
const OUTLASTS: Schedule = { items: { a: 1000, b: 2000, c: 3000 }, consume: "expect", remind: { a: 1500, b: 200, c: 200 } };

/** Moments are kept to the eighth of a second, so every moment here is a multiple of 125 ms. */
const SCHEDULES: readonly (readonly [string, Schedule])[] = [
  ["the A/B/C probe", PROBE],
  // A outlasts B's moment, so B catches up; C elapses behind B and is skipped. The source then keeps describing C, so D is never reached.
  ["a piece that catches up", { items: { a: 1000, b: 2000, c: 3250, d: 4500 }, consume: "expect", remind: { a: 2000, b: 1000, c: 500, d: 500 } }],
  // B catches up and its own save outlasts C's moment; C is still future when B's run settles.
  ["a piece with a slow save", { items: { a: 1000, b: 2000, c: 3750 }, consume: "body", remind: { a: 2000, b: 500, c: 500 }, slowSave: { item: "b", takes: 1500 } }],
  // A declares a follow-on that outlasts B's moment; B catches up and C, elapsing behind it, is skipped.
  ["a piece with a continuation", { items: { a: 1000, b: 2000, c: 3250, d: 5000 }, consume: "expect", remind: { a: 600, b: 1000, d: 500 }, continuation: { item: "a", kind: "chime", takes: 900 } }],
  // A outlasts B's moment and B catches up, but C is still future when B settles; a hold on A that outlasts C holds it across both.
  ["a held piece that outlasts its next moment", OUTLASTS],
  // Four short reminders a second apart: each runs on time, so a long hold is the only way any of them runs late.
  ["four short reminders", { items: { a: 1000, b: 2000, c: 3000, d: 4000 }, consume: "expect", remind: { a: 200, b: 200, c: 200, d: 200 } }],
  // The same, where A declares a short follow-on: a hold on it lands after A ran on time.
  ["four short reminders, the first with a follow-on", { items: { a: 1000, b: 2000, c: 3000, d: 4000 }, consume: "expect", remind: { a: 200, b: 200, c: 200, d: 200 }, continuation: { item: "a", kind: "chime", takes: 200 } }],
];

/** Offsets that cross begins, run settlements, continuation admissions and saves of the schedules above. */
const OFFSETS: readonly number[] = [500, 900, 1050, 1200, 1300, 1400, 1450, 1550, 1700, 1900, 2050, 2600, 2950, 3050, 3400, 3900];
/** Short activity, and activity long enough to hold work across more than one moment. */
const DURATIONS: readonly number[] = [300, 500, 1100, 2300, 3500];
const ACTIVITIES: readonly Activity[] = (["touch", "edit", "save"] as const).flatMap(kind => OFFSETS.flatMap(at => DURATIONS.map(takes => ({ kind, at, takes }))));


/** The schedule's items in the order of their moments. */
const momentsOf = (schedule: Schedule): readonly (readonly [Item, number])[] => ITEMS.flatMap(id => { const moment = schedule.items[id]; return moment === undefined ? [] : [[id, moment] as const]; }).sort((one, other) => one[1] - other[1]);

/**
 * The item an added activity holds: the first, in the order of moments,
 * whose work began or ended at another time than in the run without that
 * activity, or that ran in only one of them. Nothing before it moved, so
 * that is where the hold landed.
 */
function heldItem(schedule: Schedule, reference: Outcome, variant: Outcome): Item | undefined {
  return momentsOf(schedule).map(([id]) => id).find(id => {
    const one = reference.work.get(id); const other = variant.work.get(id);
    return one?.began !== other?.began || one?.ended !== other?.ended;
  });
}

/**
 * Whether a hold on `held` covers more than one moment: the activity's own
 * work ended at or after the held piece's next-but-one moment.
 */
function holdsLong(schedule: Schedule, variant: Outcome, held: Item | undefined, activity: Activity): boolean {
  if (held === undefined) return false;
  const moments = momentsOf(schedule);
  const nextButOne = moments[moments.findIndex(([id]) => id === held) + 2]?.[1];
  return nextButOne !== undefined && (variant.activityEnded.get(activity) ?? activity.at + activity.takes) >= nextButOne;
}

/**
 * The moments a hold let run late: every one that elapsed while its activity
 * was open and that the variant still performed, other than the held piece
 * itself. One the baseline also ran late counts as well, since it ran late
 * here too. A moment the work merely reaches later, because a hold delayed
 * it, elapsed outside the hold and is not counted.
 */
function replayed(schedule: Schedule, variant: Outcome, hold: Hold): readonly Item[] {
  const ends = variant.activityEnded.get(hold.activity) ?? hold.activity.at + hold.activity.takes;
  return momentsOf(schedule).flatMap(([id, moment]) => id !== hold.held && moment > hold.activity.at && moment <= ends && variant.work.has(id) ? [id] : []);
}

/** An activity that held a piece, and whether it held it across more than one moment. */
interface Hold { readonly activity: Activity; readonly held: Item; readonly long: boolean }

/** One composition of activities judged hold by hold. */
interface Judged {
  readonly activities: readonly Activity[];
  readonly variant: Outcome;
  /** The holds its activities made, in order. */
  readonly holds: readonly Hold[];
  /** Whether any of the holds covered more than one moment. */
  readonly long: boolean;
}

const describeActivities = (activities: readonly Activity[]): string => activities.map(each => `${each.kind} at +${String(each.at)} ms for ${String(each.takes)} ms`).join(", then ");

/**
 * Run a composition and judge each of its holds against the run with only
 * the activities before it, so every hold is classed by the piece it held.
 * Runs of the same activities are shared through `runs`.
 */
async function judge(schedule: Schedule, runs: Map<string, Promise<Outcome>>, activities: readonly Activity[]): Promise<Judged> {
  const outcome = (prefix: readonly Activity[]): Promise<Outcome> => {
    const key = JSON.stringify(prefix);
    let found = runs.get(key);
    if (found === undefined) { found = run(schedule, prefix); runs.set(key, found); }
    return found;
  };
  let reference = await outcome([]);
  const holds: Hold[] = [];
  for (const [index, activity] of activities.entries()) {
    const variant = await outcome(activities.slice(0, index + 1));
    const held = heldItem(schedule, reference, variant);
    if (held !== undefined) holds.push({ activity, held, long: holdsLong(schedule, variant, held, activity) });
    reference = variant;
  }
  return { activities, variant: reference, holds, long: holds.some(hold => hold.long) };
}

/**
 * Pairs of activities: a first touch, then a second that opens shortly after
 * the first ends, while the work it released is still catching up.
 */
const PAIRS: readonly (readonly Activity[])[] = OFFSETS.flatMap(at => [300, 1100, 2000].flatMap(takes => [50, 150, 300].flatMap(gap => [600, 900].map(second => [
  { kind: "touch", at, takes },
  { kind: "touch", at: at + takes + gap, takes: second },
] as const))));

/** The seed of the random compositions, so that any failure can be run again. */
const SEED = 4270;
/** How many random compositions each schedule gets. */
const RANDOM_COUNT = 64;

/** A small deterministic generator (mulberry32). */
function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Sequences of 2 or 3 short activities of any kind, at offsets on the clock's steps. */
const RANDOM: readonly (readonly Activity[])[] = (() => {
  const next = random(SEED);
  const pick = (from: number, to: number): number => from + Math.floor(next() * (to - from + 1));
  return Array.from({ length: RANDOM_COUNT }, () => Array.from({ length: pick(2, 3) }, (): Activity => ({
    kind: (["touch", "edit", "save"] as const)[pick(0, 2)] ?? "touch",
    at: STEP * pick(10, 90),
    takes: STEP * pick(2, 30),
  })).sort((one, other) => one.at - other.at));
})();

/** Every composition each schedule is run with: single activities, pairs and the random sequences. */
const COMPOSITIONS: readonly (readonly Activity[])[] = [...ACTIVITIES.map(each => [each]), ...PAIRS, ...RANDOM];

/**
 * Judge every composition once per schedule and repetition. A composition
 * whose holds each cover at most one moment must decide what the baseline
 * decides. One with a longer hold is catch-up: no moment runs twice, and
 * each hold makes at most one moment beyond the piece it held run late.
 */
async function judgeAll(schedule: Schedule): Promise<{ readonly baseline: Outcome; readonly judged: readonly Judged[] }> {
  const runs = new Map<string, Promise<Outcome>>();
  const baseline = await run(schedule, []);
  runs.set(JSON.stringify([]), Promise.resolve(baseline));
  const judged: Judged[] = [];
  for (const activities of COMPOSITIONS) judged.push(await judge(schedule, runs, activities));
  return { baseline, judged };
}

/** Each schedule runs every composition, a few thousand runs, so it gets more than the default test time on a loaded machine. */
const COMPOSITION_TIMEOUT = 60_000;

describe.each(Array.from({ length: 20 }, (_, index) => index + 1))("latency independence repetition %i", () => {
  const results = new Map<Schedule, ReturnType<typeof judgeAll>>();
  const resultsOf = (schedule: Schedule): ReturnType<typeof judgeAll> => {
    let found = results.get(schedule);
    if (found === undefined) { found = judgeAll(schedule); results.set(schedule, found); }
    return found;
  };

  // A hold of at most one moment decides exactly as no hold would, and so
  // does a sequence of such holds.
  it.each(SCHEDULES)("%s decides the same beside unrelated activity that holds it for at most one moment", async (_, schedule) => {
    const { baseline, judged } = await resultsOf(schedule);
    const short = judged.filter(each => !each.long);
    const differing = short.filter(each => JSON.stringify(each.variant.decisions) !== JSON.stringify(baseline.decisions)).map(each => `${describeActivities(each.activities)}: ${JSON.stringify(each.variant.decisions)}`);
    expect(short.filter(each => each.activities.length > 1).length).toBeGreaterThan(0);
    expect({ baseline: baseline.decisions, differing }).toEqual({ baseline: baseline.decisions, differing: [] });
  }, COMPOSITION_TIMEOUT);

  // A longer hold is catch-up: no moment runs twice, and of the moments that
  // elapsed during a hold, at most one beyond the piece it held still runs.
  it.each(SCHEDULES)("%s replays at most one moment per hold beside unrelated activity that holds it longer", async (_, schedule) => {
    const { judged } = await resultsOf(schedule);
    const long = judged.filter(each => each.long);
    const breaking = long.filter(each => {
      const performed = each.variant.decisions.performed;
      return new Set(performed).size !== performed.length || each.holds.some(hold => replayed(schedule, each.variant, hold).length > 1);
    }).map(each => `${describeActivities(each.activities)}: ${JSON.stringify(each.variant.decisions)}, replayed ${JSON.stringify(each.holds.map(hold => replayed(schedule, each.variant, hold)))}`);
    expect(long.length).toBeGreaterThan(0);
    expect(breaking).toEqual([]);
  }, COMPOSITION_TIMEOUT);
});

/** Four reminders a second apart whose bodies take 0.2 s each. */
const FOUR: Schedule = { items: { a: 1000, b: 2000, c: 3000, d: 4000 }, consume: "expect", remind: { a: 200, b: 200, c: 200, d: 200 } };
const lateItems = (schedule: Schedule, outcome: Outcome): readonly Item[] => momentsOf(schedule).flatMap(([id, moment]) => { const work = outcome.work.get(id); return work !== undefined && work.began > moment ? [id] : []; });
const notPerformed = (moment: number, why: string): string => `reminders: what was due at ${later(moment).toISOString()} was not performed: ${why}`;

describe.each(Array.from({ length: 20 }, (_, index) => index + 1))("holds repetition %i", () => {
  // The first touch holds A until +2.9 s, before C, A's next-but-one moment,
  // and B runs late as the one moment that elapsed during it. The second
  // holds B from +3.1 s, after C elapsed while A ran; it ends before D, B's
  // next-but-one. Neither hold covers more than one moment, so C runs.
  it.each([
    ["no touch", []],
    ["the first touch", [{ kind: "touch", at: 900, takes: 2000 }]],
    ["the second touch", [{ kind: "touch", at: 3050, takes: 600 }]],
    ["both touches", [{ kind: "touch", at: 900, takes: 2000 }, { kind: "touch", at: 3050, takes: 600 }]],
    ["both touches, the second until +3.95 s", [{ kind: "touch", at: 900, takes: 2000 }, { kind: "touch", at: 3050, takes: 900 }]],
  ] as const)("a moment that elapses between two short holds still runs (%s)", async (_, activities) => {
    const outcome = await run(FOUR, activities);
    expect(outcome.decisions).toEqual({ performed: ["a", "b", "c", "d"], lines: [] });
  });

  // B runs late for the first touch's hold and is then held again, from
  // +3.1 s to +4.125 s, past D. C elapsed while A ran, during neither hold,
  // and runs; D elapsed during the second hold and runs late as its one
  // missed moment.
  it("a piece run late for one hold and then held again lets one moment of the new hold run", async () => {
    const outcome = await run(FOUR, [{ kind: "touch", at: 900, takes: 2000 }, { kind: "touch", at: 3050, takes: 1075 }]);
    expect(outcome.decisions).toEqual({ performed: ["a", "b", "c", "d"], lines: [] });
  });

  // A is held from +1 s to +3.05 s and its body runs until +4.55 s. B
  // elapsed during the hold and A's own timeline reaches it, so it runs late
  // as catching up and uses the hold's one late run. C elapsed during the
  // same hold and is skipped. Held only until +2.5 s, before C, the hold
  // changes nothing.
  it.each([
    ["no hold", [], ["a", "b", "c"], []],
    ["a hold until +2.5 s", [{ kind: "touch", at: 900, takes: 1600 }], ["a", "b", "c"], []],
    ["a touch until +3.05 s", [{ kind: "touch", at: 900, takes: 2150 }], ["a", "b"], [notPerformed(3000, "it elapsed while the work before it was catching up")]],
    ["an edit until +3.05 s", [{ kind: "edit", at: 900, takes: 2150 }], ["a", "b"], [notPerformed(3000, "it elapsed while the work before it was catching up")]],
  ] as const)("a held piece that outlasts its next moment runs one moment of its hold late (%s)", async (_, activities, performed, lines) => {
    const outcome = await run(OUTLASTS, activities);
    expect(outcome.decisions).toEqual({ performed, lines });
  });

  // A's follow-on is held behind an edit from +1.2 s to +4.6 s, past B, C
  // and D. A ran on time, so only B, the first moment that elapsed during the
  // hold, runs late; C, which elapsed during the same hold, is skipped.
  it("a continuation held across several moments lets exactly one of them run late", async () => {
    const schedule: Schedule = { ...FOUR, continuation: { item: "a", kind: "chime", takes: 200 } };
    const outcome = await run(schedule, [{ kind: "edit", at: 1100, takes: 3500 }]);
    expect(lateItems(schedule, outcome)).toEqual(["b"]);
    expect(outcome.decisions).toEqual({ performed: ["a", "b"], lines: [notPerformed(3000, "it elapsed while the work before it was catching up")] });
  });
});
