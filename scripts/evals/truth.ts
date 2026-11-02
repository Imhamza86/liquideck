/**
 * The truth side of an eval: what the finished deck actually does when a
 * question's events are delivered.
 *
 * Nobody's reading of the code is the truth, the supervisor's included. The
 * truth is observed twice. For behaviour, the layout is mounted on
 * `@liquideck/testing`'s headless deck and the events go to the key: the
 * render description it emits after the last event, and every action it
 * fired, are what happened. For what reaches the key, the same layout runs on
 * `@liquideck/simulator` and the same events arrive the way the deck delivers
 * them (a press measured on its clock, a source's answer through its poller):
 * the frame the key displays at the end is what a person would see. The two
 * should agree; when they do not, a result says so and somebody decides
 * which is wrong.
 *
 * Every source the layout names is replaced by a stand-in that answers only
 * when a question says so, and every sink the layout binds by a recorder, so
 * no observation reaches a real app or runs a real sink.
 *
 * The agent chose the slots and the shape of its source, so before anything
 * is asked the runner finds the keys. Each key the layout feeds from a
 * source is given probe data, a distinct number in every integer field of
 * the source's data; the key whose frame then carries a wanted key's
 * pattern is that key, and the probe number it shows names the field it
 * counts. A count in the scenario's terms is then delivered in the source's
 * own shape by writing it into that field.
 */

import { isDeepStrictEqual } from "node:util";

import { LONG_PRESS_MS } from "@liquideck/core";
import type {
  ActionSink,
  ActionSinks,
  ActionStandIn,
  DataSchema,
  DeckLayout,
  FrameDescription,
  KeyInput,
  KeyPlacement,
  KeySlot,
  ObjectSchema,
  Source,
  SourceDefinition,
  SourceEvent,
} from "@liquideck/core";
import { createSimulator } from "@liquideck/simulator";
import { createHeadlessDeck, createHeadlessSurface, mockSource } from "@liquideck/testing";
import type { FiredAction } from "@liquideck/testing";

import { serializeDescription } from "../fixtures/checks.ts";
import { slotName } from "../fixtures/scenario.ts";
import type { SerializedDescription } from "../fixtures/scenario.ts";
import type { AgentScenario, Question, ScenarioEvent } from "./scenario.ts";

/** A wanted key, found on the deck. */
export interface LocatedKey {
  /** The state it counts. */
  readonly state: string;
  /** Where the agent placed it. */
  readonly slot: KeySlot;
  /** The placement, with the source that feeds it. */
  readonly placement: KeyPlacement & { readonly source: SourceDefinition<unknown> };
  /** The path of the integer field of the source's data the key shows, or `undefined` when it shows none. */
  readonly field: readonly string[] | undefined;
}

/** What locating the wanted keys found: the keys, and why any could not be found. */
export interface Located {
  /** The wanted keys found, by state. */
  readonly keys: ReadonlyMap<string, LocatedKey>;
  /** One line per wanted key that could not be found, or was found more than once. */
  readonly problems: readonly string[];
}

/** What delivering a question's events to the finished deck produced. */
export interface Observation {
  /** The events as the key received them: counts in the source's own shape. */
  readonly delivered: readonly KeyInput[];
  /** The render description the key emitted after the last event, on the headless deck. */
  readonly renders: SerializedDescription;
  /** Every action the key fired, in order, on the headless deck. */
  readonly fired: readonly FiredAction[];
  /** The frame the key displayed at the end, on the simulator. */
  readonly shown: FrameDescription | undefined;
  /** Every action the key fired, in order, on the simulator. */
  readonly simulatorFired: readonly FiredAction[];
}

/**
 * The numbers written into a source's integer fields to see which one a key
 * shows: distinct, and unlike any count or label a deck would show by
 * chance.
 */
const PROBE_VALUES = [41, 43, 47, 53, 59, 61, 67, 71, 73, 79] as const;

/** How long the simulator is left running after the last event, so the frames in flight reach the key. */
const SETTLE_MS = 200;

/** The path of every integer field of a source's data, nested objects included; lists are not counted. */
function integerFields(schema: ObjectSchema, prefix: readonly string[] = []): string[][] {
  return Object.entries(schema.properties).flatMap(([name, field]: [string, DataSchema]) => {
    if (field.type === "integer") {
      return [[...prefix, name]];
    }
    return field.type === "object" ? integerFields(field, [...prefix, name]) : [];
  });
}

/** A copy of data with one field, by path, set to a value. */
function withField(data: unknown, path: readonly string[], value: number): unknown {
  const [head, ...rest] = path;
  const record = data as Record<string, unknown>;
  return head === undefined ? value : { ...record, [head]: withField(record[head], rest, value) };
}

/** Every string a description carries, at any depth, which is where a key's count and label are. */
export function stringsIn(value: unknown): string[] {
  if (typeof value === "string") {
    return [value];
  }
  return typeof value === "object" && value !== null ? Object.values(value).flatMap(stringsIn) : [];
}

/** Whether any of the strings shows a number as a number of its own, not inside a longer one. */
export function showsNumber(strings: readonly string[], value: number): boolean {
  const pattern = new RegExp(`(^|[^0-9])${String(value)}([^0-9]|$)`);
  return strings.some((text) => pattern.test(text));
}

/**
 * Valid data for a source, generated from its schema by the testing mock,
 * as the base every probe and every count is written into.
 */
async function baseData(source: SourceDefinition<unknown>): Promise<unknown> {
  const event = await mockSource(source, { seed: 0, log: () => undefined }).refresh();
  if (event.type !== "data") {
    throw new Error(`The mock of source ${JSON.stringify(source.name)} could not generate data: ${event.message}`);
  }
  return event.data;
}

/**
 * Find the scenario's keys on the finished deck by what they show.
 *
 * @param layout - The finished project's layout.
 * @param scenario - The scenario naming the keys.
 * @returns The keys found, and a line for each that was not found or was
 * found more than once.
 */
export async function locateKeys(layout: DeckLayout, scenario: AgentScenario): Promise<Located> {
  const candidates: { placement: KeyPlacement & { source: SourceDefinition<unknown> }; strings: string[]; fields: string[][] }[] = [];
  for (const placement of layout.keys) {
    const { source } = placement;
    if (source === undefined) {
      continue;
    }
    const fields = integerFields(source.schema);
    let probe = await baseData(source);
    for (const [index, field] of fields.entries()) {
      probe = withField(probe, field, PROBE_VALUES[index % PROBE_VALUES.length] ?? 0);
    }
    const description = createHeadlessSurface(placement.button).deliver({ type: "data", data: probe });
    candidates.push({ placement: { ...placement, source }, strings: stringsIn(serializeDescription(description)), fields });
  }
  const keys = new Map<string, LocatedKey>();
  const problems: string[] = [];
  for (const wanted of scenario.keys) {
    const matches = candidates.filter((candidate) => candidate.strings.some((text) => wanted.shows.test(text)));
    const [match, ...others] = matches;
    if (match === undefined) {
      problems.push(`no key fed from a source shows ${String(wanted.shows)} (the ${wanted.state} key)`);
      continue;
    }
    if (others.length > 0) {
      problems.push(`${String(matches.length)} keys show ${String(wanted.shows)} (the ${wanted.state} key), at ${matches.map((m) => slotName(m.placement.slot)).join("; ")}`);
      continue;
    }
    const field = match.fields.find((_, index) => showsNumber(match.strings, PROBE_VALUES[index % PROBE_VALUES.length] ?? 0));
    keys.set(wanted.state, { state: wanted.state, slot: match.placement.slot, placement: match.placement, field });
  }
  return { keys, problems };
}

/**
 * A question's event as the key receives it. Counts become the source's data
 * event: every located key fed from the same source has its count written
 * into its field, over generated data for the rest of the shape.
 *
 * @throws Error when a key fed from this source shows none of its fields, so
 * a count cannot be put where the key would read it.
 */
export async function toKeyInput(event: ScenarioEvent, key: LocatedKey, located: Located): Promise<KeyInput> {
  if (event.type !== "counts") {
    return event;
  }
  let data = await baseData(key.placement.source);
  for (const sibling of located.keys.values()) {
    if (sibling.placement.source !== key.placement.source) {
      continue;
    }
    if (sibling.field === undefined) {
      throw new Error(`the ${sibling.state} key shows none of the integer fields of source ${JSON.stringify(sibling.placement.source.name)}, so its count cannot be delivered`);
    }
    data = withField(data, sibling.field, event.counts[sibling.state] ?? 0);
  }
  return { type: "data", data };
}

/**
 * Sinks in the shape of a placement's own, each recording what it was fired
 * with and doing nothing else, so no real sink runs. An action that carries
 * nothing is recorded with no payload, as the headless deck records it.
 */
function recorders(sinks: ActionSinks, fired: FiredAction[], prefix = ""): ActionSinks {
  return Object.fromEntries(
    Object.entries(sinks).map(([name, sink]: [string, ActionSink | ActionSinks]) => [
      name,
      typeof sink === "function"
        ? (...payload: [] | [unknown]) => {
            fired.push(payload.length === 0 ? { action: `${prefix}${name}` } : { action: `${prefix}${name}`, payload: payload[0] });
          }
        : recorders(sink, fired, `${prefix}${name}.`),
    ]),
  );
}

/**
 * A recorder in place of every sink the layout binds, keys and flows alike.
 *
 * @returns The stand-ins, and what each key's recorders heard, by slot name.
 */
function recordingStandIns(layout: DeckLayout): { standIns: ActionStandIn[]; firedBySlot: Map<string, FiredAction[]> } {
  const firedBySlot = new Map<string, FiredAction[]>();
  const standIns: ActionStandIn[] = [];
  for (const placement of layout.keys) {
    if (placement.actions !== undefined) {
      const fired: FiredAction[] = [];
      firedBySlot.set(slotName(placement.slot), fired);
      standIns.push({ slot: placement.slot, actions: recorders(placement.actions, fired) });
    }
  }
  for (const placement of layout.flows ?? []) {
    const actions = recorders(placement.actions, []);
    standIns.push("dial" in placement ? { dial: placement.dial, actions } : { home: placement.home, actions });
  }
  return { standIns, firedBySlot };
}

/**
 * A stand-in for a source that answers only when told to: a refresh waits,
 * as a fetch to a slow app would, until the question supplies the event.
 * Nothing is fetched and nothing reaches a real app.
 */
interface ScriptedSource extends Source<unknown> {
  /**
   * Answer the refresh in flight with this event, or the next one to start.
   *
   * @returns Resolves once the event has reached every subscriber.
   */
  answer(event: SourceEvent<unknown>): Promise<void>;
  /** Whether an answer is waiting for a refresh to start. */
  readonly queued: boolean;
}

/** Mount a scripted stand-in for a source definition. */
function scriptedSource(definition: SourceDefinition<unknown>): ScriptedSource {
  const listeners = new Set<(event: SourceEvent<unknown>) => void>();
  const waiting: ((event: SourceEvent<unknown>) => void)[] = [];
  const answers: { event: SourceEvent<unknown>; delivered: () => void }[] = [];
  function emit(event: SourceEvent<unknown>): SourceEvent<unknown> {
    for (const listener of listeners) {
      listener(event);
    }
    return event;
  }
  return {
    name: definition.name,
    schema: definition.schema,
    cadenceMs: definition.cadenceMs,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    refresh() {
      const answer = answers.shift();
      if (answer !== undefined) {
        emit(answer.event);
        answer.delivered();
        return Promise.resolve(answer.event);
      }
      return new Promise((resolve) => {
        waiting.push((event) => {
          resolve(emit(event));
        });
      });
    },
    answer(event) {
      const refresh = waiting.shift();
      if (refresh !== undefined) {
        refresh(event);
        return Promise.resolve();
      }
      return new Promise((delivered) => {
        answers.push({ event, delivered });
      });
    },
    get queued() {
      return answers.length > 0;
    },
  };
}

/** How many cadences the simulator may go without refreshing a source that has an answer waiting. */
const STUCK_CADENCES = 3;

/** Let every promise already settled run its handlers, as the poller's bookkeeping does after a refresh. */
function nextMacrotask(): Promise<void> {
  return new Promise((resolve) => {
    setImmediate(resolve);
  });
}

/** Every source definition the layout names, keys and flows alike, by name. */
function sourcesOf(layout: DeckLayout): Map<string, SourceDefinition<unknown>> {
  const named = [...layout.keys, ...(layout.flows ?? [])].flatMap((placement) => (placement.source === undefined ? [] : [placement.source]));
  return new Map(named.map((source) => [source.name, source]));
}

/**
 * Deliver a question's events to the finished deck, headless and on the
 * simulator, from a fresh mount each, and record what happened.
 *
 * @param layout - The finished project's layout.
 * @param key - The key the question is about.
 * @param located - Every key found, so a count reaches each in its field.
 * @param question - The question.
 * @returns What the key emitted, fired and displayed.
 */
export async function observe(layout: DeckLayout, key: LocatedKey, located: Located, question: Question): Promise<Observation> {
  const delivered: KeyInput[] = [];
  for (const event of question.events) {
    delivered.push(await toKeyInput(event, key, located));
  }

  const quiet = [...sourcesOf(layout).values()].map(scriptedSource);
  const headless = createHeadlessDeck(layout, { sources: quiet, actions: recordingStandIns(layout).standIns });
  const surface = headless.key(key.slot);
  for (const event of delivered) {
    surface.deliver(event);
  }
  const lastRender = surface.renders.at(-1);
  if (lastRender === undefined) {
    throw new Error(`the key at ${slotName(key.slot)} rendered nothing at mount`);
  }

  const clock = { now: 0 };
  const scripted = new Map([...sourcesOf(layout)].map(([name, source]) => [name, scriptedSource(source)]));
  const { standIns, firedBySlot } = recordingStandIns(layout);
  const simulator = createSimulator({ layout, now: () => clock.now, sources: [...scripted.values()], actions: standIns });
  simulator.tick();
  const source = scripted.get(key.placement.source.name);
  for (const event of delivered) {
    if (event.type === "tap" || event.type === "hold") {
      simulator.down(key.slot);
      clock.now += event.type === "hold" ? LONG_PRESS_MS : 0;
      simulator.up(key.slot);
    } else if (source !== undefined) {
      const reached = source.answer(event);
      // An answer with no refresh in flight waits for the poller's next one,
      // which starts once a cadence has passed and the poller has finished
      // with the last refresh; a few cadences without one is a stuck poller.
      for (let cadences = 0; source.queued; cadences++) {
        if (cadences === STUCK_CADENCES) {
          throw new Error(`the simulator did not refresh ${source.name} within ${String(STUCK_CADENCES)} cadences`);
        }
        await nextMacrotask();
        clock.now += source.cadenceMs;
        simulator.tick();
      }
      await reached;
      await nextMacrotask();
    }
    clock.now += 1;
    simulator.tick();
  }
  for (let settled = 0; settled < SETTLE_MS; settled += 10) {
    clock.now += 10;
    simulator.tick();
  }

  return {
    delivered,
    renders: serializeDescription(lastRender),
    fired: [...surface.fired],
    shown: simulator.displayed(key.slot),
    simulatorFired: [...(firedBySlot.get(slotName(key.slot)) ?? [])],
  };
}

/**
 * Whether the simulator showed what the headless deck described: the same
 * actions fired and, for a still frame, the same frame displayed. An effect
 * is drawn as frames that change with time, so its frame is not compared.
 *
 * @returns `undefined` when the description is an effect.
 */
export function surfacesAgree(observation: Observation): boolean | undefined {
  if (!isDeepStrictEqual(observation.fired, observation.simulatorFired)) {
    return false;
  }
  return observation.renders.type === "effect" ? undefined : isDeepStrictEqual(observation.shown, observation.renders);
}
