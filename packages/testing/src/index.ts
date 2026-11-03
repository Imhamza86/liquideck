/**
 * `@liquideck/testing`: the test deck.
 *
 * Start the whole deck headless at a fixed local time with the data each
 * source serves, press controls by where they sit, and read what they show
 * and what fired. A control shows a tree after the deck's style, with its
 * animations as declared (not evaluated), and the text in it, in order.
 *
 * The test deck drives the same running deck a device does, through the
 * same contract (`mountDeck` from `@liquideck/core`): a tap is the key
 * going down and coming up, a hold the same with the hold threshold passing
 * on the deck clock between, and the device's page flips and replugs are
 * inputs too. What differs is the world the deck is mounted with: here a
 * recording one. Every action is recorded and none runs. A recorded run
 * stays open, with its expected change laid over the data, until the test
 * fails it (`failRun`), or the source it expects a change of reports again
 * (`serve`, or `emit` for an event source), which settles it as worked.
 * Sources are never fetched: data arrives only when the test serves it, and
 * a source nothing served reads as `undefined`, not stale.
 *
 * @packageDocumentation
 */
import {
  HOLD_MS,
  mountDeck,
  type Action,
  type Deck,
  type DialNumber,
  type EventSource,
  type MountedDeck,
  type Node,
  type RunRequest,
  type ShownControl,
  type Source,
  type World,
} from "@liquideck/core";

/**
 * A source paired with the data it serves when the deck starts.
 *
 * @typeParam Data - The source's data.
 *
 * @public
 */
export interface Serving<Data> {
  /** The polled or event source the test serves. */
  readonly source: Source<Data>;
  /** What the source reports when the deck starts, checked against its shape: `startDeck` rejects data outside it. */
  readonly data: Data;
}

/**
 * Pair a source with the data it serves when the deck starts.
 *
 * @param source - The polled or event source the test serves.
 * @param data - What it reports when the deck starts, checked against its
 * shape then.
 * @returns The pair, for `startDeck`'s `data`.
 *
 * @public
 */
export function serving<Data>(source: Source<Data>, data: NoInfer<Data>): Serving<Data> {
  return { source, data };
}

/**
 * An action a press fired; the test deck records it and runs nothing.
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
 * A key of the page showing, by where it sits. What it shows is read when
 * asked, so one held across presses reads what is there now.
 *
 * @public
 */
export interface TestKey extends ShownControl {
  /** Press and release before `HOLD_MS`: the key's `tap`, then its `up`. */
  tap(): Promise<void>;
  /** Press, keep it down for `HOLD_MS` on the deck clock, and release: the key's `hold`, then its `up`. */
  hold(): Promise<void>;
}

/**
 * A dial and its strip slice: what it shows is the dial's own tree, without
 * the strip layer over it.
 *
 * @public
 */
export interface TestDial extends ShownControl {
  /** Turn it by `ticks` detents: positive clockwise. */
  turn(ticks: number): Promise<void>;
  /** Press and release before `HOLD_MS`: the dial's `press`. */
  press(): Promise<void>;
  /** Press, keep it down for `HOLD_MS` on the deck clock, and release: the dial's `hold`. */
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
  /** The device flipped to a page, as a swipe or a profile switch does; the deck shows it. */
  flipTo(page: string): Promise<void>;
  /** The device was replugged: every control shows again, and every source is asked again, which here only the test answers. */
  replug(): Promise<void>;
  /** Every action presses fired so far, in order; none of them ran. */
  readonly fired: readonly Fired[];
  /** A source reports data, settling as worked every open run that expects a change to it. */
  serve<Data>(source: Source<Data>, data: NoInfer<Data>): Promise<void>;
  /** A source's refresh fails: it is stale, and keeps its data. */
  fail(source: Source<unknown>, message: string): Promise<void>;
  /** An event source pushes an event (connecting it first if it has not connected), settling as worked every open run that expects a change to it. */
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
  /** Where the deck clock starts: a local time, ISO without a zone, such as `2026-11-02T10:40`. */
  readonly at: string;
  /**
   * The data each source serves from the start, made with {@link serving}.
   * Left out, no source has data: each reads `undefined`, not stale, until
   * the test serves it.
   */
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

/** A run the recording world holds, open until the test settles it or the deck supersedes it. */
interface RecordedRun {
  readonly request: RunRequest;
  settled: boolean;
  readonly work: () => void;
  readonly fail: (message: string) => void;
}

/** Let what the world answered reach the deck: every settled promise's continuation runs. */
const flush = (): Promise<void> => new Promise((resolve) => { setTimeout(resolve, 0); });

/**
 * The recording world: runs are held for the test to settle, and no fetch
 * or connection ever answers.
 */
function recordingWorld(): { readonly world: World; readonly runs: RecordedRun[] } {
  const runs: RecordedRun[] = [];
  const world: World = {
    perform: (request) =>
      new Promise((resolve, reject) => {
        const run: RecordedRun = {
          request,
          settled: false,
          work: () => {
            run.settled = true;
            resolve(undefined);
          },
          fail: (message) => {
            run.settled = true;
            reject(new Error(message));
          },
        };
        runs.push(run);
      }),
    fetch: () => new Promise(() => undefined),
    connect: () => new Promise(() => undefined),
  };
  return { world, runs };
}

function shown(deck: MountedDeck, read: (deck: MountedDeck) => ShownControl): ShownControl {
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
 * @returns The running test deck. Rejects with a `RangeError` when `at`
 * is not a local ISO time without a zone, and with the deck's refusals:
 * overlaps, unknown pages, UI state made while drawing, a stateful key
 * placed twice, and data outside a source's shape.
 *
 * @public
 */
export function startDeck(deck: Deck, options: StartOptions): Promise<TestDeck> {
  try {
    return Promise.resolve(start(deck, options));
  } catch (error: unknown) {
    return Promise.reject(error instanceof Error ? error : new Error(String(error)));
  }
}

/** Mount the deck and build its test face; the refusals throw from here. */
function start(deck: Deck, options: StartOptions): TestDeck {
  const recording = recordingWorld();
  const running = mountDeck(deck, { at: localTime(options.at), world: recording.world, log: () => undefined });
  for (const { source, data } of options.data ?? []) running.report(source, data);

  /** A run the test may still settle: not settled, and not aborted by the deck (superseded, or the deck stopped). */
  const open = () => recording.runs.filter((run) => !run.settled && !run.request.context.signal.aborted);

  /** Settle as worked every open run that expects a change to a source, and let that reach the deck before its report does. */
  const settleExpecting = async (source: Source<unknown>) => {
    const expecting = open().filter((run) => run.request.expects.includes(source));
    for (const run of expecting) run.work();
    if (expecting.length > 0) await flush();
  };

  const act = (input: () => void) => {
    input();
    return flush();
  };

  const holdFor = () => {
    running.advanceTo(new Date(running.clock.getTime() + HOLD_MS));
  };

  return {
    get page() {
      return running.page;
    },
    key: (row, column) => {
      const face = shown(running, (each) => each.key(row, column));
      return Object.assign(Object.create(face) as ShownControl, {
        tap: () =>
          act(() => {
            running.keyDown(row, column);
            running.keyUp(row, column);
          }),
        hold: () =>
          act(() => {
            running.keyDown(row, column);
            holdFor();
            running.keyUp(row, column);
          }),
      });
    },
    dial: (number) => {
      const face = shown(running, (each) => each.dial(number));
      return Object.assign(Object.create(face) as ShownControl, {
        turn: (ticks: number) => act(() => { running.dialTurn(number, ticks); }),
        press: () =>
          act(() => {
            running.dialDown(number);
            running.dialUp(number);
          }),
        hold: () =>
          act(() => {
            running.dialDown(number);
            holdFor();
            running.dialUp(number);
          }),
        touch: () => act(() => { running.touch(number); }),
      });
    },
    strip: {
      get layer() {
        return running.stripLayer.shows;
      },
      get texts() {
        return running.stripLayer.texts;
      },
      tap: () => act(() => { running.touch(1); }),
    },
    advance: (ms) => act(() => { running.advanceTo(new Date(running.clock.getTime() + ms)); }),
    flipTo: (page) => act(() => { running.pageShown(page); }),
    replug: () => act(() => { running.replugged(); }),
    get fired() {
      return recording.runs.map(({ request }): Fired => (request.hasPayload ? { action: request.action, payload: request.payload } : { action: request.action }));
    },
    serve: async (source, data) => {
      await settleExpecting(source);
      running.report(source, data);
    },
    fail: (source, message) => act(() => { running.fail(source, message); }),
    emit: async (source, event) => {
      await settleExpecting(source);
      running.emit(source, event);
    },
    disconnect: (source) => act(() => { running.disconnect(source); }),
    failRun: async (action, message) => {
      const run = open().find((each) => each.request.action === action.actionName);
      if (run === undefined) throw new Error(`No run of ${action.actionName} is open to fail.`);
      run.fail(message);
      await flush();
    },
  };
}
