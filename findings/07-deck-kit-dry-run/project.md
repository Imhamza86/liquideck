# The project the run left behind

Every file under `src/` and `test/` of `temp/dry-run-07` after the run, plus `package.json`, `.gitignore` and the orchestrator's own findings note, folded into one file so the workspace lint does not treat the evidence as code. `src/buttons/counter.ts` and `test/counter.test.ts` are the fixture's, unchanged; `test/simulator.test.ts` was edited to supply stand-ins for the open sink.

## package.json

```json
{
  "name": "counter-only",
  "version": "0.0.0",
  "private": true,
  "description": "A fixture user project: the sample deck frozen at the point where it holds only the counter",
  "license": "MIT",
  "type": "module",
  "scripts": {
    "check": "pnpm run check:types && pnpm run check:layers",
    "check:types": "tsc -p tsconfig.json",
    "check:layers": "liquideck-layers",
    "dev": "liquideck-simulator src/layout.ts",
    "build:deck": "liquideck-plugin pack src/layout.ts",
    "test": "vitest run"
  },
  "dependencies": {
    "@liquideck/core": "workspace:^",
    "@macts/omnifocus": "^0.2.0"
  },
  "devDependencies": {
    "@liquideck/layers": "workspace:^",
    "@liquideck/plugin": "workspace:^",
    "@liquideck/simulator": "workspace:^",
    "@liquideck/testing": "workspace:^",
    "typescript": "6.0.3",
    "vitest": "5.0.5"
  }
}
```

## .gitignore

```
# The macts API key the OmniFocus source reads (src/sources/omnifocus.ts).
# One line, printed once by `macts api-key create`; never committed.
omnifocus-api-key

scratch/
*.local.*
.DS_Store
```

## src/layout.ts

```ts
/**
 * The deck: which button sits on which key of the Stream Deck + XL, which
 * source feeds it, and which sink each of its actions reaches.
 *
 * This is plain data. The simulator runs it (`pnpm run dev`), and the profile
 * generator reads the same object to place the same buttons on the real
 * deck. To move a button, change its slot here. This is the one module that
 * names sources and buttons together: the three OmniFocus complications are
 * fed from the `omnifocus-due` source, shared, and their `open` reaches the
 * sink that brings OmniFocus forward.
 */
import { STREAM_DECK_PLUS_XL, defineLayout } from "@liquideck/core";

import { counter } from "./buttons/counter.js";
import { dueSoonKey, dueTodayKey, pastDueKey } from "./buttons/omnifocus-due.js";
import { omnifocusDue, openOmniFocus } from "./sources/omnifocus.js";

/**
 * The deck: the counter on the top-left key, and beside it along the top
 * row the OmniFocus complications in order of urgency: past due, today, soon.
 */
export default defineLayout({
  device: STREAM_DECK_PLUS_XL,
  keys: [
    { slot: { row: 0, column: 0 }, button: counter },
    { slot: { row: 0, column: 1 }, button: pastDueKey, source: omnifocusDue, actions: { open: openOmniFocus } },
    { slot: { row: 0, column: 2 }, button: dueTodayKey, source: omnifocusDue, actions: { open: openOmniFocus } },
    { slot: { row: 0, column: 3 }, button: dueSoonKey, source: omnifocusDue, actions: { open: openOmniFocus } },
  ],
});
```

## src/sources/omnifocus.ts

```ts
/**
 * OmniFocus: how many tasks are past due, due today and due soon, and the
 * action that opens OmniFocus on one of those states.
 *
 * The counts come by route 1 of the integrations guide, `macts`: a local
 * server on this Mac holds the Automation permission for OmniFocus and
 * answers over HTTP to a key scoped to `omnifocus:tasks:list`. Every
 * refresh fetches the whole task list and counts it here, because that
 * route has no filter and no count operation; the server returns every
 * task in the database, so this is one request carrying all of them per
 * refresh. OmniFocus's own "Due Soon" setting is not readable on any route,
 * so the window is this deck's ({@link DUE_SOON_DAYS}) and is said to the
 * user as such.
 *
 * The API key is read from a file this project names
 * ({@link OMNIFOCUS_API_KEY_FILE}), never from the environment: the plugin
 * runs under the Stream Deck app with a bare system `PATH` and no shell
 * profile, so a variable exported in a terminal is invisible to it.
 *
 * Opening OmniFocus is route 3, hand-written: neither `@macts/omnifocus`
 * nor `@ofocus/sdk` has an operation that activates the app or opens a
 * perspective, so the sink opens the app's URL scheme with `/usr/bin/open`,
 * which is on the plugin's bare `PATH`. That is the only place this module
 * spawns a process; the fetch is HTTP through the client.
 *
 * This module knows nothing of keys or pixels: it imports no button, flow
 * or layout, and its data shape is the whole contract with the designer.
 */
import { execFile } from "node:child_process";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";

import { defineSource } from "@liquideck/core";
import type { OmniFocusClient } from "@macts/omnifocus";

/**
 * The three states a key can show, by name. Each is a field of
 * {@link DueCounts} and the payload the open action carries, so a key names
 * the state it shows and the sink opens OmniFocus on it.
 */
export type DueState = "pastDue" | "dueToday" | "dueSoon";

/**
 * What the source delivers: three disjoint counts of open tasks, bucketed
 * by effective due date in the Mac's local time at the moment of the
 * refresh. An open task is one that is neither effectively completed nor
 * effectively dropped (its own flag, or a parent's, counts) and has an
 * effective due date (its own, or inherited from its project or group).
 *
 * - `pastDue`: due before now.
 * - `dueToday`: due from now through the last millisecond of today.
 * - `dueSoon`: due from the start of tomorrow through the end of the
 *   {@link DUE_SOON_DAYS}th calendar day after today.
 *
 * A task with no effective due date is in no bucket, whatever else is true
 * of it: the deck counts what has a deadline.
 */
export interface DueCounts {
  readonly pastDue: number;
  readonly dueToday: number;
  readonly dueSoon: number;
}

/**
 * How many calendar days after today "due soon" reaches: tomorrow and the
 * day after. The user chose this window; OmniFocus has its own Due Soon
 * setting under Settings › Dates & Times, but no route exposes it, so the
 * deck's window is stated here and told to the user rather than guessed.
 */
export const DUE_SOON_DAYS = 2;

/**
 * The fields of a task the count reads. A structural subset of the client's
 * `Task`, so the client's list is counted as it is; written separately so
 * the pure count is testable on records a test writes by hand.
 *
 * `effectiveDueDate` admits the forms the wire can carry: the client's
 * types say `Date`, but the server serialises dates as strings and the
 * client parses the JSON without converting them, and a task with no due
 * date arrives with the field empty. The count reads all of these alike
 * rather than trusting a type the runtime does not keep.
 */
export interface DueTask {
  readonly effectiveDueDate: Date | string | null | undefined;
  readonly effectivelyCompleted: boolean;
  readonly effectivelyDropped: boolean;
}

/** The due date as a timestamp, or `undefined` when the task has none that can be read. */
function dueInstant(due: DueTask["effectiveDueDate"]): number | undefined {
  if (due === null || due === undefined || due === "") return undefined;
  const instant = due instanceof Date ? due.getTime() : Date.parse(due);
  return Number.isNaN(instant) ? undefined : instant;
}

/**
 * The first millisecond of the local calendar day `daysAhead` days after
 * `now`'s day. The local-time constructor carries the date across month ends
 * and daylight-saving changes, so a day is always the Mac's calendar day.
 */
function startOfLocalDay(now: Date, daysAhead: number): number {
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() + daysAhead).getTime();
}

/**
 * Bucket tasks by effective due date at a moment: the business logic of the
 * source, pure so a test drives it on fixed dates.
 *
 * @param tasks - Every task the server returned; completed, dropped and
 * undated ones are skipped here.
 * @param now - The moment the counts are true for, in the Mac's local time.
 * @returns The three counts, as {@link DueCounts} defines them.
 */
export function countDue(tasks: readonly DueTask[], now: Date): DueCounts {
  const nowMs = now.getTime();
  const startOfTomorrow = startOfLocalDay(now, 1);
  const endOfWindow = startOfLocalDay(now, DUE_SOON_DAYS + 1);
  let pastDue = 0;
  let dueToday = 0;
  let dueSoon = 0;
  for (const task of tasks) {
    if (task.effectivelyCompleted || task.effectivelyDropped) continue;
    const due = dueInstant(task.effectiveDueDate);
    if (due === undefined) continue;
    if (due < nowMs) pastDue += 1;
    else if (due < startOfTomorrow) dueToday += 1;
    else if (due < endOfWindow) dueSoon += 1;
  }
  return { pastDue, dueToday, dueSoon };
}

/**
 * Where the `macts` API key lives: a file named `omnifocus-api-key` at this
 * project's root, holding the one line `macts api-key create` printed. It is
 * ignored by git. The key was created with the grant `omnifocus:tasks:list`
 * and nothing else, so this file lets the deck count tasks and do nothing
 * more.
 */
export const OMNIFOCUS_API_KEY_FILE = fileURLToPath(new URL("../../omnifocus-api-key", import.meta.url));

/**
 * The address of the `macts` server. The server's default port; `macts
 * --serve --port` or `macts service install --port` moves it, and the
 * server's `GET /health` says which it is listening on. Change this line to
 * match.
 */
export const OMNIFOCUS_BASE_URL = "http://localhost:8372";

/**
 * Read the API key from its file.
 *
 * @param file - The key file's path.
 * @returns The key, with surrounding whitespace removed.
 * @throws Error naming the file when it is missing, unreadable or blank, so
 * the source's failure says what to create rather than reporting a refused
 * request.
 */
export async function readApiKey(file: string): Promise<string> {
  let contents: string;
  try {
    contents = await readFile(file, "utf8");
  } catch (cause) {
    throw new Error(`OmniFocus API key file ${file} could not be read; create it with the key from \`macts api-key create\``, { cause });
  }
  const key = contents.trim();
  if (key === "") throw new Error(`OmniFocus API key file ${file} is empty`);
  return key;
}

/**
 * The client, made once the key has been read. Kept across refreshes so the
 * file is read once; dropped again when connecting fails, so a key file
 * created after the deck started is picked up on the next refresh.
 */
let client: Promise<OmniFocusClient> | undefined;

async function connect(): Promise<OmniFocusClient> {
  // The package is loaded here rather than at the top of the module only
  // because it could not be installed in this project yet (see the report
  // that came with this file); once it is, this becomes a static import.
  const { OmniFocusClient } = await import("@macts/omnifocus");
  return new OmniFocusClient({ apiKey: await readApiKey(OMNIFOCUS_API_KEY_FILE), baseUrl: OMNIFOCUS_BASE_URL });
}

function clientFor(): Promise<OmniFocusClient> {
  client ??= connect().catch((error: unknown) => {
    client = undefined;
    throw error;
  });
  return client;
}

/**
 * The source: OmniFocus's due counts, refreshed at the framework's default
 * cadence of thirty seconds. That rate fits: a person reads the counts at a
 * glance and does not expect them to move by the second, and one request to
 * a local server every half minute costs nothing noticeable, so the client
 * names no cadence of its own.
 *
 * A fetch rejects when the server is down, the key file is missing or the
 * key is refused, and does nothing else: the framework keeps the last counts
 * and marks them stale, so a key never shows a zero the server did not
 * deliver.
 */
export const omnifocusDue = defineSource({
  name: "omnifocus-due",
  shape: { pastDue: "integer", dueToday: "integer", dueSoon: "integer" },
  fetch: async () => {
    const api = await clientFor();
    return countDue(await api.tasks.list(), new Date());
  },
});

/**
 * The URL OmniFocus opens for each state. All three open Forecast today,
 * which shows past due and due today together, because the user named no
 * custom perspective; a deck that wants one state per key changes one
 * entry here to `omnifocus:///perspective/<name>` (spaces as `%20`; custom
 * perspectives need OmniFocus Pro). The iOS-only `omnifocus:///past`,
 * `/today` and `/soon` are not used: they are not documented for the Mac.
 */
const URL_FOR_STATE: Readonly<Record<DueState, string>> = {
  pastDue: "omnifocus:///forecast",
  dueToday: "omnifocus:///forecast",
  dueSoon: "omnifocus:///forecast",
};

/** Whether a string names one of the three states. */
function isDueState(target: string): target is DueState {
  return Object.hasOwn(URL_FOR_STATE, target);
}

/**
 * The URL that opens OmniFocus on a state.
 *
 * @param target - A state name; a key fires the one it shows.
 * @returns The state's URL, or Forecast for a name this module does not
 * know: a person who held the key wanted OmniFocus, and Forecast is where
 * due things are.
 */
export function omnifocusUrlFor(target: string): string {
  return isDueState(target) ? URL_FOR_STATE[target] : URL_FOR_STATE.dueToday;
}

/**
 * The sink for a key's open action: bring OmniFocus forward on the state the
 * key shows. Route 3 of the integrations guide, hand-written, because no
 * package opens the app on a perspective. An `open` of a URL goes through
 * Launch Services rather than an Apple event, so no Automation prompt is
 * expected for it (not verified on a deck). This is the only process this
 * module spawns.
 *
 * @param target - The state name the key fired, a {@link DueState}.
 */
export function openOmniFocus(target: string): void {
  execFile("/usr/bin/open", [omnifocusUrlFor(target)], (error) => {
    if (error) console.error(`omnifocus-due: could not open OmniFocus on ${target}:`, error);
  });
}
```

## src/sources/macts-omnifocus.stand-in.d.ts

```ts
/**
 * STAND-IN FOR `@macts/omnifocus`'S OWN TYPES. DELETE THIS FILE ONCE THE
 * PACKAGE IS INSTALLED.
 *
 * `@macts/omnifocus@0.2.0` is in this project's `package.json` but could
 * not be installed here: the project's `node_modules` is a link into a
 * LiquiDeck workspace fixture, and `pnpm install` in it stops at
 * `ERR_PNPM_WORKSPACE_PKG_NOT_FOUND` before adding anything. Until a real
 * install succeeds, this ambient declaration lets the types resolve. It is
 * the subset `src/sources/omnifocus.ts` uses, copied from the published
 * `dist/omnifocus.d.ts` of 0.2.0 (the client, its options, the `tasks`
 * resource's `list()` and the fields of `Task` the count reads). An ambient
 * module declaration shadows the package's own types once it is installed,
 * so leaving this file in place would hide a change in the real API.
 */
declare module "@macts/omnifocus" {
  export interface OmniFocusClientOptions {
    apiKey: string;
    baseUrl?: string;
  }

  export interface Task {
    id: string;
    name: string;
    dueDate: Date;
    effectiveDueDate: Date;
    completed: boolean;
    dropped: boolean;
    effectivelyCompleted: boolean;
    effectivelyDropped: boolean;
  }

  export interface TaskResourceClient {
    list(): Promise<Task[]>;
  }

  export class OmniFocusClient {
    constructor(options: OmniFocusClientOptions);
    readonly tasks: TaskResourceClient;
  }

  export class OmniFocusError extends Error {
    readonly code: string;
    constructor(code: string, message: string);
  }
}
```

## src/buttons/omnifocus-due.ts

```ts
/**
 * The OmniFocus complications: three keys, one per due state, each showing
 * how many tasks are in that state inside a ring in OmniFocus's own colour
 * for it, with the state's name beneath.
 *
 * The three keys are one design applied to three facts (which count, which
 * colour, which label), so one factory makes them and each exported button
 * is a call of it. The colours are OmniFocus's status colours: red for past
 * due, orange for due today, yellow for due soon. A ring goes grey when it
 * has nothing to press for: before any data has arrived it shows `–`, when
 * the count is zero it shows `0`, and when the source has failed it keeps
 * the last count it was given, so grey with a number means "this was true
 * the last time OmniFocus answered" and grey with `0` means "nothing is
 * due". The past-due ring alone breathes, slowly, while it holds a count
 * above zero and the data is current: past due is the one state that asks
 * for the person's attention, and a breathing light at the edge of vision
 * does that without a sound. Every still ring sits at rest, unlit; the only
 * lit thing on the deck is the breathing ring.
 *
 * A tap fires `open` with the state's name so the sink can bring OmniFocus
 * forward on it; a hold does nothing. The button names no source and no
 * sink: the layout binds the `omnifocus-due` source to each key and the open
 * sink to each `open`.
 */
import { type RenderDescription, defineButton, pulse } from "@liquideck/core";

/**
 * The due states, by the names the source's data carries them under and
 * the open action's payload names them by. Declared here, as the button's
 * side of that contract, because a button imports no source; the layout's
 * type check holds the field names to the source's shape.
 */
export type DueState = "pastDue" | "dueToday" | "dueSoon";

/** OmniFocus's colour for a task past its due date. */
export const PAST_DUE_RED = "#ff3b30";
/** OmniFocus's colour for a task due today. */
export const DUE_TODAY_ORANGE = "#ff9500";
/** OmniFocus's colour for a task due soon. */
export const DUE_SOON_YELLOW = "#ffcc00";
/** The grey of a ring with nothing to press for: no data yet, zero, or stale. */
export const REST_GREY = "#8e8e93";

/** The text a ring shows before the source has delivered anything: an en dash, not a zero. */
export const NO_DATA_TEXT = "–";

/**
 * How long one breath of the past-due ring takes, in ms: slow enough to be
 * a presence at the edge of vision rather than an alarm.
 */
export const BREATH_MS = 3000;

/** What each complication is parameterised by. */
interface Complication<State extends DueState> {
  /** The field of the source's data this key shows, and the payload its tap fires. */
  readonly state: State;
  /** The ring's colour while the count is above zero and current. */
  readonly color: string;
  /** The label beneath the ring. */
  readonly label: string;
  /** Whether the ring breathes while the count is above zero and current. */
  readonly breathes: boolean;
}

/** A still ring at rest. */
function ring(color: string, text: string, label: string): RenderDescription {
  return { type: "ring", color, text, label, glow: 0 };
}

/**
 * Make the complication for one due state.
 *
 * The state is `undefined` until the source first delivers, then the last
 * count delivered. Freshness is the runtime's: a failed refresh turns the
 * ring grey around that count without the button writing how a failure is
 * detected.
 */
function complication<State extends DueState>({ state, color, label, breathes }: Complication<State>) {
  return defineButton({
    accepts: { [state]: "integer" } as { readonly [Field in State]: "integer" },
    actions: { open: "string" },
    initialState: undefined as number | undefined,
    onInput: (count, event, act) => {
      if (event.type === "tap") act.open(state);
      // The shape says the field is an integer; the compiler cannot resolve
      // `DataOf` over a key it only knows as `State`, so the read is asserted.
      return event.type === "data" ? (event.data[state] as number) : count;
    },
    render: (count, { stale }) => {
      if (count === undefined) return ring(REST_GREY, NO_DATA_TEXT, label);
      const text = String(count);
      if (stale || count === 0) return ring(REST_GREY, text, label);
      if (!breathes) return ring(color, text, label);
      return { type: "effect", effect: pulse, params: { frame: { type: "ring", color, text, label }, periodMs: BREATH_MS } };
    },
  });
}

/** Tasks past their due date: a red ring that breathes while there are any. */
export const pastDueKey = complication({ state: "pastDue", color: PAST_DUE_RED, label: "past due", breathes: true });

/** Tasks due today: a still orange ring. */
export const dueTodayKey = complication({ state: "dueToday", color: DUE_TODAY_ORANGE, label: "today", breathes: false });

/** Tasks due soon, in the window the source defines: a still yellow ring. */
export const dueSoonKey = complication({ state: "dueSoon", color: DUE_SOON_YELLOW, label: "soon", breathes: false });
```

## test/omnifocus.test.ts

```ts
/**
 * The OmniFocus due-counts source, proven without OmniFocus.
 *
 * Two things are tested. The bucketing, `countDue`, is driven on task
 * records written here by hand with fixed local-time dates and a fixed
 * `now`, so each expected count is read off the design and never off a
 * clock. The source definition is proven against `mockSource`: its schema
 * is the three integers the keys accept, the mock generates data that fits
 * it, and a failure arrives as the framework's failure shape. The client's
 * `fetch` is never called: nothing here reaches a `macts` server or the
 * user's OmniFocus. The sink's URL is proven pure; the sink itself, which
 * spawns `/usr/bin/open`, is not run.
 *
 * @see ../../../deck-kit/integrations/omnifocus.md (the guide entry: route 1 for the counts, route 3 for opening)
 * @see https://www.npmjs.com/package/@macts/omnifocus (the runtime client the fetch uses)
 * @see https://support.omnigroup.com/omnifocus-url-schemes/ (the `omnifocus:///` URL scheme the sink opens)
 */
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { DEFAULT_CADENCE_MS, type SourceEvent } from "@liquideck/core";
import { mockSource } from "@liquideck/testing";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  DUE_SOON_DAYS,
  type DueCounts,
  type DueTask,
  countDue,
  omnifocusDue,
  omnifocusUrlFor,
  readApiKey,
} from "../src/sources/omnifocus.js";

/**
 * The moment every bucketing test is computed at: 09:30 local time on
 * 10 March 2026. Written with the local-time constructor so the calendar-day
 * boundaries below are the same in every time zone the test runs in.
 */
const NOW = new Date(2026, 2, 10, 9, 30, 0, 0);

/** An open task (not completed, not dropped) due at `due`. */
function open(due: Date | string | null | undefined): DueTask {
  return { effectiveDueDate: due, effectivelyCompleted: false, effectivelyDropped: false };
}

/** The counts when nothing is due. */
const NONE: DueCounts = { pastDue: 0, dueToday: 0, dueSoon: 0 };

describe("countDue", () => {
  it("counts no tasks as no counts", () => {
    expect(countDue([], NOW)).toEqual(NONE);
  });

  it("puts one task in each bucket", () => {
    const tasks = [
      open(new Date(2026, 2, 9, 17, 0)), // yesterday afternoon: past due
      open(new Date(2026, 2, 10, 15, 0)), // this afternoon: due today
      open(new Date(2026, 2, 11, 12, 0)), // tomorrow noon: due soon
    ];
    expect(countDue(tasks, NOW)).toEqual({ pastDue: 1, dueToday: 1, dueSoon: 1 });
  });

  it("excludes a task that is effectively completed", () => {
    const task: DueTask = { effectiveDueDate: new Date(2026, 2, 9), effectivelyCompleted: true, effectivelyDropped: false };
    expect(countDue([task], NOW)).toEqual(NONE);
  });

  it("excludes a task that is effectively dropped", () => {
    const task: DueTask = { effectiveDueDate: new Date(2026, 2, 9), effectivelyCompleted: false, effectivelyDropped: true };
    expect(countDue([task], NOW)).toEqual(NONE);
  });

  it("excludes a task with no due date, however the server spells its absence", () => {
    expect(countDue([open(null), open(undefined), open("")], NOW)).toEqual(NONE);
  });

  it("excludes a task whose due date cannot be read", () => {
    expect(countDue([open("not a date")], NOW)).toEqual(NONE);
  });

  describe("the boundaries, in the Mac's local time", () => {
    it("counts a task due one millisecond ago as past due", () => {
      expect(countDue([open(new Date(NOW.getTime() - 1))], NOW)).toEqual({ ...NONE, pastDue: 1 });
    });

    it("counts a task due exactly now as due today, not past due", () => {
      expect(countDue([open(new Date(NOW.getTime()))], NOW)).toEqual({ ...NONE, dueToday: 1 });
    });

    it("counts a task due at the last millisecond of today as due today", () => {
      expect(countDue([open(new Date(2026, 2, 10, 23, 59, 59, 999))], NOW)).toEqual({ ...NONE, dueToday: 1 });
    });

    it("counts a task due at the first millisecond of tomorrow as due soon", () => {
      expect(countDue([open(new Date(2026, 2, 11, 0, 0, 0, 0))], NOW)).toEqual({ ...NONE, dueSoon: 1 });
    });

    it("counts a task due at the last millisecond of the window as due soon", () => {
      // The window is two calendar days after today: 11 and 12 March.
      expect(DUE_SOON_DAYS).toBe(2);
      expect(countDue([open(new Date(2026, 2, 12, 23, 59, 59, 999))], NOW)).toEqual({ ...NONE, dueSoon: 1 });
    });

    it("counts a task due one millisecond past the window in no bucket", () => {
      expect(countDue([open(new Date(2026, 2, 13, 0, 0, 0, 0))], NOW)).toEqual(NONE);
    });
  });

  it("reads a due date carried as an ISO string the same as a Date", () => {
    // The macts server serialises dates as strings over HTTP, though the
    // client's types say Date; the count must not depend on which arrives.
    const asDate = new Date(2026, 2, 11, 12, 0);
    expect(countDue([open(asDate.toISOString())], NOW)).toEqual(countDue([open(asDate)], NOW));
  });

  it("adds up several tasks in one bucket", () => {
    const tasks = [open(new Date(2026, 2, 1)), open(new Date(2026, 2, 5)), open(new Date(2026, 2, 9))];
    expect(countDue(tasks, NOW)).toEqual({ ...NONE, pastDue: 3 });
  });
});

describe("the omnifocus-due source definition", () => {
  it("is named for the app and the data, and refreshes at the framework's default thirty seconds", () => {
    expect(omnifocusDue.name).toBe("omnifocus-due");
    expect(omnifocusDue.cadenceMs).toBe(30_000);
    expect(omnifocusDue.cadenceMs).toBe(DEFAULT_CADENCE_MS);
  });

  it("publishes a schema of exactly the three integer counts", () => {
    expect(omnifocusDue.schema).toEqual({
      type: "object",
      properties: {
        pastDue: { type: "integer" },
        dueToday: { type: "integer" },
        dueSoon: { type: "integer" },
      },
      required: ["pastDue", "dueToday", "dueSoon"],
      additionalProperties: false,
    });
  });

  it("is mocked with generated data that fits the shape", async () => {
    const mock = mockSource(omnifocusDue, { seed: 1, log: () => undefined });
    const events: SourceEvent<DueCounts>[] = [];
    mock.subscribe((event) => events.push(event));

    const event = await mock.refresh();

    expect(events).toEqual([event]);
    expect(event.type).toBe("data");
    if (event.type !== "data") throw new Error("expected data");
    expect(Object.keys(event.data).sort()).toEqual(["dueSoon", "dueToday", "pastDue"]);
    for (const value of Object.values(event.data)) expect(Number.isInteger(value)).toBe(true);
  });

  it("is mocked with fixed counts a key test can assert on", async () => {
    const mock = mockSource(omnifocusDue, { data: { pastDue: 3, dueToday: 1, dueSoon: 4 }, log: () => undefined });
    expect(await mock.refresh()).toEqual({ type: "data", data: { pastDue: 3, dueToday: 1, dueSoon: 4 } });
  });

  it("delivers a failure, never a zero, when told the server is away", async () => {
    const mock = mockSource(omnifocusDue, { log: () => undefined });
    mock.fail("macts server is not running");
    expect(await mock.refresh()).toEqual({ type: "failure", message: "macts server is not running" });
  });
});

describe("readApiKey", () => {
  let dir: string;
  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "omnifocus-key-"));
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("reads the key and drops the newline an editor leaves", async () => {
    const file = join(dir, "omnifocus-api-key");
    await writeFile(file, "mk_live_abc123\n", "utf8");
    await expect(readApiKey(file)).resolves.toBe("mk_live_abc123");
  });

  it("rejects, naming the file, when the file is missing", async () => {
    const file = join(dir, "omnifocus-api-key");
    await expect(readApiKey(file)).rejects.toThrow(file);
  });

  it("rejects when the file is empty, so a blank key never reaches the server", async () => {
    const file = join(dir, "omnifocus-api-key");
    await writeFile(file, "  \n", "utf8");
    await expect(readApiKey(file)).rejects.toThrow(file);
  });
});

describe("omnifocusUrlFor", () => {
  it("opens Forecast for each of the three states, since the user named no custom perspective", () => {
    expect(omnifocusUrlFor("pastDue")).toBe("omnifocus:///forecast");
    expect(omnifocusUrlFor("dueToday")).toBe("omnifocus:///forecast");
    expect(omnifocusUrlFor("dueSoon")).toBe("omnifocus:///forecast");
  });

  it("opens Forecast for a state it does not know, rather than nothing", () => {
    expect(omnifocusUrlFor("somethingElse")).toBe("omnifocus:///forecast");
  });
});
```

## test/omnifocus-keys.test.ts

```ts
/**
 * The three OmniFocus complications, proven on the headless deck without
 * OmniFocus.
 *
 * The whole layout is mounted with `mockSource` standing in for the
 * `omnifocus-due` client and a recorder standing in for the sink that opens
 * OmniFocus, so nothing here reaches a `macts` server, spawns `open`, or
 * touches the user's OmniFocus. Every expected frame below is written from
 * the design: the count inside a ring in OmniFocus's status colour with the
 * state's label beneath; a grey ring showing `–` before any data, `0` when
 * nothing is due, and the last count when the source has failed; and the
 * past-due ring alone breathing, slowly, while it holds a count above zero.
 * A tap opens OmniFocus on the key's state; a hold does nothing.
 *
 * @see ../../../deck-kit/integrations/omnifocus.md (route 1 serves the counts; route 3 opens the app, which is why opening is an action the sink performs and never the key)
 */
import { LONG_PRESS_MS, pulse } from "@liquideck/core";
import { createHeadlessDeck, createHeadlessSurface, mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import { dueSoonKey, dueTodayKey, pastDueKey } from "../src/buttons/omnifocus-due.js";
import layout from "../src/layout.js";
import { omnifocusDue } from "../src/sources/omnifocus.js";

/** Where the layout puts each complication, beside the counter at row 0, column 0. */
const PAST_DUE = { row: 0, column: 1 };
const TODAY = { row: 0, column: 2 };
const SOON = { row: 0, column: 3 };

/** OmniFocus's status colours, and the grey of a ring with nothing to say. */
const RED = "#ff3b30";
const ORANGE = "#ff9500";
const YELLOW = "#ffcc00";
const GREY = "#8e8e93";

/** How long one breath of the past-due ring takes: slow, about three seconds. */
const BREATH_MS = 3000;

/** A still ring at rest: the design lights nothing that is not breathing. */
function ring(color: string, text: string, label: string) {
  return { type: "ring", color, text, label, glow: 0 } as const;
}

/** The past-due ring breathing around a count. */
function breathing(text: string) {
  return {
    type: "effect",
    effect: pulse,
    params: { frame: { type: "ring", color: RED, text, label: "past due" }, periodMs: BREATH_MS },
  } as const;
}

/** The counts the mock serves unless a test says otherwise. */
const COUNTS = { pastDue: 3, dueToday: 1, dueSoon: 4 };

/**
 * The layout on the headless deck, fed by a mock serving `data`, with a
 * recorder on each complication's open sink so the real one is never run.
 */
function mountDeck(data = COUNTS) {
  const source = mockSource(omnifocusDue, { data, log: () => undefined });
  const opened: string[] = [];
  const open = (target: string) => {
    opened.push(target);
  };
  const deck = createHeadlessDeck(layout, {
    sources: [source],
    actions: [PAST_DUE, TODAY, SOON].map((slot) => ({ slot, actions: { open } })),
  });
  return { deck, source, opened };
}

describe("the OmniFocus complications on the deck", () => {
  it("show a grey ring reading – before any data has arrived", () => {
    const { deck } = mountDeck();

    expect(deck.key(PAST_DUE).renders).toEqual([ring(GREY, "–", "past due")]);
    expect(deck.key(TODAY).renders).toEqual([ring(GREY, "–", "today")]);
    expect(deck.key(SOON).renders).toEqual([ring(GREY, "–", "soon")]);
  });

  it("show each count in its colour once the source has delivered", async () => {
    const { deck } = mountDeck();

    await deck.advance(omnifocusDue.cadenceMs);

    expect(deck.key(PAST_DUE).renders.at(-1)).toEqual(breathing("3"));
    expect(deck.key(TODAY).renders).toEqual([ring(GREY, "–", "today"), ring(ORANGE, "1", "today")]);
    expect(deck.key(SOON).renders).toEqual([ring(GREY, "–", "soon"), ring(YELLOW, "4", "soon")]);
  });

  it("show a grey 0, with no breathing, when nothing is due", async () => {
    const { deck } = mountDeck({ pastDue: 0, dueToday: 0, dueSoon: 0 });

    await deck.advance(omnifocusDue.cadenceMs);

    expect(deck.key(PAST_DUE).renders.at(-1)).toEqual(ring(GREY, "0", "past due"));
    expect(deck.key(TODAY).renders.at(-1)).toEqual(ring(GREY, "0", "today"));
    expect(deck.key(SOON).renders.at(-1)).toEqual(ring(GREY, "0", "soon"));
  });

  it("keep the last counts in grey, with no breathing, once the source fails", async () => {
    const { deck, source } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);

    source.fail("macts server is not running");
    await deck.advance(omnifocusDue.cadenceMs);

    expect(deck.key(PAST_DUE).renders.at(-1)).toEqual(ring(GREY, "3", "past due"));
    expect(deck.key(TODAY).renders.at(-1)).toEqual(ring(GREY, "1", "today"));
    expect(deck.key(SOON).renders.at(-1)).toEqual(ring(GREY, "4", "soon"));
  });

  it("colour the rings again when the source recovers with new counts", async () => {
    const { deck, source } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);
    source.fail("macts server is not running");
    await deck.advance(omnifocusDue.cadenceMs);

    source.serve({ pastDue: 2, dueToday: 5, dueSoon: 0 });
    await deck.advance(omnifocusDue.cadenceMs);

    expect(deck.key(PAST_DUE).renders.at(-1)).toEqual(breathing("2"));
    expect(deck.key(TODAY).renders.at(-1)).toEqual(ring(ORANGE, "5", "today"));
    expect(deck.key(SOON).renders.at(-1)).toEqual(ring(GREY, "0", "soon"));
  });

  it("breathe the past-due ring between rest and full glow while the other two keys hold still", async () => {
    const { deck } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);

    // One whole breath, in steps no longer than the scheduler's pace, so
    // every frame it would draw is seen.
    for (let elapsed = 0; elapsed < BREATH_MS; elapsed += 50) await deck.advance(50);

    // The first frame drawn is the grey – the key showed at mount; every
    // frame after it is the red ring at some point in its breath.
    const [atMount, ...breath] = deck.key(PAST_DUE).frames;
    expect(atMount).toEqual(ring(GREY, "–", "past due"));
    const glows = breath.map((frame) => {
      expect(frame).toMatchObject({ type: "ring", color: RED, text: "3", label: "past due" });
      return frame.type === "ring" ? frame.glow : Number.NaN;
    });
    expect(Math.min(...glows)).toBe(0);
    expect(Math.max(...glows)).toBe(1);
    expect(new Set(glows).size).toBeGreaterThan(2);

    expect(deck.key(TODAY).frames).toEqual([ring(GREY, "–", "today"), ring(ORANGE, "1", "today")]);
    expect(deck.key(SOON).frames).toEqual([ring(GREY, "–", "soon"), ring(YELLOW, "4", "soon")]);
  });

  it("open OmniFocus on the tapped key's state, and on that state only", async () => {
    const { deck, opened } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);

    deck.tap(PAST_DUE);
    expect(opened).toEqual(["pastDue"]);
    expect(deck.key(PAST_DUE).fired).toEqual([{ action: "open", payload: "pastDue" }]);
    expect(deck.key(TODAY).fired).toEqual([]);
    expect(deck.key(SOON).fired).toEqual([]);

    deck.tap(TODAY);
    deck.tap(SOON);
    expect(opened).toEqual(["pastDue", "dueToday", "dueSoon"]);
  });

  it("open OmniFocus from a tap before any data has arrived, since the key is a way in whatever it shows", () => {
    const { deck, opened } = mountDeck();

    deck.tap(SOON);

    expect(opened).toEqual(["dueSoon"]);
  });

  it("leave the key as it was after a tap", async () => {
    const { deck } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);

    deck.tap(TODAY);

    expect(deck.key(TODAY).renders.at(-1)).toEqual(ring(ORANGE, "1", "today"));
  });

  it("do nothing on a hold", async () => {
    const { deck, opened } = mountDeck();
    await deck.advance(omnifocusDue.cadenceMs);

    for (const slot of [PAST_DUE, TODAY, SOON]) {
      deck.down(slot);
      await deck.advance(LONG_PRESS_MS);
      deck.up(slot);
    }

    expect(opened).toEqual([]);
    expect(deck.key(PAST_DUE).fired).toEqual([]);
    expect(deck.key(TODAY).fired).toEqual([]);
    expect(deck.key(SOON).fired).toEqual([]);
    expect(deck.key(PAST_DUE).renders.at(-1)).toEqual(breathing("3"));
  });

  it("leave the counter as it was: a tap there opens nothing", () => {
    const { deck, opened } = mountDeck();
    const counter = { row: 0, column: 0 };

    deck.tap(counter);

    expect(deck.key(counter).renders.at(-1)).toEqual({ type: "text", text: "1" });
    expect(deck.key(counter).fired).toEqual([]);
    expect(opened).toEqual([]);
  });
});

describe("each complication alone on the headless surface", () => {
  it("reads only its own field of the counts", () => {
    expect(pastDueKey.accepts).toEqual({ pastDue: "integer" });
    expect(dueTodayKey.accepts).toEqual({ dueToday: "integer" });
    expect(dueSoonKey.accepts).toEqual({ dueSoon: "integer" });
  });

  it("declares one action, open, carrying a string", () => {
    for (const key of [pastDueKey, dueTodayKey, dueSoonKey]) expect(key.actions).toEqual({ open: "string" });
  });

  it("past due: breathes above zero, rests grey at zero, keeps its count grey when stale", () => {
    const surface = createHeadlessSurface(pastDueKey);

    expect(surface.deliver({ type: "data", data: { pastDue: 7 } })).toEqual(breathing("7"));
    expect(surface.deliver({ type: "failure", message: "away" })).toEqual(ring(GREY, "7", "past due"));
    expect(surface.deliver({ type: "data", data: { pastDue: 0 } })).toEqual(ring(GREY, "0", "past due"));
    expect(surface.deliver({ type: "failure", message: "away" })).toEqual(ring(GREY, "0", "past due"));
  });

  it("today: a still orange ring above zero, grey at zero and when stale", () => {
    const surface = createHeadlessSurface(dueTodayKey);

    expect(surface.deliver({ type: "data", data: { dueToday: 12 } })).toEqual(ring(ORANGE, "12", "today"));
    expect(surface.deliver({ type: "failure", message: "away" })).toEqual(ring(GREY, "12", "today"));
    expect(surface.deliver({ type: "data", data: { dueToday: 0 } })).toEqual(ring(GREY, "0", "today"));
  });

  it("soon: a still yellow ring above zero, grey at zero and when stale", () => {
    const surface = createHeadlessSurface(dueSoonKey);

    expect(surface.deliver({ type: "data", data: { dueSoon: 2 } })).toEqual(ring(YELLOW, "2", "soon"));
    expect(surface.deliver({ type: "failure", message: "away" })).toEqual(ring(GREY, "2", "soon"));
    expect(surface.deliver({ type: "data", data: { dueSoon: 0 } })).toEqual(ring(GREY, "0", "soon"));
  });

  it("stays at – when the source fails before it has ever delivered", () => {
    const surface = createHeadlessSurface(dueTodayKey);

    expect(surface.deliver({ type: "failure", message: "away" })).toEqual(ring(GREY, "–", "today"));
  });

  it("fires open with its state on a tap and nothing on a hold", () => {
    const surface = createHeadlessSurface(dueSoonKey);

    surface.deliver({ type: "hold" });
    expect(surface.fired).toEqual([]);

    surface.deliver({ type: "tap" });
    expect(surface.fired).toEqual([{ action: "open", payload: "dueSoon" }]);
  });
});
```

## test/simulator.test.ts

```ts
/**
 * The deck on the simulator, in memory: the layout puts the counter on the
 * top-left key, a click on that slot becomes a tap, and once the image FIFO
 * delivers the resulting description the key shows `1`. These are the same
 * frames the viewer draws.
 *
 * The layout also names the `omnifocus-due` source and the sink that opens
 * OmniFocus; a mock and a recorder stand in for them here, so mounting the
 * layout never reaches a `macts` server or the user's OmniFocus.
 */
import { createSimulator } from "@liquideck/simulator";
import { mockSource } from "@liquideck/testing";
import { describe, expect, it } from "vitest";

import layout from "../src/layout.js";
import { omnifocusDue } from "../src/sources/omnifocus.js";

describe("the deck on the simulator", () => {
  it("shows 1 on the counter's key after one click", () => {
    const clock = { now: 0 };
    const simulator = createSimulator({
      layout,
      now: () => clock.now,
      sources: [mockSource(omnifocusDue, { log: () => undefined })],
      actions: [1, 2, 3].map((column) => ({ slot: { row: 0, column }, actions: { open: () => undefined } })),
    });
    const slot = { row: 0, column: 0 };

    clock.now = 10;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "0" });

    simulator.click(slot);
    clock.now = 20;
    simulator.tick();
    expect(simulator.displayed(slot)).toEqual({ type: "text", text: "1" });
  });
});
```

## liquideck-findings.md

````markdown
# Findings for LiquiDeck from this build

Recorded by the orchestrating agent from the roles' hand-backs. These are
lines written to satisfy the framework or the dry-run environment rather
than the design, plus what the prediction check showed. Not for the user.

## Framework lines (designer)

1. `initialState: undefined as number | undefined`: State is inferred from
   `initialState`, so "no data yet" needs a widening assertion.
2. `accepts: { [state]: "integer" } as { readonly [Field in State]: "integer" }`:
   a factory parameterised over the field it accepts must cast a
   computed-key literal or `accepts` widens to an index signature.
3. `event.data[state] as number`: `DataOf<Shape>[State]` over a generic key
   stays a deferred conditional; the compiler does not know an `"integer"`
   field is a number.
4. `glow: 0` on every still ring: `RingDescription` requires `glow` even at
   rest; a still frame cannot be unlit by omission.
5. `actions: { open: "string" }`: `ActionShape` admits only scalar kinds, so
   a payload that is one of three names cannot be declared; a misspelt state
   compiles and the sink falls back to Forecast silently.
6. `createHeadlessDeck` and `createSimulator` run the layout's real sinks for
   any placement without a stand-in; a test that forgets one spawns
   `/usr/bin/open`. The simulator test needed stand-ins added for that
   reason. A headless deck defaulting to recorders would remove the trap.
7. Test side: `frame.type === "ring" ? frame.glow : NaN` to read glow off the
   frame union; the first-frame skip in the breathing test because the
   scheduler draws the mount frame on the first advance.
8. `DueState` is declared twice (source and button) because the layer
   checker counts type-only imports.

## Framework lines (curator)

1. No place for a runtime secret: the project invents `omnifocus-api-key` at
   its root and resolves it via `import.meta.url`. Whether that survives
   `liquideck-plugin pack` is unverified and likely wrong; a documented data
   directory or config handed to sources is needed.
2. Sinks are synchronous `void`: `openOmniFocus` fire-and-forgets `execFile`
   and logs errors itself; a sink that could reject, reported like a fetch
   failure, would remove that.
3. `DataShape` has no nullable or date kinds.
4. The mock's `log: () => undefined` appears only to keep the console quiet.

## Dry-run environment lines

1. The project's `node_modules` is a symlink into a fixture and the project
   is not a workspace member, so `pnpm add` fails with
   `ERR_PNPM_WORKSPACE_PKG_NOT_FOUND`. `@macts/omnifocus` is declared in
   `package.json` but not installed. Consequences:
   - `src/sources/macts-omnifocus.stand-in.d.ts` holds ambient types copied
     from the published 0.2.0 declarations; delete once installed.
   - The client is loaded with `await import("@macts/omnifocus")` inside
     `connect()` so vitest can load the module; becomes a static import once
     installed.
   - The dynamic import runs before the key file is read, so with the package
     absent the failure message names the module, not the key file (reader
     finding below).
2. Every `pnpm run` prints the failed pre-run install; the scripts still run.
3. The Marketplace search page renders client-side and returns nothing to a
   fetch; step 2 of research is hard to carry out with an agent's tools.
4. The designer's `npm view` and the curator's `npm pack` needed approvals
   the run could not grant; registry data was read over HTTP instead.

## Prediction check (reader)

Eight interactions predicted from the code alone; all eight matched the
headless deck's frames (test/omnifocus-keys.test.ts) and the real
`countDue` run on the reader's eight tasks (`{pastDue:1, dueToday:2,
dueSoon:2}`). Two honest uncertainties, both legibility findings:

- Whether returning an identical `pulse` effect description after a hold
  restarts or continues the breath's phase; `pulse` is defined in terms of
  "time into the effect" and nothing says when the effect begins.
- The exact key-file path in the failure message depends on whether the
  running deck loads `src/` or a compiled tree at the same depth, which the
  project's files do not show.

## Not done

- `pnpm add @macts/omnifocus` (environment).
- Design-time look at real OmniFocus data (no server, no key in this run).
- Verification of: the Automation prompt's process name for the `macts`
  server; whether a poll relaunches a quit OmniFocus; whether `open` of a
  URL triggers no prompt on a deck; the port the server listens on.
````
