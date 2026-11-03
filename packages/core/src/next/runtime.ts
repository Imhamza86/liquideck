/**
 * The v2 runtime: one running deck, headless.
 *
 * `mountDeck` checks a deck (placements, pages, the refusals that can be
 * decided before anything runs), draws its first frame, and returns a
 * running deck that a surface drives: the test deck, and later the plugin.
 * The surface moves the deck clock with `advance`, reads what each control
 * shows, presses controls by where they sit, and hands in what the world
 * reports.
 *
 * What the running deck holds, and nothing else does:
 *
 * - **The clock.** One `now` for the whole deck, read on the beat. Expiries,
 *   `after`s, polls and reconnections happen on the way when the clock is
 *   advanced.
 * - **Data.** What each source last reported, whether it is stale, and the
 *   expected changes laid over it. An expected change lasts from the press
 *   until the first report *fetched after* its run finished, and is dropped
 *   at once if the run fails or is superseded in an exclusive group.
 * - **UI state.** One value per state definition (each definition belongs
 *   to the deck or to one showing of a container), with its lifetime:
 *   until changed, until it expires, until its `clearedBy` source reports
 *   data, or until its container closes.
 * - **Runs.** Every action performed, in order, and whether it is open,
 *   worked, failed or was superseded.
 *
 * Two modes. In `live` mode, runs are performed and sources are fetched
 * and connected, with secrets read from the surface's store. In `record`
 * mode, which the test deck uses, nothing reaches the world: a run is only
 * recorded and stays open until the surface settles or fails it, and data
 * arrives only when the surface hands it in.
 *
 * Reading is tracked. Each control's `read` (and the style's `look`)
 * records what it touched: the clock, the page, each source's data, each
 * state. A control is drawn again only when one of those changed, or on a
 * new beat if it read the clock.
 */
import type { SecretStore } from "../source.js";
import { createSource, type Source as TodaySource } from "../source.js";
import { doTarget, type ActionTarget, type DoTarget } from "./actions.js";
import { beatAtOrAfter, snapToBeat } from "./clock.js";
import { controlSpec, type ContainerSpec, type Dial, type DialSpec, type Key, type KeySpec, type Press, type StripLayerSpec } from "./controls.js";
import type { Style } from "./draw/style.js";
import { textsOf } from "./draw/texts.js";
import type { Node } from "./draw/tree.js";
import { DEVICE, deckSpec, pagePlacements, placementsOf, type Deck, type DeckSpec, type DialNumber } from "./layout.js";
import { shapeViolations } from "./shape.js";
import { patchInternals, sourceInternals, type EventInternals } from "./source.js";
import { inPhase, stateDefinition, type ContentScope, type Phase, type StateDefinition } from "./state.js";
import type { Do, Effects, Reading, Source, StateRef, View } from "./types.js";

/**
 * How a deck is mounted.
 *
 * @public
 */
export interface MountOptions {
  /** The deck clock when the deck mounts. */
  readonly at: Date;
  /**
   * `live` performs runs and fetches and connects sources; `record`, for
   * tests, records runs without performing them and takes data only from
   * the surface.
   */
  readonly mode: "live" | "record";
  /** Where the secrets of sources and action groups are read in `live` mode. Defaults to a store that holds nothing. */
  readonly secretStore?: SecretStore;
  /** Where the deck logs a failed run or refresh. Defaults to the console's error stream. */
  readonly log?: (line: string) => void;
}

/**
 * One action run, as the running deck records it.
 *
 * @public
 */
export interface RunRecord {
  /** The action's name. */
  readonly action: string;
  /** Whether the action was given a payload. */
  readonly hasPayload: boolean;
  /** The payload, when it was given one. */
  readonly payload: unknown;
  /** `open` while running (or, recorded, until settled); then `worked`, `failed` or `superseded`. */
  readonly status: "open" | "worked" | "failed" | "superseded";
  /** Why it failed, for a failed run. */
  readonly failure: string | undefined;
}

/**
 * What a control shows now.
 *
 * @public
 */
export interface ShownControl {
  /** Its tree after the style, with animations as declared; `null` is blank. */
  readonly shows: Node | null;
  /** The text in it, in order. */
  readonly texts: readonly string[];
}

/**
 * A running deck, as a surface drives it.
 *
 * @public
 */
export interface MountedDeck {
  /** The deck clock, exactly (not snapped). */
  readonly clock: Date;
  /** The name of the page showing. */
  readonly page: string;
  /** What the key at a row and column of the page showing shows. */
  key(row: number, column: number): ShownControl;
  /** What a dial's strip slice shows. */
  dial(number: DialNumber): ShownControl;
  /** What the strip layer draws, or `null` while it draws nothing. */
  readonly layer: ShownControl;
  /**
   * Press the key at a row and column of the page showing: down, then the
   * tap or hold, then up.
   */
  pressKey(row: number, column: number, how: "tap" | "hold"): Promise<void>;
  /** Press, hold or touch a dial, or turn it by ticks. */
  pressDial(number: DialNumber, how: "press" | "hold" | "touch" | { readonly turn: number }): Promise<void>;
  /** A tap on the strip: the layer's while it draws, else the given dial's touch. */
  tapStrip(dial: DialNumber): Promise<void>;
  /** Move the deck clock, performing on the way what falls due, on the beat. */
  advance(ms: number): Promise<void>;
  /** Every action run so far, in order. */
  readonly runs: readonly RunRecord[];
  /** A source reports data; in `record` mode the source's open runs are settled as worked first. */
  report<Data>(source: Source<Data>, data: Data): Promise<void>;
  /** A source's refresh failed: it is stale, and keeps its data. */
  fail(source: Source<unknown>, message: string): Promise<void>;
  /** An event source receives an event, connecting it first if it has not connected. */
  emit(source: Source<unknown>, event: unknown): Promise<void>;
  /** An event source's connection drops; it is stale until it connects or receives again. */
  disconnect(source: Source<unknown>): Promise<void>;
  /** The oldest open run of an action fails, and its expected change drops. */
  failRun(action: string, message: string): Promise<void>;
  /** Stop: abort every open run and close every connection. */
  stop(): void;
}

// ================================================================ internals

/** What a read touched, with the versions it saw. */
interface Deps {
  now: boolean;
  page: boolean;
  readonly sources: Map<Source<unknown>, number>;
  readonly states: Map<StateDefinition, number>;
}

const newDeps = (): Deps => ({ now: false, page: false, sources: new Map(), states: new Map() });

/** What the deck last heard from one source. */
interface SourceState {
  readonly source: Source<unknown>;
  value: unknown;
  stale: boolean;
  version: number;
  /** For an event source: the next event's number. */
  seq: number;
  /** For an event source: whether a connection was ever made. */
  everConnected: boolean;
  /** In live mode, the mounted client for a polled source. */
  client: TodaySource<unknown> | undefined;
  nextPollAt: number | undefined;
  polling: boolean;
  /** In live mode, an event source's connection. */
  connection: AbortController | undefined;
  nextConnectAt: number | undefined;
  backoffMs: number;
}

/** One run as the deck holds it. */
interface Run {
  readonly target: ActionTarget;
  readonly record: { -readonly [Field in keyof RunRecord]: RunRecord[Field] };
  readonly overlays: Overlay[];
  /** Where its finishing falls in the deck's order of events, for a run that worked. */
  finishedAt: number | undefined;
  readonly controller: AbortController;
}

/** One expected change laid over a source's data. */
interface Overlay {
  readonly run: Run;
  readonly source: Source<unknown>;
  readonly change: (data: unknown) => unknown;
}

/** One state's value in this deck. */
interface StateEntry {
  value: unknown;
  expiresAt: number | undefined;
}

/** A timer on the deck clock, for `after`. */
interface Timer {
  readonly at: number;
  readonly resolve: () => void;
  readonly reject: (reason: unknown) => void;
}

/** A container placed on a page, and its showing. */
interface ContainerInstance {
  readonly page: string;
  readonly row: number;
  readonly column: number;
  readonly spec: ContainerSpec<string | number>;
  item: string | number | undefined;
  scope: ContentScope | undefined;
  content: readonly Key[] | ((view: View) => readonly Key[]) | undefined;
  /** Whether `shows` read the clock the last time it ran, so it must run each beat. */
  readsNow: boolean;
}

/** A cached drawing of one control. */
interface Drawing {
  readonly deps: Deps;
  readonly beat: number;
  readonly page: string;
  readonly tree: Node | null;
  readonly role: string | undefined;
}

/** What is placed at one cell of a page. */
interface Cell {
  readonly key: Key | undefined;
  readonly containers: readonly ContainerInstance[];
}

const PRESS_REFUSAL = (first: string, second: string) =>
  `The key at ${first} is also at ${second}, and its presses change UI state, which the two would share. Call its factory once for each place, or make the state outside and pass it to each.`;

/** The store a deck mounted without one reads: nothing is ever stored in it. */
const NO_SECRETS: SecretStore = {
  read: () => Promise.resolve(undefined),
  howToStore: () => "This deck was mounted with no secret store, so nothing can hand it one.",
};

/** Whether effects are a list rather than one `Do`. */
const isList = (effects: Do | readonly Do[]): effects is readonly Do[] => Array.isArray(effects);

/**
 * A press's effects as a list. Besides `undefined`, the nothing a condition
 * yields (`session && focusSession(id)`) is no effect too.
 */
const effectsOf = (effects: Effects | false | null | "" | 0): readonly Do[] =>
  effects === undefined || effects === false || effects === null || effects === "" || effects === 0 ? [] : isList(effects) ? effects : [effects];

/** An abort's reason as the error `after` rejects with. */
const abortError = (signal: AbortSignal) => (signal.reason instanceof Error ? signal.reason : new Error("The run was aborted."));

const isMessage = (effect: Do) => doTarget(effect).kind === "message";

/** Every `Do` a press holds when it is a value, not a function. */
const valueEffects = (press: Press<unknown>): readonly Do[] => (typeof press === "function" ? [] : effectsOf(press));

/**
 * Mount a deck: check it, draw its first frame, and start it.
 *
 * @param deck - The deck, from `defineDeck`.
 * @param options - When the clock starts, the mode, the secret store and the log.
 * @returns The running deck.
 * @throws Error with the deck's refusals: placements off the grid or
 * overlapping (but a container over keys), two pages with one name, a page
 * that `start` or a press value names but no page has, a stateful key placed
 * twice whose presses are values, and UI state made while the first frame
 * draws.
 *
 * @public
 */
export function mountDeck(deck: Deck, options: MountOptions): MountedDeck {
  return new Running(deckSpec(deck), options).mounted;
}

class Running {
  readonly mounted: MountedDeck;
  private clock: number;
  private page: string;
  private readonly spec: DeckSpec;
  private readonly live: boolean;
  private readonly store: SecretStore;
  private readonly log: (line: string) => void;
  private readonly pageNames: ReadonlySet<string>;
  private readonly cells = new Map<string, Map<string, Cell>>();
  private readonly containers = new Map<string, readonly ContainerInstance[]>();
  /** Where each placed key sits, as `page row,column`, in page order. */
  private readonly places = new Map<Key, string[]>();
  private readonly sourceStates = new Map<Source<unknown>, SourceState>();
  private readonly values = new Map<StateDefinition, StateEntry>();
  private readonly stateVersions = new Map<StateDefinition, number>();
  private readonly openScopes = new Set<ContentScope>();
  private readonly runs: Run[] = [];
  private readonly timers = new Set<Timer>();
  private readonly drawings = new Map<string, Drawing>();
  private look: { readonly deps: Deps; readonly beat: number; readonly page: string; readonly value: unknown } | undefined;
  private lookVersion = 0;
  /**
   * The deck's order of events: a run finishing and a fetch starting each
   * take the next number, so "fetched after the run finished" is decided by
   * order, not by the clock, which two events at one moment share.
   */
  private order = 0;
  private stopped = false;

  constructor(spec: DeckSpec, options: MountOptions) {
    this.spec = spec;
    this.clock = options.at.getTime();
    this.live = options.mode === "live";
    this.store = options.secretStore ?? NO_SECRETS;
    this.log = options.log ?? ((line) => { console.error(line); });
    this.pageNames = this.checkPages();
    const startPage = spec.start === undefined ? spec.pages[0]?.name : spec.start(new Date(this.beat()));
    if (startPage === undefined) throw new Error("A deck needs at least one page.");
    this.refuseUnknownPage(startPage, "The deck's start");
    this.page = startPage;
    this.checkValuePresses();
    this.mounted = this.face();
    this.drawEverything();
    this.fireDue();
  }

  // ------------------------------------------------------------ checks

  /** Place every control, refusing what the grid and the pages forbid. */
  private checkPages(): ReadonlySet<string> {
    const names = new Set<string>();
    for (const page of this.spec.pages) {
      if (names.has(page.name)) throw new Error(`Two pages are named ${JSON.stringify(page.name)}. Give each page its own name.`);
      names.add(page.name);
      const cells = new Map<string, { key: Key | undefined; containers: ContainerInstance[] }>();
      const instances: ContainerInstance[] = [];
      const cellAt = (row: number, column: number) => {
        const id = `${String(row)},${String(column)}`;
        let cell = cells.get(id);
        if (cell === undefined) {
          cell = { key: undefined, containers: [] };
          cells.set(id, cell);
        }
        return cell;
      };
      for (const placement of pagePlacements(page)) {
        for (const { row, column, control } of placementsOf(placement)) {
          const where = `${page.name} ${String(row)},${String(column)}`;
          const kind = controlSpec(control);
          const rows = kind.kind === "container" ? kind.spec.area.rows : 1;
          const columnsWide = kind.kind === "container" ? kind.spec.area.columns : 1;
          if (!Number.isInteger(row) || !Number.isInteger(column) || row < 0 || column < 0 || row + rows > DEVICE.keys.rows || column + columnsWide > DEVICE.keys.columns) {
            throw new Error(
              `The ${kind.kind} at ${where} does not fit on the deck, which has ${String(DEVICE.keys.rows)} rows and ${String(DEVICE.keys.columns)} columns of keys, numbered from 0.`,
            );
          }
          if (kind.kind === "key") {
            const cell = cellAt(row, column);
            if (cell.key !== undefined) throw new Error(`Two keys are placed at ${where}. Place one key at each place; a container may cover keys.`);
            cell.key = control as Key;
            const placesOfKey = this.places.get(control as Key) ?? [];
            placesOfKey.push(where);
            this.places.set(control as Key, placesOfKey);
          } else if (kind.kind === "container") {
            const instance: ContainerInstance = { page: page.name, row, column, spec: kind.spec, item: undefined, scope: undefined, content: undefined, readsNow: false };
            for (let down = 0; down < rows; down += 1) {
              for (let across = 0; across < columnsWide; across += 1) {
                const cell = cellAt(row + down, column + across);
                const other = cell.containers[0];
                if (other !== undefined) {
                  throw new Error(`The container at ${where} overlaps the container at ${page.name} ${String(other.row)},${String(other.column)}. Containers may cover keys, not each other.`);
                }
                cell.containers.push(instance);
              }
            }
            instances.push(instance);
          } else {
            throw new Error(`Only keys and containers are placed on a page; the ${kind.kind} at ${where} belongs in defineDeck.`);
          }
        }
      }
      this.cells.set(page.name, cells);
      this.containers.set(page.name, instances);
    }
    return names;
  }

  private refuseUnknownPage(name: string, who: string): void {
    if (!this.pageNames.has(name)) {
      throw new Error(`${who} shows the page ${JSON.stringify(name)}, but no page has that name. The pages are ${[...this.pageNames].map((each) => JSON.stringify(each)).join(", ")}.`);
    }
  }

  /** What can be decided before anything runs: a value press naming an unknown page, and a stateful key placed twice. */
  private checkValuePresses(): void {
    const check = (presses: readonly (Press<unknown> | undefined)[], who: string) => {
      for (const press of presses) {
        if (press === undefined) continue;
        for (const effect of valueEffects(press)) {
          const target = doTarget(effect);
          if (target.kind === "page") this.refuseUnknownPage(target.page, who);
        }
      }
    };
    for (const [placed, where] of this.places) {
      const { spec } = controlSpec(placed);
      const presses = [spec.tap, spec.hold, spec.down, spec.up];
      check(presses, `The key at ${where[0] ?? ""}`);
      const [first, second] = where;
      if (first !== undefined && second !== undefined && presses.some((press) => press !== undefined && valueEffects(press).some(isMessage))) {
        throw new Error(PRESS_REFUSAL(first, second));
      }
    }
    for (const [number, dialControl] of Object.entries(this.spec.dials ?? {})) {
      const { spec } = controlSpec(dialControl);
      check([spec.press, spec.hold, spec.touch], `Dial ${number}`);
    }
    if (this.spec.strip !== undefined) check([controlSpec(this.spec.strip).spec.tap], "The strip layer");
  }

  // ------------------------------------------------------------ the clock

  /** The deck clock on the beat: the beat at or after the exact clock. */
  private beat(): number {
    return beatAtOrAfter(this.clock);
  }

  /** The earliest moment after the exact clock at which something falls due, if any. */
  private nextDue(): number | undefined {
    let next: number | undefined;
    const consider = (at: number | undefined) => {
      if (at !== undefined && at > this.clock && (next === undefined || at < next)) next = at;
    };
    for (const entry of this.values.values()) consider(entry.expiresAt);
    for (const timer of this.timers) consider(timer.at);
    for (const state of this.sourceStates.values()) {
      consider(state.nextPollAt);
      consider(state.nextConnectAt);
    }
    if ((this.containers.get(this.page) ?? []).some((instance) => instance.readsNow)) consider(beatAtOrAfter(this.clock + 1));
    return next;
  }

  /** Perform what is due at the clock: expiries, timers, polls and connections. */
  private fireDue(): void {
    for (const [definition, entry] of this.values) {
      if (entry.expiresAt !== undefined && entry.expiresAt <= this.clock) this.resetState(definition);
    }
    for (const timer of [...this.timers]) {
      if (timer.at <= this.clock) {
        this.timers.delete(timer);
        timer.resolve();
      }
    }
    if (this.live) {
      for (const state of this.sourceStates.values()) {
        if (state.nextPollAt !== undefined && state.nextPollAt <= this.clock) this.poll(state);
        if (state.nextConnectAt !== undefined && state.nextConnectAt <= this.clock) this.connect(state);
      }
    }
    this.resolveContainers();
  }

  private async advance(ms: number): Promise<void> {
    if (!(ms >= 0)) throw new RangeError(`advance takes a number of ms that is not negative; got ${String(ms)}.`);
    const target = this.clock + ms;
    // What happened since the last step (a fetch answering, a connection ending) is seen at the moment it happened, before the clock moves.
    await this.settle();
    for (;;) {
      const next = this.nextDue();
      if (next === undefined || next > target) break;
      this.clock = next;
      this.fireDue();
      await this.settle();
    }
    this.clock = target;
    this.fireDue();
    await this.settle();
  }

  /** Let the work the deck started (fetches, runs, their continuations) take its next steps. */
  private async settle(): Promise<void> {
    if (!this.live) return;
    for (let turn = 0; turn < 4; turn += 1) {
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  // ------------------------------------------------------------ the view

  /**
   * A view of the deck now. Given `deps`, it records what it touched: the
   * clock and the page through their getters, so only a read marks them.
   */
  private view(deps: Deps | undefined): View {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the view's getters read the running deck
    const self = this;
    return {
      get now() {
        if (deps !== undefined) deps.now = true;
        return new Date(self.beat());
      },
      get page() {
        if (deps !== undefined) deps.page = true;
        return self.page;
      },
      data<Data>(source: Source<Data>): Reading<Data> {
        const state = self.sourceState(source);
        deps?.sources.set(source, state.version);
        return self.reading(state) as Reading<Data>;
      },
      get<S>(ref: StateRef<S>): S {
        const definition = stateDefinition(ref);
        deps?.states.set(definition, self.stateVersions.get(definition) ?? 0);
        return self.valueOf(definition) as S;
      },
    };
  }

  private reading(state: SourceState): Reading<unknown> {
    const overlays = this.runs.flatMap((run) => run.overlays.filter((overlay) => overlay.source === state.source));
    let value = state.value;
    if (value !== undefined) for (const overlay of overlays) value = overlay.change(value);
    return { value, stale: state.stale, pending: overlays.length > 0 };
  }

  private sourceState(source: Source<unknown>): SourceState {
    let state = this.sourceStates.get(source);
    if (state === undefined) {
      const internals = sourceInternals(source);
      state = {
        source,
        value: undefined,
        stale: false,
        version: 0,
        seq: 1,
        everConnected: false,
        client: undefined,
        nextPollAt: undefined,
        polling: false,
        connection: undefined,
        nextConnectAt: undefined,
        backoffMs: 1_000,
      };
      this.sourceStates.set(source, state);
      if (this.live && !this.stopped) {
        if (internals.kind === "polled") {
          state.client = createSource(internals.definition, { secretStore: this.store, log: (entry) => { if (entry.event.type === "failure") this.log(`${entry.source}: ${entry.event.message}`); } });
          state.nextPollAt = this.clock;
        } else {
          state.nextConnectAt = this.clock;
        }
      }
    }
    return state;
  }

  private nextInOrder(): number {
    this.order += 1;
    return this.order;
  }

  private bumpSource(state: SourceState): void {
    state.version += 1;
  }

  // ------------------------------------------------------------ UI state

  private valueOf(definition: StateDefinition): unknown {
    if (definition.scope !== undefined && !this.openScopes.has(definition.scope)) return definition.initial;
    const entry = this.values.get(definition);
    return entry === undefined ? definition.initial : entry.value;
  }

  private bumpState(definition: StateDefinition): void {
    this.stateVersions.set(definition, (this.stateVersions.get(definition) ?? 0) + 1);
  }

  private resetState(definition: StateDefinition): void {
    if (this.values.delete(definition)) this.bumpState(definition);
  }

  private sendMessage(definition: StateDefinition, handler: string, effect: Do): void {
    // A message for a container showing that has closed has no owner left to change.
    if (definition.scope !== undefined && !this.openScopes.has(definition.scope)) return;
    const handle = definition.on[handler];
    if (handle === undefined) throw new Error(`${definition.name} has no message ${JSON.stringify(handler)}.`);
    const now = new Date(this.beat());
    const value = handle(this.valueOf(definition), { now, payload: effect.payload });
    const ends = definition.expires?.(value);
    const expiresAt = ends === undefined ? undefined : snapToBeat(ends).getTime();
    if (expiresAt !== undefined && expiresAt <= this.clock) this.values.delete(definition);
    else this.values.set(definition, { value, expiresAt });
    this.bumpState(definition);
  }

  // ------------------------------------------------------------ data from the world

  /**
   * A report of data: drop the expected changes of runs that finished before
   * this report's fetch started, then take the data.
   *
   * @param fetchedFrom - Where the fetch's start falls in the deck's order of events.
   */
  private takeReport(state: SourceState, value: unknown, fetchedFrom: number): void {
    for (const run of this.runs) {
      if (run.finishedAt !== undefined && run.finishedAt <= fetchedFrom) this.dropOverlays(run, state.source);
    }
    state.value = value;
    state.stale = false;
    this.bumpSource(state);
    for (const definition of [...this.values.keys()]) {
      if (definition.clearedBy === state.source) this.resetState(definition);
    }
  }

  private dropOverlays(run: Run, source?: Source<unknown>): void {
    for (let index = run.overlays.length - 1; index >= 0; index -= 1) {
      const overlay = run.overlays[index];
      if (overlay !== undefined && (source === undefined || overlay.source === source)) {
        run.overlays.splice(index, 1);
        this.bumpSource(this.sourceState(overlay.source));
      }
    }
  }

  private checkData(source: Source<unknown>, data: unknown): void {
    const internals = sourceInternals(source);
    const violations = internals.kind === "event" ? [] : shapeViolations(source.shape, data);
    if (violations.length > 0) throw new TypeError(`${source.name} was given data outside its shape: ${violations.join("; ")}`);
  }

  private async report(source: Source<unknown>, data: unknown): Promise<void> {
    this.checkData(source, data);
    const state = this.sourceState(source);
    if (!this.live) this.settleRecordedRuns(source);
    this.takeReport(state, data, this.nextInOrder());
    this.resolveContainers();
    await this.settle();
  }

  /** In record mode, a report settles every open run that expects a change to this source as worked. */
  private settleRecordedRuns(source: Source<unknown>): void {
    for (const run of this.runs) {
      if (run.record.status === "open" && run.overlays.some((overlay) => overlay.source === source)) this.finishRun(run);
    }
  }

  private async fail(source: Source<unknown>, message: string): Promise<void> {
    const state = this.sourceState(source);
    state.stale = true;
    this.bumpSource(state);
    this.log(`${source.name}: ${message}`);
    this.resolveContainers();
    await this.settle();
  }

  private receive(state: SourceState, event: unknown): void {
    const internals = sourceInternals(state.source) as EventInternals;
    const violations = shapeViolations(state.source.shape, event);
    if (violations.length > 0) {
      this.log(`${state.source.name}: an event outside its shape was dropped: ${violations.join("; ")}`);
      return;
    }
    const stamped = { ...(event as object), at: new Date(this.beat()), seq: state.seq };
    state.seq += 1;
    const kept = [...((state.value as readonly unknown[] | undefined) ?? []), stamped].slice(-internals.keep);
    this.takeReport(state, kept, this.nextInOrder());
  }

  private markConnected(state: SourceState): void {
    if (!state.everConnected) {
      state.everConnected = true;
      state.value = [];
    }
    state.stale = false;
    this.bumpSource(state);
  }

  private async emit(source: Source<unknown>, event: unknown): Promise<void> {
    if (sourceInternals(source).kind !== "event") throw new TypeError(`${source.name} is a polled source; emit is for an event source. Use serve for a polled source.`);
    const state = this.sourceState(source);
    this.markConnected(state);
    if (!this.live) this.settleRecordedRuns(source);
    this.receive(state, event);
    this.resolveContainers();
    await this.settle();
  }

  private async disconnect(source: Source<unknown>): Promise<void> {
    if (sourceInternals(source).kind !== "event") throw new TypeError(`${source.name} is a polled source; only an event source connects.`);
    const state = this.sourceState(source);
    state.connection?.abort();
    state.stale = true;
    this.bumpSource(state);
    this.resolveContainers();
    await this.settle();
  }

  /** In live mode: fetch a polled source once, on its cadence, remembering when the fetch started. */
  private poll(state: SourceState): void {
    const client = state.client;
    if (client === undefined) return;
    state.nextPollAt = this.clock + client.cadenceMs;
    if (state.polling) return;
    state.polling = true;
    const startedAt = this.nextInOrder();
    void client.refresh().then((event) => {
      state.polling = false;
      if (this.stopped) return;
      if (event.type === "data") this.takeReport(state, event.data, startedAt);
      else {
        state.stale = true;
        this.bumpSource(state);
      }
      this.resolveContainers();
    });
  }

  /** In live mode: connect an event source, and connect again when the connection ends or fails. */
  private connect(state: SourceState): void {
    state.nextConnectAt = undefined;
    const internals = sourceInternals(state.source) as EventInternals;
    const controller = new AbortController();
    state.connection = controller;
    const again = (failed: boolean, why?: string) => {
      if (this.stopped || state.connection !== controller) return;
      state.connection = undefined;
      state.stale = true;
      this.bumpSource(state);
      if (why !== undefined) this.log(`${state.source.name}: ${why}`);
      state.nextConnectAt = this.clock + state.backoffMs;
      state.backoffMs = failed ? Math.min(60_000, state.backoffMs * 2) : 1_000;
      this.resolveContainers();
    };
    void this.secretsFor(internals.secrets, state.source.name)
      .then(async (secrets) => {
        this.markConnected(state);
        await internals.connect({
          emit: (event) => {
            if (state.connection === controller && !controller.signal.aborted) {
              state.backoffMs = 1_000;
              this.receive(state, event);
              this.resolveContainers();
            }
          },
          signal: controller.signal,
          secrets,
        });
      })
      .then(
        () => { again(false); },
        (error: unknown) => { again(true, error instanceof Error ? error.message : String(error)); },
      );
  }

  private async secretsFor(names: readonly string[], who: string): Promise<Readonly<Record<string, string>>> {
    const secrets: Record<string, string> = {};
    for (const name of names) {
      const value = await this.store.read(name);
      if (value === undefined || value === "") {
        throw new Error(`${who} needs the secret ${JSON.stringify(name)}, which is not stored. ${this.store.howToStore(name)}`);
      }
      secrets[name] = value;
    }
    return secrets;
  }

  // ------------------------------------------------------------ runs

  private startRun(target: ActionTarget, effect: Do): void {
    const hasPayload = "payload" in effect;
    if (target.group.exclusive) {
      for (const run of this.runs) {
        if (run.target.group === target.group && run.record.status === "open") this.supersede(run);
      }
    }
    const run: Run = {
      target,
      record: { action: target.name, hasPayload, payload: effect.payload, status: "open", failure: undefined },
      overlays: [],
      finishedAt: undefined,
      controller: new AbortController(),
    };
    for (const patch of effectsOfPatches(target.expect?.(effect.payload))) {
      const { source, change } = patchInternals(patch);
      run.overlays.push({ run, source, change });
      this.bumpSource(this.sourceState(source));
    }
    this.runs.push(run);
    if (this.live) this.perform(run);
  }

  private supersede(run: Run): void {
    run.record.status = "superseded";
    run.controller.abort(new Error(`${run.record.action} was superseded by another run of its group.`));
    this.dropOverlays(run);
  }

  private finishRun(run: Run): void {
    run.record.status = "worked";
    run.finishedAt = this.nextInOrder();
  }

  private failRunWith(run: Run, message: string): void {
    run.record.status = "failed";
    run.record.failure = message;
    this.dropOverlays(run);
  }

  private async failRun(action: string, message: string): Promise<void> {
    const run = this.runs.find((each) => each.record.action === action && each.record.status === "open");
    if (run === undefined) throw new Error(`No run of ${action} is open to fail. Runs so far: ${this.runs.map((each) => `${each.record.action} (${each.record.status})`).join(", ") || "none"}.`);
    this.failRunWith(run, message);
    this.resolveContainers();
    await this.settle();
  }

  /** In live mode: perform a run with its context, then what it resolves to. */
  private perform(run: Run): void {
    const { signal } = run.controller;
    const after = (ms: number, options?: { readonly exact?: boolean }) =>
      new Promise<void>((resolve, reject) => {
        if (signal.aborted) {
          reject(abortError(signal));
          return;
        }
        const at = options?.exact === true ? this.clock + ms : beatAtOrAfter(this.clock + ms);
        const timer: Timer = { at, resolve, reject };
        this.timers.add(timer);
        signal.addEventListener("abort", () => {
          this.timers.delete(timer);
          reject(abortError(signal));
        }, { once: true });
      });
    const now = new Date(this.beat());
    void this.secretsFor(run.target.group.secrets, run.target.name)
      .then((secrets) => run.target.run(run.record.payload, { secrets, now, signal, after }))
      .then(
        (next) => {
          if (run.record.status !== "open") return;
          this.finishRun(run);
          for (const effect of effectsOf(next ?? undefined)) this.performEffect(effect);
          this.resolveContainers();
        },
        (error: unknown) => {
          if (run.record.status !== "open") return;
          const message = error instanceof Error ? error.message : String(error);
          this.log(`${run.record.action} failed: ${message}`);
          this.failRunWith(run, message);
          this.resolveContainers();
        },
      );
  }

  // ------------------------------------------------------------ performing

  /** Perform one `Do`: start a run, send a message, or show a page. */
  private performEffect(effect: Do): void {
    const target: DoTarget = doTarget(effect);
    if (target.kind === "action") this.startRun(target, effect);
    else if (target.kind === "message") this.sendMessage(target.state as StateDefinition, target.handler, effect);
    else {
      this.refuseUnknownPage(target.page, "A press");
      if (this.page !== target.page) {
        this.page = target.page;
      }
    }
  }

  /** Perform a press's effects in order, refusing first a stateful key placed twice. */
  private performPress(effects: readonly Do[], presser: Key | undefined): void {
    if (presser !== undefined) {
      const [first, second] = this.places.get(presser) ?? [];
      if (first !== undefined && second !== undefined && effects.some(isMessage)) throw new Error(PRESS_REFUSAL(first, second));
    }
    for (const effect of effects) this.performEffect(effect);
    this.resolveContainers();
  }

  /** Evaluate a press of a control, in the pressing phase. */
  private pressEffects<It>(read: ((view: View) => It) | undefined, press: Press<It> | undefined, what: string): readonly Do[] {
    if (press === undefined) return [];
    const phase: Phase = { kind: "pressing", what };
    return inPhase(phase, () => {
      const view = this.view(undefined);
      const it = read === undefined ? (undefined as It) : read(view);
      return effectsOf(typeof press === "function" ? press(it, view) : press);
    });
  }

  // ------------------------------------------------------------ containers

  /** Open, close or re-key every container on the page showing. */
  private resolveContainers(): void {
    for (const instance of this.containers.get(this.page) ?? []) this.resolveContainer(instance);
  }

  private resolveContainer(instance: ContainerInstance): void {
    const deps = newDeps();
    const where = `the container at ${instance.page} ${String(instance.row)},${String(instance.column)}`;
    const item = inPhase({ kind: "drawing", what: where }, () => instance.spec.shows(this.view(deps)));
    instance.readsNow = deps.now;
    if (item === instance.item) return;
    if (instance.scope !== undefined) {
      this.openScopes.delete(instance.scope);
      for (const definition of instance.scope.made) this.resetState(definition);
    }
    instance.item = item;
    instance.scope = undefined;
    instance.content = undefined;
    if (item === undefined) return;
    const scope: ContentScope = { made: [] };
    instance.scope = scope;
    this.openScopes.add(scope);
    instance.content = inPhase({ kind: "content", scope }, () => instance.spec.content(item));
  }

  /** The keys a showing container lays over its area, in reading order. */
  private containerKeys(instance: ContainerInstance): readonly Key[] {
    const content = instance.content;
    if (content === undefined) return [];
    if (typeof content !== "function") return content;
    const where = `the container at ${instance.page} ${String(instance.row)},${String(instance.column)}`;
    return inPhase({ kind: "drawing", what: where }, () => content(this.view(undefined)));
  }

  /** The key at a cell of the page showing, and how to name it: a showing container's, else the one placed there. */
  private keyAt(row: number, column: number): { readonly key: Key | undefined; readonly cached: boolean; readonly where: string } {
    const where = `${this.page} ${String(row)},${String(column)}`;
    const cell = this.cells.get(this.page)?.get(`${String(row)},${String(column)}`);
    const showing = cell?.containers.find((instance) => instance.item !== undefined);
    if (showing !== undefined) {
      const index = (row - showing.row) * showing.spec.area.columns + (column - showing.column);
      return { key: this.containerKeys(showing)[index], cached: false, where };
    }
    return { key: cell?.key, cached: true, where };
  }

  // ------------------------------------------------------------ drawing

  /** The style's look for this frame, computed again only when what it read changed. */
  private currentLook(): unknown {
    const style = this.spec.style;
    if (style === undefined) return undefined;
    if (this.look !== undefined && this.fresh(this.look)) return this.look.value;
    const deps = newDeps();
    const value = inPhase({ kind: "drawing", what: "the style's look" }, () => style.look(this.view(deps)));
    this.look = { deps, beat: this.beat(), page: this.page, value };
    this.lookVersion += 1;
    return value;
  }

  /** Whether a drawing's dependencies are as they were when it was drawn. */
  private fresh(drawn: { readonly deps: Deps; readonly beat: number; readonly page: string }): boolean {
    if (drawn.deps.now && drawn.beat !== this.beat()) return false;
    if (drawn.deps.page && drawn.page !== this.page) return false;
    for (const [source, version] of drawn.deps.sources) if (this.sourceState(source).version !== version) return false;
    for (const [definition, version] of drawn.deps.states) if ((this.stateVersions.get(definition) ?? 0) !== version) return false;
    return true;
  }

  /** Draw a control through its cache: `read` tracked, then its look, then its role. */
  private draw<It>(cacheId: string | undefined, what: string, read: ((view: View) => It) | undefined, look: (it: It) => Node | null, role: (it: It) => string | undefined): Drawing {
    const cached = cacheId === undefined ? undefined : this.drawings.get(cacheId);
    if (cached !== undefined && this.fresh(cached)) return cached;
    const deps = newDeps();
    const drawing = inPhase({ kind: "drawing", what }, () => {
      const it = read === undefined ? (undefined as It) : read(this.view(deps));
      return { deps, beat: this.beat(), page: this.page, tree: look(it), role: role(it) };
    });
    if (cacheId !== undefined) this.drawings.set(cacheId, drawing);
    return drawing;
  }

  private styled(drawing: Drawing, apply: ((style: Style, tree: Node, role: string | undefined, look: unknown) => Node | null) | undefined): Node | null {
    const style = this.spec.style;
    const tree = drawing.tree;
    if (tree === null || style === undefined || apply === undefined) return tree;
    const look = this.currentLook();
    return inPhase({ kind: "drawing", what: "the style" }, () => apply(style, tree, drawing.role, look));
  }

  private shown(tree: Node | null): ShownControl {
    return { shows: tree, texts: textsOf(tree) };
  }

  private drawKey(row: number, column: number): ShownControl {
    this.resolveContainers();
    const { key: found, cached, where } = this.keyAt(row, column);
    if (found === undefined) return this.shown(null);
    const spec: KeySpec<unknown> = controlSpec(found).spec;
    const drawing = this.draw(
      cached ? `key ${where}` : undefined,
      `the key at ${where}`,
      spec.read?.bind(spec),
      (it) => spec.show(it),
      (it) => (typeof spec.role === "function" ? spec.role(it) : spec.role)?.name,
    );
    return this.shown(this.styled(drawing, (style, tree, role, look) => style.key(tree, role, look)));
  }

  private dialSpec(number: DialNumber): DialSpec<unknown> | undefined {
    const placed: Dial | undefined = this.spec.dials?.[number];
    return placed === undefined ? undefined : controlSpec(placed).spec;
  }

  private drawDial(number: DialNumber): ShownControl {
    this.resolveContainers();
    const spec = this.dialSpec(number);
    if (spec === undefined) return this.shown(null);
    const drawing = this.draw(`dial ${String(number)}`, `the dial ${String(number)}`, spec.read?.bind(spec), (it) => spec.strip(it), () => spec.role?.name);
    return this.shown(this.styled(drawing, (style, tree, role, look) => style.strip(tree, role, look)));
  }

  private layerSpec(): StripLayerSpec<unknown> | undefined {
    return this.spec.strip === undefined ? undefined : controlSpec(this.spec.strip).spec;
  }

  private drawLayer(): ShownControl {
    this.resolveContainers();
    const spec = this.layerSpec();
    if (spec === undefined) return this.shown(null);
    const drawing = this.draw("strip", "the strip layer", spec.read?.bind(spec), (it) => spec.draw(it), () => undefined);
    return this.shown(this.styled(drawing, (style, tree, role, look) => style.strip(tree, role, look)));
  }

  /** Draw every control of the first frame, so a refusal while drawing is reported when the deck starts. */
  private drawEverything(): void {
    this.resolveContainers();
    for (let row = 0; row < DEVICE.keys.rows; row += 1) {
      for (let column = 0; column < DEVICE.keys.columns; column += 1) this.drawKey(row, column);
    }
    for (const number of [1, 2, 3, 4, 5, 6] as const) this.drawDial(number);
    this.drawLayer();
  }

  // ------------------------------------------------------------ pressing

  private async pressKey(row: number, column: number, how: "tap" | "hold"): Promise<void> {
    this.resolveContainers();
    const { key: found, where } = this.keyAt(row, column);
    if (found !== undefined) {
      const spec: KeySpec<unknown> = controlSpec(found).spec;
      const read = spec.read?.bind(spec);
      const what = `the key at ${where}`;
      const presses = [spec.down, how === "tap" ? spec.tap : (spec.hold ?? spec.tap), spec.up];
      for (const press of presses) this.performPress(this.pressEffects(read, press, what), found);
    }
    await this.settle();
  }

  private async pressDial(number: DialNumber, how: "press" | "hold" | "touch" | { readonly turn: number }): Promise<void> {
    this.resolveContainers();
    const spec = this.dialSpec(number);
    if (spec !== undefined) {
      const read = spec.read?.bind(spec);
      const what = `the dial ${String(number)}`;
      if (typeof how === "object") {
        const turn = spec.turn?.bind(spec);
        if (turn !== undefined) this.performPress(this.pressEffects(read, (it: unknown, view: View) => turn(how.turn, it, view), what), undefined);
      } else if (how === "touch" && this.layerDraws()) {
        await this.tapLayer();
        return;
      } else {
        const press = how === "press" ? spec.press : how === "hold" ? (spec.hold ?? spec.press) : spec.touch;
        this.performPress(this.pressEffects(read, press, what), undefined);
      }
    }
    await this.settle();
  }

  private layerDraws(): boolean {
    return this.drawLayer().shows !== null;
  }

  private async tapLayer(): Promise<void> {
    const spec = this.layerSpec();
    if (spec !== undefined) this.performPress(this.pressEffects(spec.read?.bind(spec), spec.tap, "the strip layer"), undefined);
    await this.settle();
  }

  private async tapStrip(dial: DialNumber): Promise<void> {
    this.resolveContainers();
    if (this.layerDraws()) await this.tapLayer();
    else await this.pressDial(dial, "touch");
  }

  // ------------------------------------------------------------ the face

  private stop(): void {
    this.stopped = true;
    for (const run of this.runs) if (run.record.status === "open") run.controller.abort(new Error("The deck stopped."));
    for (const state of this.sourceStates.values()) state.connection?.abort();
    this.timers.clear();
  }

  private face(): MountedDeck {
    // eslint-disable-next-line @typescript-eslint/no-this-alias -- the face's getters read the running deck
    const self = this;
    return {
      get clock() {
        return new Date(self.clock);
      },
      get page() {
        return self.page;
      },
      key: (row, column) => self.drawKey(row, column),
      dial: (number) => self.drawDial(number),
      get layer() {
        return self.drawLayer();
      },
      pressKey: (row, column, how) => self.pressKey(row, column, how),
      pressDial: (number, how) => self.pressDial(number, how),
      tapStrip: (dial) => self.tapStrip(dial),
      advance: (ms) => self.advance(ms),
      get runs() {
        return self.runs.map((run) => ({ ...run.record }));
      },
      report: (source, data) => self.report(source, data),
      fail: (source, message) => self.fail(source, message),
      emit: (source, event) => self.emit(source, event),
      disconnect: (source) => self.disconnect(source),
      failRun: (action, message) => self.failRun(action, message),
      stop: () => { self.stop(); },
    };
  }
}

/** An action's expected changes, as a list. */
function effectsOfPatches<P>(patches: P | readonly P[] | undefined): readonly P[] {
  return patches === undefined ? [] : Array.isArray(patches) ? (patches as readonly P[]) : [patches as P];
}
