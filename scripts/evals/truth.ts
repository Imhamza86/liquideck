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
 * by what they show: every polled source the project defines is served
 * probe data, a distinct number in every field a count can be shown from,
 * built from the source's `shape`; the key on the starting page that
 * carries a wanted key's pattern is that key, and the probe number it shows
 * names the source and field it counts. A count in the scenario's terms is
 * then served in the source's own shape by writing it into that field.
 *
 * A count is shown from an integer field, or from a list field as the
 * list's length, since a source may carry the items it counts: a number
 * written into a list is that many valid elements.
 */

import { DECK_AT, PAGE, asJson, firedJson, isPolled, projectionJson } from "../fixtures/deck.ts";
import type { LoadedDeck, ProjectionJson, RuntimeFired, RuntimeSource, RuntimeTestDeck, Shape } from "../fixtures/deck.ts";
import { isRecord } from "../fixtures/scenario.ts";
import type { CountKeysScenario, Question, ScenarioEvent } from "./scenario.ts";

/**
 * The numbers written into the sources' count fields to see which one a
 * key shows: distinct across every source, and unlike any count or label a
 * deck would show by chance.
 */
const PROBE_VALUES = [41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97, 101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181] as const;

/** The value every date field is given: a fixed moment, never the wall clock. */
const PROBE_DATE = new Date("2026-11-02T09:00:00.000Z");

// ---------------------------------------------------------------- probe and count data

/**
 * The path of every field of a shape a count can be shown from: an integer
 * field, or a list field (its length), nested records included. A list's
 * elements are not looked into: a count inside one element counts nothing
 * of the source's.
 */
export function countFields(shape: Shape, prefix: readonly string[] = []): string[][] {
  return Object.entries(shape).flatMap(([field, kind]) => {
    const name = field.replace(/\?$/, "");
    if (kind === "integer" || Array.isArray(kind)) {
      return [[...prefix, name]];
    }
    return isRecord(kind) && !("oneOf" in kind) ? countFields(kind, [...prefix, name]) : [];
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
      const name = field.replace(/\?$/, "");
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
 * the number itself into an integer field, and that many valid elements
 * into a list.
 *
 * @throws Error when the field is not one {@link countFields} finds.
 */
export function withCount(shape: Shape, data: unknown, path: readonly string[], count: number): unknown {
  const kind = kindAt(shape, path);
  const where = path.join(".");
  if (kind === "integer") {
    return withField(data, path, count);
  }
  if (Array.isArray(kind)) {
    return withField(data, path, Array.from({ length: count }, () => baseValue(kind[0], `${where}[]`)));
  }
  throw new Error(`the shape's field ${where} holds no count: it is neither an integer nor a list`);
}

/** A copy of data with one field, by path, set to a value. */
function withField(data: unknown, path: readonly string[], value: unknown): unknown {
  const [head, ...rest] = path;
  const record = data as Record<string, unknown>;
  return head === undefined ? value : { ...record, [head]: withField(record[head], rest, value) };
}

// ---------------------------------------------------------------- finding the keys

/** A wanted key, found on the starting page. */
export interface LocatedKey {
  /** The state it counts. */
  readonly state: string;
  /** Where the agent placed it on the page the deck starts on. */
  readonly slot: { readonly row: number; readonly column: number };
  /** The source whose count field it shows. */
  readonly source: RuntimeSource;
  /** The path of the field of the source's data the key shows, or `undefined` when it shows none. */
  readonly field: readonly string[] | undefined;
}

/** What locating the wanted keys found: the keys, and why any could not be found. */
export interface Located {
  readonly keys: ReadonlyMap<string, LocatedKey>;
  readonly problems: readonly string[];
}

/** A probe: one source's count field and the number written into it. */
interface Probe {
  readonly source: RuntimeSource;
  readonly field: readonly string[];
  readonly value: number;
}

/** Whether any of the strings shows a number as a number of its own, not inside a longer one. */
export function showsNumber(strings: readonly string[], value: number): boolean {
  const pattern = new RegExp(`(^|[^0-9])${String(value)}([^0-9]|$)`);
  return strings.some((text) => pattern.test(text));
}

/**
 * Find the scenario's keys on the page the deck starts on, by what they
 * show once every source has reported probe data.
 *
 * @param loaded - The project's deck and runtime.
 * @param scenario - The scenario naming the keys.
 * @returns The keys found, and a line for each that was not found or was
 * found more than once.
 */
export async function locateKeys(loaded: LoadedDeck, scenario: CountKeysScenario): Promise<Located> {
  const polled = loaded.sources.filter(isPolled);
  const probes: Probe[] = polled.flatMap((source) => countFields(source.shape).map((field) => ({ source, field, value: 0 })));
  const numbered = probes.map((probe, index) => ({ ...probe, value: PROBE_VALUES[index % PROBE_VALUES.length] ?? 0 }));
  const live = await loaded.startDeck(loaded.deck, { at: DECK_AT });
  for (const source of polled) {
    let data: unknown = baseData(source.shape);
    for (const probe of numbered.filter((entry) => entry.source === source)) {
      data = withCount(source.shape, data, probe.field, probe.value);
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
    const probe = numbered.find((entry) => showsNumber(match.texts, entry.value));
    if (probe === undefined) {
      problems.push(`the ${wanted.state} key at ${String(match.slot.row)},${String(match.slot.column)} shows none of the count fields (an integer, or a list's length) of any source the project defines`);
      continue;
    }
    keys.set(wanted.state, { state: wanted.state, slot: match.slot, source: probe.source, field: probe.field });
  }
  return { keys, problems };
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
 * located key fed from it given its count in its field.
 *
 * @throws Error when a key fed from this source shows none of its fields.
 */
export function countsData(counts: Readonly<Record<string, number>>, source: RuntimeSource, located: Located): unknown {
  let data: unknown = baseData(source.shape);
  for (const sibling of located.keys.values()) {
    if (sibling.source !== source) {
      continue;
    }
    if (sibling.field === undefined) {
      throw new Error(`the ${sibling.state} key shows none of the count fields of source ${JSON.stringify(source.name)}, so its count cannot be delivered`);
    }
    data = withCount(source.shape, data, sibling.field, counts[sibling.state] ?? 0);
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
 * The `keys` check: every key the scenario wants is found by
 * what it shows, shows its count once the scenario's counts are served, and
 * fires something on a tap or a hold. Either gesture counts as the press
 * until the house gesture is decided.
 */
export async function checkKeys(loaded: LoadedDeck, scenario: CountKeysScenario, located: Located): Promise<{ check: "keys"; ok: boolean; message: string }> {
  const problems = [...located.problems];
  const found: string[] = [];
  for (const key of located.keys.values()) {
    const where = `${String(key.slot.row)},${String(key.slot.column)}`;
    const count = scenario.counts[key.state] ?? 0;
    let data: unknown;
    try {
      data = countsData(scenario.counts, key.source, located);
    } catch (error: unknown) {
      problems.push(error instanceof Error ? error.message : String(error));
      continue;
    }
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
  return problems.length === 0 ? { check: "keys", ok: true, message: `keys: ${found.join("; ")}.` } : { check: "keys", ok: false, message: `keys: ${problems.join("; ")}.` };
}
