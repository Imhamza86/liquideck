/**
 * `@liquideck/testing/next`: the test deck for the v2 model.
 *
 * Start the whole deck headless at a fixed local time with the data each
 * source serves, press controls by where they sit, and read what they show
 * and what fired. A control shows a tree after the deck's style, with its
 * animations as declared (not evaluated), and the text in it, in order.
 *
 * Every action is recorded and none runs. A recorded run stays open, with
 * its expected change laid over the data, until the test fails it
 * (`failRun`), or the source it expects a change of reports again (`serve`,
 * or `emit` for an event source), which settles it as worked. Sources are
 * never fetched: data arrives only when the test serves it, and a source
 * nothing served reads as `undefined`, not stale.
 *
 * The deck runs on the core runtime (`mountDeck` from `@liquideck/core/next`)
 * in its recording mode, so what a test sees is what the deck draws.
 *
 * @packageDocumentation
 */
import { mountDeck, type Action, type Deck, type DialNumber, type EventSource, type MountedDeck, type Node, type Source } from "@liquideck/core/next";

/**
 * A source paired with the data it serves when the deck starts.
 *
 * @typeParam Data - The source's data.
 *
 * @public
 */
export interface Serving<Data> {
  /** The source. */
  readonly source: Source<Data>;
  /** What it serves. */
  readonly data: Data;
}

/**
 * Pair a source with the data it serves when the deck starts.
 *
 * @param source - The source.
 * @param data - Its data, checked against its shape when the deck starts.
 * @returns The pair, for `startDeck`'s `data`.
 *
 * @public
 */
export function serving<Data>(source: Source<Data>, data: NoInfer<Data>): Serving<Data> {
  return { source, data };
}

/**
 * An action the deck performed.
 *
 * @public
 */
export interface Fired {
  /** The action's name, its key in its group. */
  readonly action: string;
  /** Its payload; absent for an action given none. */
  readonly payload?: unknown;
}

/**
 * What a control shows now: its tree after the style, animations as
 * declared (not evaluated), and the text in it, in order.
 *
 * @public
 */
export interface Shown {
  /** The tree, or `null` for a blank control. */
  readonly shows: Node | null;
  /** One string per text element, in document order. */
  readonly texts: readonly string[];
}

/**
 * A key of the page showing, by where it sits. What it shows is read when
 * asked, so one held across presses reads what is there now.
 *
 * @public
 */
export interface TestKey extends Shown {
  /** Press and release before a hold. */
  tap(): Promise<void>;
  /** Press and hold, then release. */
  hold(): Promise<void>;
}

/**
 * A dial and its strip slice.
 *
 * @public
 */
export interface TestDial extends Shown {
  /** Turn it: positive ticks clockwise. */
  turn(ticks: number): Promise<void>;
  /** Press it. */
  press(): Promise<void>;
  /** Press and hold it. */
  hold(): Promise<void>;
  /** A tap on this dial's slice of the strip: the strip layer's while it draws. */
  touch(): Promise<void>;
}

/**
 * The strip.
 *
 * @public
 */
export interface TestStrip {
  /** The strip layer's tree, or `null` while it draws nothing. */
  readonly layer: Node | null;
  /** The text in the layer, in order. */
  readonly texts: readonly string[];
  /** A tap on the strip: the layer's while it draws, else the first dial's touch. */
  tap(): Promise<void>;
}

/**
 * The whole deck, started headless.
 *
 * @public
 */
export interface TestDeck {
  /** The name of the page showing. */
  readonly page: string;
  /** The key at a row and column (from 0) of the page showing. */
  key(row: number, column: number): TestKey;
  /** A dial by number, 1 to 6. */
  dial(number: DialNumber): TestDial;
  /** The strip. */
  readonly strip: TestStrip;
  /** Move the deck clock; expiries happen on the way, on the beat. */
  advance(ms: number): Promise<void>;
  /** Every action performed so far, in order. */
  readonly fired: readonly Fired[];
  /** A source reports data, settling as worked every open run that expects a change to it. */
  serve<Data>(source: Source<Data>, data: NoInfer<Data>): Promise<void>;
  /** A source's refresh fails: it is stale, and keeps its data. */
  fail(source: Source<unknown>, message: string): Promise<void>;
  /** An event source pushes an event (connecting it first if it has not connected). */
  emit<Event>(source: EventSource<Event>, event: NoInfer<Event>): Promise<void>;
  /** An event source's connection drops; it is stale until the next `emit`. */
  disconnect(source: EventSource<unknown>): Promise<void>;
  /** The oldest open run of this action fails; its expected change drops. Rejects when none is open. */
  failRun(action: Pick<Action<unknown>, "actionName">, message: string): Promise<void>;
}

/**
 * How the test deck starts.
 *
 * @public
 */
export interface StartOptions {
  /** Local time, ISO without a zone: `2026-11-02T10:40`. */
  readonly at: string;
  /** The data each source serves from the start. */
  readonly data?: readonly Serving<unknown>[];
}

/** A local date-time as ISO writes it, without a zone. */
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,3})?)?$/;

/**
 * Parse the start time: local, ISO, with no zone.
 *
 * @param at - The time as a test writes it.
 * @returns The moment.
 */
function localTime(at: string): Date {
  const moment = new Date(at);
  if (!LOCAL_TIME.test(at) || Number.isNaN(moment.getTime())) {
    throw new RangeError(`startDeck's "at" is a local time, ISO without a zone, such as "2026-11-02T10:40"; got ${JSON.stringify(at)}.`);
  }
  return moment;
}

function shown(deck: MountedDeck, read: (deck: MountedDeck) => Shown): Shown {
  return {
    get shows() {
      return read(deck).shows;
    },
    get texts() {
      return read(deck).texts;
    },
  };
}

/**
 * Mount the deck headless at a local time, with the data each source serves.
 *
 * @param deck - The deck, from `defineDeck`.
 * @param options - When it starts, and what each source serves.
 * @returns The running test deck. Rejects with the deck's refusals:
 * overlaps, unknown pages, UI state made while drawing, a stateful key
 * placed twice, and data outside a source's shape.
 *
 * @public
 */
export async function startDeck(deck: Deck, options: StartOptions): Promise<TestDeck> {
  const running = mountDeck(deck, { at: localTime(options.at), mode: "record" });
  for (const { source, data } of options.data ?? []) await running.report(source, data);
  return {
    get page() {
      return running.page;
    },
    key: (row, column) => {
      const face = shown(running, (each) => each.key(row, column));
      return Object.assign(Object.create(face) as Shown, {
        tap: () => running.pressKey(row, column, "tap"),
        hold: () => running.pressKey(row, column, "hold"),
      });
    },
    dial: (number) => {
      const face = shown(running, (each) => each.dial(number));
      return Object.assign(Object.create(face) as Shown, {
        turn: (ticks: number) => running.pressDial(number, { turn: ticks }),
        press: () => running.pressDial(number, "press"),
        hold: () => running.pressDial(number, "hold"),
        touch: () => running.pressDial(number, "touch"),
      });
    },
    strip: {
      get layer() {
        return running.layer.shows;
      },
      get texts() {
        return running.layer.texts;
      },
      tap: () => running.tapStrip(1),
    },
    advance: (ms) => running.advance(ms),
    get fired() {
      return running.runs.map((run): Fired => (run.hasPayload ? { action: run.action, payload: run.payload } : { action: run.action }));
    },
    serve: (source, data) => running.report(source, data),
    fail: (source, message) => running.fail(source, message),
    emit: (source, event) => running.emit(source, event),
    disconnect: (source) => running.disconnect(source),
    failRun: (action, message) => running.failRun(action.actionName, message),
  };
}
