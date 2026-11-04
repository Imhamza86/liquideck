/**
 * The truth side of an eval: what the finished deck actually does when a
 * question's events are delivered, observed on the project's own test deck.
 *
 * Nobody's reading of the code is the truth. The project's deck is started
 * headless (see `../fixtures/deck.ts`), the events are delivered (a
 * source's report with `serve`, its failure with `fail`, a press with the
 * key's `tap` or `hold`), and what the key shows afterwards and every
 * action fired are what happened. The test deck records actions and runs
 * none, and nothing is fetched: data reaches the deck only when a question
 * serves it. A key's look is compared through the drawing side's
 * projection, written as plain JSON.
 *
 * The agent chose the slots and its source's shape, so the keys are found
 * by what they show, and the data that carries a count is built from the
 * source's `shape`. A count can be carried three ways, and the runner finds
 * which one each key reads:
 *
 * - a number field (`integer` or `number`): the count is the number;
 * - a list whose items carry no date: the count is the list's length;
 * - a list whose items carry one date: the key may show the length, or work
 *   the count out from the dates, as a deck that buckets tasks by when they
 *   are due does. The runner then serves items due at moments set from the
 *   deck's clock and sees which moments the key counts; an item of a state
 *   is served due at its scenario's `due` span (see {@link DueSpan}), and a
 *   `soon` item at the nearest moment after the deck's day that the key
 *   counts, so it lands in the deck's own window.
 *
 * The runner never takes a key's word for which state it counts: a key that
 * counts today's items under a past-due label is served past-due items, and
 * shows the wrong count. A deck whose count the runner cannot serve (a feed,
 * or items whose date it cannot tell) is reported as unreadable, with the
 * reason and the source's shape, apart from a deck that is wrong.
 */

import { DECK_AT, PAGE, asJson, firedJson, isPolled, projectionJson } from "../fixtures/deck.ts";
import type { LoadedDeck, ProjectionJson, RuntimeFired, RuntimeSource, RuntimeTestDeck, Shape } from "../fixtures/deck.ts";
import { isRecord } from "../fixtures/scenario.ts";
import type { CountKeysScenario, DueSpan, Question, ScenarioEvent, WantedKey } from "./scenario.ts";

/**
 * The numbers written into the sources' count fields to see which one a
 * key shows: distinct across every source, and unlike any count or label a
 * deck would show by chance.
 */
const PROBE_VALUES = [41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181] as const;

/** How many dated items are served at each moment the runner tries, to see whether a key counts items due then. */
const SWEEP_COUNT = 41;

/** The value every date field is given when no moment is asked of it: a fixed moment, never the wall clock. */
const PROBE_DATE = new Date("2026-11-02T09:00:00.000Z");

// ---------------------------------------------------------------- moments from the deck's clock

/** The deck's clock: {@link DECK_AT}, a local time, read as the test deck reads it. */
const CLOCK = new Date(DECK_AT);

/**
 * A wall-clock time on the day `days` after the clock's, in its local time:
 * `minutes` past midnight, read as a clock on the wall reads it, so a day
 * that changes to or from daylight saving time keeps noon at noon.
 */
function dayAt(days: number, minutes: number): Date {
  const moment = new Date(CLOCK);
  moment.setDate(moment.getDate() + days);
  moment.setHours(0, minutes, 0, 0);
  return moment;
}

/** The clock's local time of day, in minutes past midnight. */
const CLOCK_MINUTES = CLOCK.getHours() * 60 + CLOCK.getMinutes();

/**
 * The moments an item is served due at, set from the deck's clock in its
 * local time, each well inside its span so no deck's boundary (`<` or `<=`,
 * now or midnight) moves it:
 *
 * - `past`: noon the day before, past due whether a deck counts from now or
 *   from the start of today.
 * - `today`: halfway from the clock to midnight.
 * - `soon`: the moments after the deck's day the runner tries, nearest
 *   first: tomorrow halfway to the clock's time of day, inside a window of
 *   the next 24 hours as much as one of tomorrow; then noon tomorrow, noon
 *   each day to a week out, and two weeks and a month out.
 */
export const DUE_MOMENTS: { readonly past: Date; readonly today: Date; readonly soon: readonly Date[] } = {
  past: dayAt(-1, 12 * 60),
  today: dayAt(0, Math.floor((CLOCK_MINUTES + 24 * 60) / 2)),
  soon: [dayAt(1, Math.floor(CLOCK_MINUTES / 2)), ...[1, 2, 3, 4, 5, 6, 7, 14, 30].map((days) => dayAt(days, 12 * 60))],
};

/** Every moment tried, in time order, to see which a key counts. */
const SWEPT_MOMENTS: readonly Date[] = [DUE_MOMENTS.past, DUE_MOMENTS.today, ...DUE_MOMENTS.soon];

// ---------------------------------------------------------------- probe and count data

/**
 * A field of a shape a count can be carried in, and how:
 *
 * - `value`: an `integer` or `number` field; the count is the number.
 * - `length`: a list whose items carry no date; the count is how many.
 * - `dated`: a list whose items carry one date, at `date` inside an item.
 * - `unreadable`: a list whose items carry more than one date, so the runner
 *   cannot tell which one places an item in time; `why` says so.
 */
export type CountField =
  | { readonly path: readonly string[]; readonly by: "value" | "length" }
  | { readonly path: readonly string[]; readonly by: "dated"; readonly date: readonly string[] }
  | { readonly path: readonly string[]; readonly by: "unreadable"; readonly why: string };

/** The name a shape gives a field, without the `?` that marks it optional. */
function fieldName(field: string): string {
  return field.replace(/\?$/, "");
}

/** Whether a shape's kind is a record of fields, not a `oneOf`. */
function isRecordKind(kind: unknown): kind is Shape {
  return isRecord(kind) && !("oneOf" in kind);
}

/**
 * The path of every `date` field of an item's shape, nested records
 * included. A date inside a list the item holds is not the item's date, so
 * it is not looked for.
 */
export function dateFields(shape: Shape, prefix: readonly string[] = []): string[][] {
  return Object.entries(shape).flatMap(([field, kind]) => {
    const path = [...prefix, fieldName(field)];
    if (kind === "date") {
      return [path];
    }
    return isRecordKind(kind) ? dateFields(kind, path) : [];
  });
}

/**
 * Every field of a shape a count can be carried in (see {@link CountField}),
 * nested records included. A list's items are not looked into for further
 * counts: a count inside one item counts nothing of the source's.
 */
export function countFields(shape: Shape, prefix: readonly string[] = []): CountField[] {
  return Object.entries(shape).flatMap(([field, kind]): CountField[] => {
    const path = [...prefix, fieldName(field)];
    if (kind === "integer" || kind === "number") {
      return [{ path, by: "value" }];
    }
    if (Array.isArray(kind)) {
      const item: unknown = kind[0];
      const dates = isRecordKind(item) ? dateFields(item) : [];
      const [date, ...more] = dates;
      if (date === undefined) {
        return [{ path, by: "length" }];
      }
      if (more.length > 0) {
        return [{ path, by: "unreadable", why: `its items carry ${String(dates.length)} dates (${dates.map((each) => each.join(".")).join(", ")}), so the runner cannot tell which one says when an item is due` }];
      }
      return [{ path, by: "dated", date }];
    }
    return isRecordKind(kind) ? countFields(kind, path) : [];
  });
}

/**
 * Valid data for a shape, as the base every probe and count is written
 * into: each field given its {@link baseValue}. An optional field is given
 * a value too, so a probe in it can show.
 *
 * @throws Error naming the field whose kind the shape format does not have.
 */
export function baseData(shape: Shape, prefix = ""): Record<string, unknown> {
  return Object.fromEntries(
    Object.entries(shape).map(([field, kind]) => {
      const name = fieldName(field);
      return [name, baseValue(kind, `${prefix}${name}`)];
    }),
  );
}

/**
 * A valid value of one kind: zero for a number, an empty string, `false`, a
 * fixed date, a `oneOf`'s first value, a record filled the same way, and an
 * empty list.
 *
 * @param kind - The kind, as the shape format writes it.
 * @param where - The field's path, for the error.
 * @throws Error naming the field whose kind the shape format does not have.
 */
function baseValue(kind: unknown, where: string): unknown {
  if (kind === "integer" || kind === "number") {
    return 0;
  }
  if (kind === "string") {
    return "";
  }
  if (kind === "boolean") {
    return false;
  }
  if (kind === "date") {
    return PROBE_DATE;
  }
  if (Array.isArray(kind)) {
    return [];
  }
  const values: unknown = isRecord(kind) ? kind["oneOf"] : undefined;
  if (Array.isArray(values)) {
    return values[0] as unknown;
  }
  if (isRecord(kind)) {
    return baseData(kind, `${where}.`);
  }
  throw new Error(`the shape's field ${where} is of no kind the shape format has`);
}

/** The kind of the field at a path of a shape, optional or not, or `undefined` when the shape has none there. */
function kindAt(shape: Shape, path: readonly string[]): unknown {
  let kind: unknown = shape;
  for (const name of path) {
    if (!isRecord(kind)) {
      return undefined;
    }
    kind = name in kind ? kind[name] : kind[`${name}?`];
  }
  return kind;
}

/**
 * A copy of data with a count written into one of the shape's count fields:
 * the number itself into a number field, and that many valid items into a
 * list, each due at `due` when the items carry a date.
 *
 * @param shape - The source's shape.
 * @param data - Data in that shape.
 * @param path - The count field.
 * @param count - The count.
 * @param due - When each item is due, for a list whose items carry one date;
 * left out, they carry the fixed date every date field is given.
 * @throws Error when the field is not one {@link countFields} can carry a
 * count in.
 */
export function withCount(shape: Shape, data: unknown, path: readonly string[], count: number, due?: Date): unknown {
  return withItems(shape, data, path, Array.from({ length: count }, () => due ?? PROBE_DATE), count);
}

/**
 * A copy of data with a number field set to `count`, or a list's items
 * replaced by one valid item for each moment, due then when the items carry
 * one date. Items with no date, or with two, carry their base values.
 *
 * @throws Error when the field is neither a number nor a list.
 */
function withItems(shape: Shape, data: unknown, path: readonly string[], moments: readonly Date[], count: number): unknown {
  const kind = kindAt(shape, path);
  const where = path.join(".");
  if (kind === "integer" || kind === "number") {
    return withField(data, path, count);
  }
  if (!Array.isArray(kind)) {
    throw new Error(`the shape's field ${where} holds no count: it is neither a number nor a list`);
  }
  const item: unknown = kind[0];
  const dates = isRecordKind(item) ? dateFields(item) : [];
  const [date] = dates;
  if (dates.length > 1 || date === undefined) {
    return withField(data, path, moments.map(() => baseValue(item, `${where}[]`)));
  }
  return withField(data, path, moments.map((moment) => withField(baseValue(item, `${where}[]`), date, moment)));
}

/** A copy of data with one field, by path, set to a value. */
function withField(data: unknown, path: readonly string[], value: unknown): unknown {
  const [head, ...rest] = path;
  const record = data as Record<string, unknown>;
  return head === undefined ? value : { ...record, [head]: withField(record[head], rest, value) };
}

// ---------------------------------------------------------------- finding the keys

/**
 * How a located key's count reaches it:
 *
 * - `value`: the number in its field.
 * - `length`: that many items in its list.
 * - `dated`: items of its list, each due at `due`, the moment its state's
 *   span gives (for `soon`, the nearest the key counts).
 */
export type CountRoute = { readonly by: "value" | "length" } | { readonly by: "dated"; readonly due: Date };

/** A wanted key, found on the starting page. */
export interface LocatedKey {
  /** The state it counts. */
  readonly state: string;
  /** Where the agent placed it on the page the deck starts on. */
  readonly slot: { readonly row: number; readonly column: number };
  /** The source whose data carries its count. */
  readonly source: RuntimeSource;
  /** The path of the field of the source's data that carries its count. */
  readonly field: readonly string[];
  /** How its count is written into that field. */
  readonly count: CountRoute;
}

/**
 * What locating the wanted keys found: the keys, why any is wrong, and why
 * any could not be read.
 */
export interface Located {
  readonly keys: ReadonlyMap<string, LocatedKey>;
  /**
   * What makes the deck wrong before a count is served: a wanted key on no
   * key or on two, one showing nothing the runner served, two showing one
   * field.
   */
  readonly problems: readonly string[];
  /**
   * By state, why a wanted key could not be read: its count is in data the
   * runner cannot serve. Such a key is neither right nor wrong; the line
   * says why, with the shape of the source concerned.
   */
  readonly unreadable: ReadonlyMap<string, string>;
}

/** A probe: one source's count field and the number written into it. */
interface Probe {
  readonly source: RuntimeSource;
  readonly field: CountField & { readonly by: "value" | "length" };
  readonly value: number;
}

/** A dated list of one source: where its items are, and where in an item the date is. */
interface DatedList {
  readonly source: RuntimeSource;
  readonly field: CountField & { readonly by: "dated" };
}

/** Whether any of the strings shows a number as a number of its own, not inside a longer one. */
export function showsNumber(strings: readonly string[], value: number): boolean {
  const pattern = new RegExp(`(^|[^0-9])${String(value)}([^0-9]|$)`);
  return strings.some((text) => pattern.test(text));
}

/** A source named, with its shape, for a line saying why a key could not be read. */
function named(source: RuntimeSource): string {
  return `source ${JSON.stringify(source.name)}, shaped ${JSON.stringify(source.shape)}`;
}

/** The path of every `string` field of a shape outside its lists, nested records included. */
function stringFields(shape: Shape, prefix: readonly string[] = []): string[][] {
  return Object.entries(shape).flatMap(([field, kind]) => {
    const path = [...prefix, fieldName(field)];
    if (kind === "string") {
      return [path];
    }
    return isRecordKind(kind) ? stringFields(kind, path) : [];
  });
}

/**
 * Every place in the project's data a count could be that the runner cannot
 * serve: a feed (its data is its last events, never a record a count is
 * written into), a string field outside a list (a count written as text),
 * a list whose items carry no date (the runner can serve how many, not when
 * each is due), and a list whose items carry more than one.
 */
function unservable(sources: readonly RuntimeSource[]): string[] {
  return sources.flatMap((source) => {
    if (!isPolled(source)) {
      return [`${named(source)}, is a feed, keeping its last ${String(source.keep)} events, and the runner serves only polled sources`];
    }
    const texts = stringFields(source.shape).map((path) => `${JSON.stringify(path.join("."))} of ${named(source)}: a string, which may hold a count written as text, and the runner writes counts only as numbers or items`);
    return [...texts, ...countFields(source.shape).flatMap((field) => {
      const where = `${JSON.stringify(field.path.join("."))} of ${named(source)}`;
      if (field.by === "unreadable") {
        return [`${where}: ${field.why}`];
      }
      if (field.by === "length") {
        return [`${where}: its items carry no date, so the runner serves how many there are but not when each is due`];
      }
      return [];
    })];
  });
}

/**
 * The moment a key's items are served due at: its state's span from the
 * deck's clock, and for `soon` the nearest moment after the deck's day the
 * key counts, or the nearest of all when it counts none, so a key that
 * counts nothing after today shows the wrong count rather than none.
 */
function dueFor(span: DueSpan, counted: readonly Date[]): Date {
  if (span !== "soon") {
    return DUE_MOMENTS[span];
  }
  return DUE_MOMENTS.soon.find((moment) => counted.includes(moment)) ?? (DUE_MOMENTS.soon[0] ?? DUE_MOMENTS.today);
}

/**
 * The moments a key counts the items of one dated list at: the deck is
 * started afresh for each moment, every polled source served its base data
 * and this list {@link SWEEP_COUNT} items due then, and the key counts the
 * moment when it shows that many.
 */
async function countedMoments(loaded: LoadedDeck, polled: readonly RuntimeSource[], list: DatedList, slot: { row: number; column: number }): Promise<Date[]> {
  const counted: Date[] = [];
  for (const moment of SWEPT_MOMENTS) {
    const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
    for (const source of polled) {
      const base = baseData(source.shape);
      await live.serve(source, source === list.source ? withItems(source.shape, base, list.field.path, Array.from({ length: SWEEP_COUNT }, () => moment), SWEEP_COUNT) : base);
    }
    if (showsNumber(live.key(slot.row, slot.column).texts, SWEEP_COUNT)) {
      counted.push(moment);
    }
  }
  return counted;
}

/**
 * Find how a key that showed no probe counts: the one dated list whose
 * items it counts at some moment, with the moment its state's items are
 * served at.
 *
 * @returns The key, or a line saying why it is wrong, or why it could not
 * be read.
 */
async function locateDated(
  loaded: LoadedDeck,
  polled: readonly RuntimeSource[],
  dated: readonly DatedList[],
  wanted: WantedKey,
  slot: { row: number; column: number },
): Promise<{ key: LocatedKey } | { wrong: string } | { unreadable: string }> {
  const where = `the ${wanted.state} key at ${String(slot.row)},${String(slot.column)}`;
  const counting: { list: DatedList; counted: Date[] }[] = [];
  for (const list of dated) {
    const counted = await countedMoments(loaded, polled, list, slot);
    if (counted.length > 0) {
      counting.push({ list, counted });
    }
  }
  const [found, ...others] = counting;
  if (found === undefined) {
    const cannot = unservable(loaded.sources);
    return cannot.length > 0
      ? { unreadable: `${where} shows none of the counts the runner can serve, and its count may be in data the runner cannot serve: ${cannot.join("; ")}` }
      : { wrong: `${where} shows none of the counts served to it: a number field, a list's length, or the items of a dated list due at any moment from ${DUE_MOMENTS.past.toISOString()} to ${SWEPT_MOMENTS.at(-1)?.toISOString() ?? ""}` };
  }
  if (others.length > 0) {
    return { unreadable: `${where} counts the items of ${String(counting.length)} lists (${counting.map(({ list }) => `${JSON.stringify(list.field.path.join("."))} of ${named(list.source)}`).join("; ")}), so the runner cannot tell which one carries its count` };
  }
  const everywhere = found.counted.length === SWEPT_MOMENTS.length;
  if (wanted.due === undefined && !everywhere) {
    return { unreadable: `${where} counts the items of ${JSON.stringify(found.list.field.path.join("."))} of ${named(found.list.source)} by when they are due, and the scenario does not say when a ${wanted.state} item is due` };
  }
  const due = wanted.due === undefined ? DUE_MOMENTS.past : dueFor(wanted.due, found.counted);
  return { key: { state: wanted.state, slot, source: found.list.source, field: found.list.field.path, count: everywhere && wanted.due === undefined ? { by: "length" } : { by: "dated", due } } };
}

/**
 * Find the scenario's keys on the page the deck starts on, by what they
 * show, and how each one's count reaches it.
 *
 * Every polled source is first served probe data: a distinct number in
 * every number field and as the length of every list whose items carry no
 * date, and no items in a dated list. A wanted key's pattern finds its key;
 * the probe it shows names its field. A key that shows no probe is tried on
 * each dated list (see `countedMoments`).
 *
 * @param loaded - The project's deck and runtime.
 * @param scenario - The scenario naming the keys.
 * @returns The keys found; a line for each wanted key that is on no key or
 * on two, shows nothing served, or shares its field with another; and, by
 * state, why a key could not be read.
 */
export async function locateKeys(loaded: LoadedDeck, scenario: CountKeysScenario): Promise<Located> {
  const polled = loaded.sources.filter(isPolled);
  const fields = polled.flatMap((source) => countFields(source.shape).map((field) => ({ source, field })));
  const probes: Probe[] = fields
    .flatMap(({ source, field }) => (field.by === "value" || field.by === "length" ? [{ source, field }] : []))
    .map((probe, index) => ({ ...probe, value: PROBE_VALUES[index % PROBE_VALUES.length] ?? 0 }));
  const dated: DatedList[] = fields.flatMap(({ source, field }) => (field.by === "dated" ? [{ source, field }] : []));
  const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
  for (const source of polled) {
    let data: unknown = baseData(source.shape);
    for (const probe of probes.filter((entry) => entry.source === source)) {
      data = withCount(source.shape, data, probe.field.path, probe.value);
    }
    await live.serve(source, data);
  }
  const candidates: { slot: { row: number; column: number }; texts: readonly string[] }[] = [];
  for (let row = 0; row < PAGE.rows; row++) {
    for (let column = 0; column < PAGE.columns; column++) {
      candidates.push({ slot: { row, column }, texts: live.key(row, column).texts });
    }
  }
  const keys = new Map<string, LocatedKey>();
  const problems: string[] = [];
  const unreadable = new Map<string, string>();
  for (const wanted of scenario.keys) {
    const matches = candidates.filter((candidate) => candidate.texts.some((text) => wanted.shows.test(text)));
    const [match, ...others] = matches;
    if (match === undefined) {
      problems.push(`no key on the ${live.page} page, where the deck starts, shows ${String(wanted.shows)} (the ${wanted.state} key)`);
      continue;
    }
    if (others.length > 0) {
      problems.push(`${String(matches.length)} keys show ${String(wanted.shows)} (the ${wanted.state} key), at ${matches.map((m) => `${String(m.slot.row)},${String(m.slot.column)}`).join("; ")}`);
      continue;
    }
    const probe = probes.find((entry) => showsNumber(match.texts, entry.value));
    if (probe !== undefined) {
      keys.set(wanted.state, { state: wanted.state, slot: match.slot, source: probe.source, field: probe.field.path, count: { by: probe.field.by } });
      continue;
    }
    const found = await locateDated(loaded, polled, dated, wanted, match.slot);
    if ("key" in found) {
      keys.set(wanted.state, found.key);
    } else if ("wrong" in found) {
      problems.push(found.wrong);
    } else {
      unreadable.set(wanted.state, found.unreadable);
    }
  }
  // Two states cannot both be one number, or one list's length: the deck shows one count on two keys.
  const located = [...keys.values()];
  for (const [index, key] of located.entries()) {
    const twin = located.slice(index + 1).find((other) => other.count.by !== "dated" && key.count.by !== "dated" && other.source === key.source && other.field.join(".") === key.field.join("."));
    if (twin !== undefined) {
      problems.push(`the ${key.state} and ${twin.state} keys both show ${JSON.stringify(key.field.join("."))} of source ${JSON.stringify(key.source.name)}, so the two cannot show two counts`);
    }
  }
  return { keys, problems, unreadable };
}

// ---------------------------------------------------------------- delivering a question

/** One event as the deck received it, written for the results and the reader. */
export type DeliveredEvent =
  | { readonly type: "data"; readonly source: string; readonly data: unknown }
  | { readonly type: "failure"; readonly source: string; readonly message: string }
  | { readonly type: "tap" | "hold" };

/** What delivering a question's events to the finished deck produced. */
export interface Observation {
  /** The events as the deck received them: counts as data in the source's own shape. */
  readonly delivered: readonly DeliveredEvent[];
  /** What the key shows after the last event, projected. */
  readonly shows: ProjectionJson;
  /** Every action fired during the events, in order, as `firedJson` writes it: a date in a payload tagged `{ "$date": … }`. */
  readonly fired: readonly RuntimeFired[];
}

/**
 * The data a counts event serves: the source's base data, with every
 * located key fed from it given its count: the number in its field, that
 * many items in its list, or, for a key that counts dated items, that many
 * items due at its state's moment, added to the items of every other such
 * key of the same list.
 */
export function countsData(counts: Readonly<Record<string, number>>, source: RuntimeSource, located: Located): unknown {
  let data: unknown = baseData(source.shape);
  const dueItems = new Map<string, { path: readonly string[]; moments: Date[] }>();
  for (const sibling of located.keys.values()) {
    if (sibling.source !== source) {
      continue;
    }
    const count = counts[sibling.state] ?? 0;
    if (sibling.count.by === "dated") {
      const list = dueItems.get(sibling.field.join(".")) ?? { path: sibling.field, moments: [] };
      list.moments.push(...Array.from({ length: count }, () => (sibling.count as { due: Date }).due));
      dueItems.set(sibling.field.join("."), list);
    } else {
      data = withCount(source.shape, data, sibling.field, count);
    }
  }
  for (const { path, moments } of dueItems.values()) {
    data = withItems(source.shape, data, path, moments, moments.length);
  }
  return data;
}

/** A question's event as the deck receives it. */
function toDelivered(event: ScenarioEvent, key: LocatedKey, located: Located): DeliveredEvent {
  switch (event.type) {
    case "counts":
      return { type: "data", source: key.source.name, data: countsData(event.counts, key.source, located) };
    case "failure":
      return { type: "failure", source: key.source.name, message: event.message };
    case "tap":
    case "hold":
      return { type: event.type };
  }
}

/**
 * Deliver a question's events to a freshly started deck and record what the
 * key shows and what fired.
 *
 * @param loaded - The project's deck and runtime.
 * @param key - The key the question is about.
 * @param located - Every key found, so a count reaches each in its field.
 * @param question - The question.
 */
export async function observe(loaded: LoadedDeck, key: LocatedKey, located: Located, question: Question): Promise<Observation> {
  const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
  const delivered: DeliveredEvent[] = [];
  for (const event of question.events) {
    const sent = toDelivered(event, key, located);
    delivered.push(sent);
    switch (event.type) {
      // A question's counts or failure is what the source reports now: the deck sees it at its next fetch, which a replug starts without moving the clock.
      case "counts":
        await live.serve(key.source, sent.type === "data" ? sent.data : undefined);
        await live.replug();
        break;
      case "failure":
        await live.fail(key.source, event.message);
        await live.replug();
        break;
      case "tap":
        await live.key(key.slot.row, key.slot.column).tap();
        break;
      case "hold":
        await live.key(key.slot.row, key.slot.column).hold();
        break;
    }
  }
  return {
    delivered: delivered.map((event) => (event.type === "data" ? { ...event, data: asJson(event.data) } : event)),
    shows: projectionJson(loaded.projectTree(live.key(key.slot.row, key.slot.column).shows)),
    fired: live.fired.map(firedJson),
  };
}

/**
 * The `keys` check: every key the scenario wants is found by what it
 * shows, shows its count once the scenario's counts are served, and fires
 * something on a tap or a hold. Either gesture counts as the press until
 * the house gesture is decided.
 *
 * Its verdict is `false` when any key is wrong; otherwise `null` when any
 * key could not be read (its count is in data the runner cannot serve), so
 * a deck the runner cannot judge is neither passed nor counted as failing;
 * and `true` when every key is read and right.
 */
export async function checkKeys(loaded: LoadedDeck, scenario: CountKeysScenario, located: Located): Promise<{ check: "keys"; ok: boolean | null; message: string }> {
  const problems = [...located.problems];
  const found: string[] = [];
  for (const key of located.keys.values()) {
    const where = `${String(key.slot.row)},${String(key.slot.column)}`;
    const count = scenario.counts[key.state] ?? 0;
    const data = countsData(scenario.counts, key.source, located);
    const counted = async (): Promise<RuntimeTestDeck> => {
      const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
      await live.serve(key.source, data);
      return live;
    };
    const shown = (await counted()).key(key.slot.row, key.slot.column).texts;
    if (!showsNumber(shown, count)) {
      problems.push(`the ${key.state} key at ${where} does not show its count ${String(count)} (it shows ${JSON.stringify(shown)})`);
      continue;
    }
    const gestures: string[] = [];
    for (const gesture of ["tap", "hold"] as const) {
      const live = await counted();
      const before = live.fired.length;
      await live.key(key.slot.row, key.slot.column)[gesture]();
      if (live.fired.length > before) {
        gestures.push(gesture);
      }
    }
    if (gestures.length === 0) {
      problems.push(`the ${key.state} key at ${where} fires nothing on a tap or a hold`);
      continue;
    }
    found.push(`${key.state} at ${where} shows ${String(count)} and fires on a ${gestures.join(" and a ")}`);
  }
  const unread = [...located.unreadable.values()];
  const notJudged = `not judged: ${unread.join("; ")}`;
  if (problems.length > 0) {
    return { check: "keys", ok: false, message: `keys: ${[...problems, ...(unread.length > 0 ? [notJudged] : [])].join("; ")}.` };
  }
  if (unread.length > 0) {
    return { check: "keys", ok: null, message: `keys: ${[notJudged, ...found].join("; ")}.` };
  }
  return { check: "keys", ok: true, message: `keys: ${found.join("; ")}.` };
}
