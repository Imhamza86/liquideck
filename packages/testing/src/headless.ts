/**
 * The headless surface: a surface with no screen, for tests.
 *
 * Like every surface it talks to a button through two channels only: input
 * events in, render descriptions out. Instead of drawing, it keeps every
 * description the button emits so a test can assert on them. It also runs
 * core's render scheduler on a clock the test owns, so a test can see the
 * frames a key would have shown at chosen moments, with no real time
 * passing. Everything is in memory and synchronous; a test with a few taps
 * and a few advances takes milliseconds.
 *
 * It comes in two sizes. `createHeadlessSurface` mounts one button alone,
 * for proving a button's own behaviour. `createHeadlessDeck` mounts a whole
 * layout, the way the simulator and the real deck do, but never against the
 * user's real apps: every source the layout names is a quiet mock of its
 * definition and every sink a recorder, unless the test supplies its own
 * stand-in or asks for the layout's own by name (see `createStandIns`). So a
 * key that shows data is proven against generated data, or against data the
 * test chose, and a key that opens an app opens nothing. The deck polls its
 * sources exactly as the real deck does, on its clock: a test that advances
 * past a source's cadence sees the key fed, with nobody calling `refresh`.
 * A test names a key by the button placed on it, or by its slot when the
 * layout places that button more than once. `startHeadlessDeck` mounts a
 * layout the same way and starts it, resolving once each source's first
 * refresh has reached its keys, so a test gives each source's data and
 * reads each key at once with `rendered`, as the kind the test names.
 *
 * Flows are driven the same way. `createHeadlessFlow` mounts one flow alone
 * with recorders in place of its sinks, so a test turns and presses the dial
 * and reads the surfaces and the actions that came out. On a headless deck a
 * flow is `deck.dial(flow)` or `deck.home(flow)`, or named by its dial or
 * home key: its sinks are recorders as a key's are, so the layout is proven
 * with nothing reaching the audio and display controls and nothing else
 * changed. A button's actions are the same: its key records what it fired,
 * whatever sink the action reached. A flow on
 * keys is tapped by the names it gave its keys, and the deck lays its keys
 * over the region through core's overlay exactly as the simulator and the
 * real deck do: the buttons underneath stay mounted and fed, their slots
 * show the flow's frames, and when the flow gives the region back each slot
 * shows its button again.
 *
 * A press is measured on the deck's clock as the simulator and the real
 * deck measure it on theirs: a key or a dial goes `down`, the test moves the
 * clock, and on `up` the deck delivers one event, a tap (a key) or a press
 * (a dial) when the pair was short, a hold when it reached core's
 * `LONG_PRESS_MS`. `tap` and `press` remain the quick gestures for a test
 * that does not care how long the finger stayed.
 */

import {
  BLANK_KEY,
  STREAM_DECK_PLUS_XL,
  bindActions,
  bindSources,
  createButton,
  createFlow,
  createOverlay,
  createRenderScheduler,
  createSourcePoller,
  deviceFacts,
  isLongPress,
  placedSlots,
} from "@liquideck/core";
import type {
  ActionShape,
  Button,
  ButtonDefinition,
  Children,
  DeckLayout,
  Flow,
  FlowDefinition,
  FlowInput,
  FlowPlacement,
  FlowSurface,
  FrameDescription,
  KeyInput,
  KeySlot,
  RegionPlacement,
  RenderDescription,
  SourceDefinition,
} from "@liquideck/core";

import type { MockSource } from "./mock-source.js";
import { standInsByPlacement } from "./stand-ins.js";
import type { FailedAction, FiredAction, StandInsOptions } from "./stand-ins.js";

/**
 * A mounted button whose output is recorded instead of drawn.
 *
 * Two records are kept. {@link HeadlessSurface.renders} is the controller's
 * side: every description the button emitted. {@link HeadlessSurface.frames}
 * is the view's side: every frame the render scheduler would have drawn on
 * the key, which for an effect depends on time, so it grows only as the test
 * calls {@link HeadlessSurface.advance}.
 *
 * @public
 */
export interface HeadlessSurface {
  /**
   * Every render description the button has emitted, oldest first.
   *
   * The first entry is the button's look at mount, before any input. Each
   * later entry is the look after one delivered event, whether a test
   * delivered it or a source the layout bound did, so `renders.length` is
   * always one more than the number of events the button received. This is
   * the controller-level record: an effect appears here as the effect
   * description, not as its frames.
   */
  readonly renders: readonly RenderDescription[];

  /**
   * The description the button last emitted, as the kind the test names,
   * so its fields read with no cast:
   * `deck.key(pastDue).rendered("ring").label`.
   *
   * The kind is the description's `type`, and the result is typed as that
   * kind's description, so a field the kind has reads as its own type and a
   * field it lacks is a compile error. It is the last entry of
   * {@link HeadlessSurface.renders}, checked: a button whose last
   * description is of another kind throws, and the test fails there, naming
   * both kinds. While a flow borrows the button's slot, this is still the
   * button's own last description, as {@link HeadlessSurface.renders} is;
   * what the slot showed is in {@link HeadlessSurface.frames}.
   *
   * @example
   * ```ts
   * expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 });
   * expect(deck.key(pastDue).rendered("ring").label).toContain("stale");
   * ```
   *
   * @param kind - The `type` of the description the button renders: any
   * kind of {@link @liquideck/core#RenderDescription}.
   * @returns The last description the button emitted.
   * @throws RangeError when the last description is of another kind.
   */
  rendered<Kind extends RenderDescription["type"]>(kind: Kind): Extract<RenderDescription, { readonly type: Kind }>;

  /**
   * Every frame the render scheduler has sent to the key's slot, oldest
   * first: what a viewer would have drawn there.
   *
   * Frames are sent only when time advances, so this is empty until the
   * first {@link HeadlessSurface.advance}, even `advance(0)`. A still
   * description yields one frame; an effect yields a frame at each pace
   * interval the clock crosses, and none when the frame would not change.
   * While a flow borrows the key's slot, the frames here are the flow's,
   * since that is what the slot showed; the button's own emissions are in
   * {@link HeadlessSurface.renders} throughout.
   */
  readonly frames: readonly FrameDescription[];

  /**
   * Every action the button has fired, oldest first, with its payload, by
   * name. Recorded whether the action reached a recorder alone or a sink the
   * test or the layout supplied. Empty for a button that declares none.
   */
  readonly fired: readonly FiredAction[];

  /**
   * Every sink failure the deck reported for an action the button fired,
   * oldest first. A sink that rejects is reported once its promise
   * settles, which the next {@link HeadlessSurface.advance} waits for.
   * Empty while every sink has succeeded, as a recorder alone always does.
   */
  readonly failed: readonly FailedAction[];

  /**
   * Deliver one event to the button, as its key would: a tap or a hold, or
   * an event of the source feeding it, data or failure.
   *
   * @param event - What arrived at the key.
   * @returns The render description the button emitted in response. The same
   * description is appended to {@link HeadlessSurface.renders}, and the
   * scheduler is told about it; its frames arrive on the next advance.
   */
  deliver(event: KeyInput): RenderDescription;

  /**
   * Press the key down, at the deck's clock, and hold it until
   * {@link HeadlessSurface.up}. Nothing is delivered yet: a press becomes an
   * event when the key comes up. A second `down` before an `up` is the same
   * press.
   */
  down(): void;

  /**
   * Let the key up: the press is measured from its `down` on the deck's
   * clock and delivered as one event, a tap when it was shorter than core's
   * `LONG_PRESS_MS`, a hold from the threshold up.
   *
   * @returns The render description the button emitted in response.
   * @throws RangeError when the key is not down.
   */
  up(): RenderDescription;

  /**
   * Move the clock forward: let the scheduler send what is due, and refresh
   * every source whose cadence has passed.
   *
   * The clock starts at `0` when the surface is created and moves only
   * through this call. It ticks the scheduler at the new time once, so an
   * effect's frames land at the times a test asks for; advance in steps no
   * larger than the pace interval to see every frame in between. On a
   * headless deck the clock is the deck's: advancing one key advances them
   * all, and the deck's sources are polled as the real deck polls them, at
   * the first advance and then once per cadence. What a refresh delivers
   * reaches the key before the returned promise resolves, and so has every
   * sink fired before it, failures reported, so a test awaits the advance
   * and then reads the key.
   *
   * @param ms - How far to move the clock, in ms; must not be negative. `0`
   * ticks at the current time.
   * @returns Resolves once every refresh this advance started has delivered
   * and every sink fired so far has finished.
   * @throws RangeError when `ms` is negative: the clock never goes backwards.
   */
  advance(ms: number): Promise<void>;
}

/**
 * A mounted flow whose surfaces and actions are recorded instead of drawn
 * and performed.
 *
 * As with a key, two records are kept: {@link HeadlessFlow.surfaces} is the
 * controller's side, every surface the flow produced; {@link HeadlessFlow.frames}
 * is the view's side, every frame the render scheduler would have drawn on
 * the flow's own slot: the dial's strip slice, or the home key of a flow on
 * keys. {@link HeadlessFlow.fired} is the third: every action the flow
 * fired, in order, whatever sink it reached.
 *
 * @public
 */
export interface HeadlessFlow {
  /**
   * Every surface the flow has produced, oldest first.
   *
   * The first entry is the surface at mount; each later one is the surface
   * after one delivered event, so `surfaces.length` is always one more than
   * the number of events the flow received.
   */
  readonly surfaces: readonly FlowSurface[];

  /**
   * Every frame the render scheduler has sent to the flow's own slot, oldest
   * first: the dial's strip slice for a flow on a dial, the home key for a
   * flow on keys. Empty until the first advance, as a key's frames are. What
   * the region's slots showed is read from the deck, by slot.
   */
  readonly frames: readonly FrameDescription[];

  /**
   * Every action the flow has fired, oldest first, with its payload, by its
   * dotted name. Recorded whether the action reached a recorder alone or a
   * sink the test or the layout supplied.
   */
  readonly fired: readonly FiredAction[];

  /**
   * Every sink failure the deck reported for an action the flow fired, its
   * own or a child's, oldest first, as for {@link HeadlessSurface.failed}.
   */
  readonly failed: readonly FailedAction[];

  /**
   * Turn the dial.
   *
   * @param ticks - How far: clockwise positive, counter-clockwise negative.
   * The device batches a fast turn into one event, so several ticks at once
   * is what a flow sees on the deck.
   * @returns The surface the flow produced in response.
   */
  rotate(ticks: number): FlowSurface;

  /**
   * Press and release the dial at once: the quick gesture, one `press`.
   *
   * @returns The surface the flow produced in response.
   */
  press(): FlowSurface;

  /**
   * Press the dial down, at the deck's clock, and hold it until
   * {@link HeadlessFlow.up}. Nothing is delivered yet: a press becomes an
   * event when the dial comes up.
   *
   * @throws RangeError when the flow sits on keys: a flow on keys has no
   * dial to press.
   */
  down(): void;

  /**
   * Let the dial up: the press is measured from its `down` on the deck's
   * clock and delivered as one event, a `press` when it was shorter than
   * core's `LONG_PRESS_MS`, a `hold` from the threshold up.
   *
   * @returns The surface the flow produced in response.
   * @throws RangeError when the dial is not down, or the flow sits on keys.
   */
  up(): FlowSurface;

  /**
   * Tap one of the flow's keys, by the name the flow gave it, as a person
   * at the deck would tap the key showing it: `"home"` for the home key.
   *
   * @param key - The key's name within the flow.
   * @returns The surface the flow produced in response.
   * @throws RangeError when the flow sits on a dial, or shows no key of
   * that name at the moment: a key that is not on the deck cannot be tapped.
   */
  tap(key: string): FlowSurface;

  /**
   * Deliver any event to the flow: a control's event, or an event of the
   * source that feeds it. A tap delivered here reaches the flow whether or
   * not it shows the key; {@link HeadlessFlow.tap} is the person's tap.
   *
   * @param event - What arrived.
   * @returns The surface the flow produced in response.
   */
  deliver(event: FlowInput): FlowSurface;

  /**
   * Move the clock forward, as on a key's surface. On a headless deck the
   * clock is the deck's.
   *
   * @param ms - How far to move the clock, in ms; must not be negative.
   * @returns Resolves once every refresh this advance started has delivered
   * and every sink fired so far has finished.
   * @throws RangeError when `ms` is negative.
   */
  advance(ms: number): Promise<void>;
}

/**
 * A whole layout mounted headless: one recording surface per placed key and
 * one recording flow per placed dial or home key, fed by quiet mocks or the
 * sources the test supplied, and firing into recorders or the sinks it
 * supplied.
 *
 * A key is named by its slot or by the button placed on it, and a flow by
 * its dial or home key or by its definition, so a test says
 * `deck.key(pastDue)` without restating the layout. A button or a flow the
 * layout places more than once names no one key, so a test names that key
 * by its slot.
 *
 * @public
 */
export interface HeadlessDeck {
  /**
   * The surface recording one key.
   *
   * @param key - A slot the layout places a button on, or a button the
   * layout places on exactly one slot.
   * @returns That key's surface; the same object on every call.
   * @throws RangeError when the layout places no button at the slot, or
   * places the button nowhere or on more than one slot.
   */
  key(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): HeadlessSurface;

  /**
   * The flow recording one dial.
   *
   * @param dial - A dial the layout places a flow on, counted from the left
   * starting at zero, or a flow the layout places on exactly one dial.
   * @returns That dial's flow; the same object on every call.
   * @throws RangeError when the layout places nothing on the dial, or
   * places the flow on no dial or on more than one.
   */
  dial(dial: number | FlowDefinition<unknown, unknown, ActionShape, Children>): HeadlessFlow;

  /**
   * The flow recording a flow the layout places on keys.
   *
   * @param home - The flow's home key, or a flow the layout places on
   * exactly one home key.
   * @returns That flow; the same object on every call.
   * @throws RangeError when no flow has its home at the slot, or the layout
   * places the flow on no home key or on more than one.
   */
  home(home: KeySlot | FlowDefinition<unknown, unknown, ActionShape, Children>): HeadlessFlow;

  /**
   * Tap a slot as a person at the deck would, and let the deck decide who
   * hears it: the flow whose key is showing there, by that key's name, or
   * else the button the layout placed there. A blank slot of a borrowed
   * region swallows the tap, as the deck does.
   *
   * @param key - The slot tapped, or a button the layout places on exactly
   * one slot.
   * @throws RangeError when the layout places nothing at the slot and no
   * flow holds it, or places the button nowhere or on more than one slot.
   */
  tap(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): void;

  /**
   * Press a slot down as a person at the deck would, and hold it until
   * {@link HeadlessDeck.up}. Nothing is delivered yet.
   *
   * @param key - The slot pressed, or a button the layout places on exactly
   * one slot.
   * @throws RangeError when the layout places nothing at the slot and no
   * flow holds it, or places the button nowhere or on more than one slot.
   */
  down(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): void;

  /**
   * Let a slot up, and let the deck decide who hears the press it measured
   * from its `down` on the deck's clock: the button the layout placed there
   * hears a tap when the press was shorter than core's `LONG_PRESS_MS` and a
   * hold from the threshold up; the flow whose key is showing there hears a
   * tap by that key's name whatever the length, since a hold on a flow's
   * key is not yet an event; a blank slot of a borrowed region swallows the
   * press, as the deck does.
   *
   * @param key - The slot let up, or a button the layout places on exactly
   * one slot.
   * @throws RangeError when the slot is not down, or the layout places the
   * button nowhere or on more than one slot.
   */
  up(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): void;

  /**
   * Every frame the render scheduler has sent to a slot, oldest first,
   * whoever drew it: the button placed there, or a flow borrowing it. Empty
   * until the first advance, as a key's frames are. For a slot with a
   * button this is the same list as that key's `frames`.
   *
   * @param key - Any slot the layout uses: a key, a flow's home or a slot
   * of a flow's region; or a button the layout places on exactly one slot.
   * @returns The frames shown there.
   * @throws RangeError when the layout uses the slot for nothing, or places
   * the button nowhere or on more than one slot.
   */
  shown(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): readonly FrameDescription[];

  /**
   * The mock the deck made to stand in for a source the layout names, for a
   * test that changes what it serves partway through:
   * `deck.source(omnifocus).fail("OmniFocus is not running")` (see
   * {@link MockSource.fail}), or {@link MockSource.serve} to hand it new
   * data. What the mock does from then on reaches the keys at its next
   * refresh: the deck's, once the clock has moved a cadence past the last
   * one, or one the test makes with the mock's
   * {@link @liquideck/core#Source.refresh}.
   *
   * @param definition - The source, found by its name, as every option of
   * {@link HeadlessDeckOptions} that names a source finds it. Pass the
   * definition the layout names, since the mock is typed by the definition
   * passed: a
   * different definition with the same name returns the same mock, typed by
   * that definition's data rather than the data the mock serves.
   * @returns The mock standing in for it, typed by its data; the same
   * object on every call.
   * @throws RangeError when the layout names no source of that name, or
   * the deck made no mock for it: the test supplied the source in
   * {@link StandInsOptions.sources}, and holds it, or asked for it in
   * {@link StandInsOptions.real}.
   */
  source<Data>(definition: SourceDefinition<Data>): MockSource<Data>;

  /**
   * Move the deck's clock forward; the same as `advance` on any of its keys.
   *
   * @param ms - How far to move the clock, in ms; must not be negative.
   * @returns Resolves once every refresh this advance started has delivered
   * and every sink fired so far has finished.
   * @throws RangeError when `ms` is negative.
   */
  advance(ms: number): Promise<void>;
}

/**
 * What a headless deck is mounted with, beyond the layout: the data its
 * sources serve, the stand-ins the test supplies, the sources and sinks
 * that fail, and the layout's own sources and sinks it asks to run for
 * real. With none, every source is a quiet mock serving generated data and
 * every sink a recorder. Every action is recorded on the key's
 * {@link HeadlessSurface.fired} or the flow's {@link HeadlessFlow.fired},
 * whichever sink it reached, and every sink failure on its `failed`.
 *
 * @public
 */
export type HeadlessDeckOptions = StandInsOptions;

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * The map key for a dial's strip slice in the scheduler, distinct from any
 * slot's.
 */
function sliceKey(dial: number): string {
  return `dial:${String(dial)}`;
}

/** Whether a render description is of the kind named, narrowing it to that kind's description. */
function isKind<Kind extends RenderDescription["type"]>(description: RenderDescription, kind: Kind): description is Extract<RenderDescription, { readonly type: Kind }> {
  return description.type === kind;
}

/**
 * The event one press is, by how long the key or dial was held: `short`
 * under core's threshold, `hold` from it up. The deck's one measurement,
 * shared by keys and dials, which name their short press differently.
 */
function gestureOf(downAt: number, upAt: number): "short" | "hold" {
  return isLongPress(upAt - downAt) ? "hold" : "short";
}

/**
 * Mount a layout on a headless deck.
 *
 * Every placement is mounted at once and rendered once, so each key's
 * {@link HeadlessSurface.renders} starts with its look at mount. Each
 * placement that names a source is subscribed to the live source standing
 * in for it: a quiet {@link mockSource} of its definition, unless the test
 * supplied one or asked for the real client by name (see
 * {@link StandInsOptions}). The deck polls those sources on its clock
 * (see {@link @liquideck/core#createSourcePoller}): the first advance
 * refreshes each once, and each is refreshed again whenever its cadence has
 * passed, so what a mock serves reaches the key's button as input and its
 * description lands in {@link HeadlessSurface.renders} like a tap's would.
 * The deck's clock starts at `0`, and nothing is refreshed until the first
 * advance. So this is the mount for a test of the look before any data, or of what
 * the first advance brings. A test that wants the first data in before it
 * reads a key mounts with {@link startHeadlessDeck} instead.
 *
 * @example
 * ```ts
 * const deck = createHeadlessDeck(layout, { data: [serving(taskCounts, { overdue: 3, dueToday: 5 })] });
 * expect(deck.key(overdueCount).rendered("text")).toEqual({ type: "text", text: "…" });
 * await deck.advance(0);
 * expect(deck.key(overdueCount).rendered("text")).toEqual({ type: "text", text: "3" });
 * ```
 *
 * Each placement that fires actions, a key or a flow, is mounted with
 * recorders: over the sinks the test supplied for it, over the layout's own
 * sinks the test asked for by name in `real`, or over nothing, so no real
 * sink runs unless asked for, and what it fired is read from its `fired`
 * either way. A flow
 * on keys is fed from its source like a key is, and its keys are laid over
 * its region through core's overlay: a button under the region keeps
 * emitting into its `renders` while covered, but its slot's frames are the
 * flow's until the flow gives the slot back, when the button is drawn
 * again from its current state.
 *
 * @param layout - The layout to mount.
 * @param options - The data each source serves, the stand-ins to supply,
 * the sources and sinks that fail, and the layout's own sources and sinks
 * to run for real; none by default.
 * @returns The mounted deck.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, two placements name the same slot, a flow's dial, home or region
 * fails the checks {@link @liquideck/core#bindActions} makes,
 * {@link StandInsOptions.sources} supplies a source whose name the layout
 * never feeds anything from, {@link StandInsOptions.real},
 * {@link StandInsOptions.failing} or {@link StandInsOptions.data} names a
 * source the layout does not name or a source another of them already
 * names, {@link StandInsOptions.real} or {@link StandInsOptions.failing}
 * names a sink the layout binds nowhere, the two both name one sink,
 * {@link StandInsOptions.data} names a source twice or gives one data its
 * schema refuses, {@link StandInsOptions.secrets} supplies a secret that no
 * source the layout names declares, or {@link StandInsOptions.actions}
 * supplies sinks for a slot, dial or home nothing sits on.
 *
 * @public
 */
export function createHeadlessDeck(layout: DeckLayout, options: HeadlessDeckOptions = {}): HeadlessDeck {
  const device = deviceFacts(layout.device);
  const surfaces = new Map<string, HeadlessSurface>();
  const buttons = new Map<string, Button>();
  const dials = new Map<number, HeadlessFlow>();
  const homes = new Map<string, HeadlessFlow>();
  const framesByKey = new Map<string, FrameDescription[]>();
  let now = 0;
  const scheduler = createRenderScheduler({
    sink: (key, frame) => {
      framesByKey.get(key)?.push(frame);
    },
  });
  const standIns = standInsByPlacement(layout, options);
  const bound = bindSources(layout, standIns.sources);
  const poller = createSourcePoller(bound.values());
  const overlay = createOverlay(layout);
  const actions = bindActions(layout, standIns.actions, { log: standIns.sinkLog });
  for (const slot of placedSlots(layout)) {
    framesByKey.set(slotKey(slot), []);
  }
  /** When each slot pressed through the deck went down, by `slotKey`, while it is held. */
  const heldSlots = new Map<string, number>();

  function advance(ms: number): Promise<void> {
    if (!(ms >= 0)) {
      throw new RangeError(`advance needs a non-negative number of ms; got ${String(ms)}.`);
    }
    now += ms;
    scheduler.tick(now);
    poller.tick(now);
    return poller.settled().then(standIns.settled);
  }

  function mount(slot: KeySlot, button: Button, fired: readonly FiredAction[], failed: readonly FailedAction[]): HeadlessSurface {
    const key = slotKey(slot);
    const renders: RenderDescription[] = [];
    const frames = framesByKey.get(key) ?? [];
    framesByKey.set(key, frames);
    function emit(description: RenderDescription): RenderDescription {
      renders.push(description);
      // A covered key keeps its state and its record, but the slot is the
      // flow's to draw until it is given back.
      if (overlay.at(slot) === undefined) {
        scheduler.show(key, description);
      }
      return description;
    }
    emit(button.render());
    const deliver = (event: KeyInput): RenderDescription => emit(button.deliver(event));
    /** When the key went down on the deck's clock, while it is held. */
    let downAt: number | undefined;
    return {
      renders,
      rendered(kind) {
        const description = renders.at(-1) ?? button.render();
        if (!isKind(description, kind)) {
          throw new RangeError(`The button at ${key} last emitted a ${JSON.stringify(description.type)} description, not a ${JSON.stringify(kind)}.`);
        }
        return description;
      },
      frames,
      fired,
      failed,
      deliver,
      advance,
      down() {
        downAt ??= now;
      },
      up() {
        if (downAt === undefined) {
          throw new RangeError(`The key at ${key} is not down.`);
        }
        const gesture = gestureOf(downAt, now);
        downAt = undefined;
        return deliver({ type: gesture === "hold" ? "hold" : "tap" });
      },
    };
  }

  for (const placement of layout.keys) {
    const { slot } = placement;
    const { rows, columns } = device.keys;
    const inGrid = Number.isInteger(slot.row) && Number.isInteger(slot.column) && slot.row >= 0 && slot.row < rows && slot.column >= 0 && slot.column < columns;
    if (!inGrid) {
      throw new RangeError(`Slot ${slotKey(slot)} is outside the ${String(columns)}x${String(rows)} key grid of the ${device.name}.`);
    }
    const key = slotKey(slot);
    if (surfaces.has(key)) {
      throw new RangeError(`Slot ${key} is placed twice in the layout.`);
    }
    const button = createButton(placement.button, actions.get(placement));
    buttons.set(key, button);
    surfaces.set(key, mount(slot, button, standIns.fired.get(placement) ?? [], standIns.failed.get(placement) ?? []));
  }

  /**
   * Mount a flow with its surfaces drawn by `draw`: on a dial, the strip
   * frame to the slice; on keys, the frames the overlay says, to their
   * slots. `tap` is how a person's tap on one of its keys reaches it.
   */
  function mountFlow(
    key: string,
    flow: Flow,
    fired: readonly FiredAction[],
    failed: readonly FailedAction[],
    draw: (surface: FlowSurface) => void,
    tap: (name: string, deliver: (event: FlowInput) => FlowSurface) => FlowSurface,
    dial: number | undefined,
  ): HeadlessFlow {
    const surfaceList: FlowSurface[] = [];
    const frames = framesByKey.get(key) ?? [];
    framesByKey.set(key, frames);
    function emit(surface: FlowSurface): FlowSurface {
      surfaceList.push(surface);
      draw(surface);
      return surface;
    }
    emit(flow.surface());
    const deliver = (event: FlowInput): FlowSurface => emit(flow.deliver(event));
    /** When the dial went down on the deck's clock, while it is held. */
    let downAt: number | undefined;
    function requireDial(): number {
      if (dial === undefined) {
        throw new RangeError(`The flow with home key ${key} sits on keys; it has no dial to press.`);
      }
      return dial;
    }
    return {
      surfaces: surfaceList,
      frames,
      fired,
      failed,
      rotate: (ticks) => deliver({ type: "rotate", ticks }),
      press: () => deliver({ type: "press" }),
      tap: (name) => tap(name, deliver),
      deliver,
      advance,
      down() {
        requireDial();
        downAt ??= now;
      },
      up() {
        const index = requireDial();
        if (downAt === undefined) {
          throw new RangeError(`Dial ${String(index)} is not down.`);
        }
        const gesture = gestureOf(downAt, now);
        downAt = undefined;
        return deliver({ type: gesture === "hold" ? "hold" : "press" });
      },
    };
  }

  /** Draw a flow on keys: its slots as the overlay resolves them, given-back slots from their buttons. */
  function drawOnKeys(placement: RegionPlacement, surface: FlowSurface): void {
    for (const { slot, frame } of overlay.apply(placement, surface)) {
      scheduler.show(slotKey(slot), frame ?? buttons.get(slotKey(slot))?.render() ?? BLANK_KEY);
    }
  }

  const flowsByPlacement = new Map<RegionPlacement, HeadlessFlow>();
  for (const [placement, sinks] of actions) {
    if ("slot" in placement) {
      continue;
    }
    const fired = standIns.fired.get(placement) ?? [];
    const failed = standIns.failed.get(placement) ?? [];
    const flow = createFlow(placement.flow, sinks);
    if ("dial" in placement) {
      const key = sliceKey(placement.dial);
      const draw = (surface: FlowSurface): void => {
        if (surface.strip !== undefined) {
          scheduler.show(key, surface.strip);
        }
      };
      const tap = (name: string): never => {
        throw new RangeError(`The flow on dial ${String(placement.dial)} has no key ${JSON.stringify(name)} to tap; a flow on a dial has no keys.`);
      };
      dials.set(placement.dial, mountFlow(key, flow, fired, failed, draw, tap, placement.dial));
    } else {
      const tap = (name: string, deliver: (event: FlowInput) => FlowSurface): FlowSurface => {
        if (overlay.find(placement, name) === undefined) {
          throw new RangeError(`The flow with home key ${slotKey(placement.home)} shows no key named ${JSON.stringify(name)} right now.`);
        }
        return deliver({ type: "tap", key: name });
      };
      const draw = (surface: FlowSurface): void => {
        drawOnKeys(placement, surface);
      };
      const mounted = mountFlow(slotKey(placement.home), flow, fired, failed, draw, tap, undefined);
      homes.set(slotKey(placement.home), mounted);
      flowsByPlacement.set(placement, mounted);
    }
  }

  for (const [placement, source] of bound) {
    const target = "slot" in placement ? surfaces.get(slotKey(placement.slot)) : "home" in placement ? flowsByPlacement.get(placement) : dials.get(placement.dial);
    if (target !== undefined) {
      source.subscribe((event) => {
        target.deliver(event);
        // A refresh delivers between advances; draw what it brought at the
        // current time, as the deck does the moment an event arrives.
        scheduler.tick(now);
      });
    }
  }

  /**
   * The one place a definition sits, among the places the layout puts it:
   * a test names a key or a flow by its definition only when that names
   * one place.
   */
  function onlyPlace<Place>(places: readonly Place[], what: string, where: string, describe: (place: Place) => string): Place {
    const [first, ...rest] = places;
    if (first === undefined) {
      throw new RangeError(`The layout places that ${what} nowhere.`);
    }
    if (rest.length > 0) {
      throw new RangeError(
        `The layout places that ${what} on ${String(places.length)} ${where}s (${places.map(describe).join(" and ")}); name the one you mean by its ${where}.`,
      );
    }
    return first;
  }

  /** The slot a key is named by: the slot itself, or the one slot its button sits on. */
  function slotOf(key: KeySlot | ButtonDefinition<unknown, unknown, ActionShape>): KeySlot {
    if ("row" in key) {
      return key;
    }
    const slots = layout.keys.filter((placement) => placement.button === key).map((placement) => placement.slot);
    return onlyPlace(slots, "button", "slot", slotKey);
  }

  /** The flows the layout places a definition as, so a dial or a home key is found by its flow. */
  function placementsOf(flow: FlowDefinition<unknown, unknown, ActionShape, Children>): readonly FlowPlacement[] {
    return (layout.flows ?? []).filter((placement) => placement.flow === flow);
  }

  return {
    key(at) {
      const slot = slotOf(at);
      const surface = surfaces.get(slotKey(slot));
      if (surface === undefined) {
        throw new RangeError(`The layout places no button at slot ${slotKey(slot)}.`);
      }
      return surface;
    },
    dial(at) {
      const dial =
        typeof at === "number"
          ? at
          : onlyPlace(
              placementsOf(at).flatMap((placement) => ("dial" in placement ? [placement.dial] : [])),
              "flow",
              "dial",
              String,
            );
      const flow = dials.get(dial);
      if (flow === undefined) {
        throw new RangeError(`The layout places nothing on dial ${String(dial)}.`);
      }
      return flow;
    },
    home(at) {
      const slot =
        "row" in at
          ? at
          : onlyPlace(
              placementsOf(at).flatMap((placement) => ("home" in placement ? [placement.home] : [])),
              "flow",
              "home key",
              slotKey,
            );
      const flow = homes.get(slotKey(slot));
      if (flow === undefined) {
        throw new RangeError(`No flow has its home key at slot ${slotKey(slot)}.`);
      }
      return flow;
    },
    tap(at) {
      const slot = slotOf(at);
      const held = overlay.at(slot);
      if (held !== undefined) {
        if (held.key !== undefined) {
          flowsByPlacement.get(held.placement)?.deliver({ type: "tap", key: held.key });
        }
        return;
      }
      const surface = surfaces.get(slotKey(slot));
      if (surface === undefined) {
        throw new RangeError(`The layout places nothing at slot ${slotKey(slot)}.`);
      }
      surface.deliver({ type: "tap" });
    },
    down(at) {
      const slot = slotOf(at);
      const key = slotKey(slot);
      if (overlay.at(slot) === undefined && !surfaces.has(key)) {
        throw new RangeError(`The layout places nothing at slot ${key}.`);
      }
      heldSlots.set(key, heldSlots.get(key) ?? now);
    },
    up(at) {
      const slot = slotOf(at);
      const key = slotKey(slot);
      const downAt = heldSlots.get(key);
      if (downAt === undefined) {
        throw new RangeError(`Slot ${key} is not down.`);
      }
      heldSlots.delete(key);
      const held = overlay.at(slot);
      if (held !== undefined) {
        // The flow's key by name, whatever the length: a hold on a flow's
        // key is not yet an event. A blank slot swallows the press.
        if (held.key !== undefined) {
          flowsByPlacement.get(held.placement)?.deliver({ type: "tap", key: held.key });
        }
        return;
      }
      surfaces.get(key)?.deliver({ type: gestureOf(downAt, now) === "hold" ? "hold" : "tap" });
    },
    shown(at) {
      const slot = slotOf(at);
      const frames = framesByKey.get(slotKey(slot));
      if (frames === undefined) {
        throw new RangeError(`The layout uses slot ${slotKey(slot)} for nothing.`);
      }
      return frames;
    },
    source<Data>(definition: SourceDefinition<Data>): MockSource<Data> {
      const name = JSON.stringify(definition.name);
      const mock = standIns.mocks.get(definition.name);
      if (mock !== undefined) {
        // The deck made this mock from the layout's definition of that name,
        // which is the one a test passes: it serves the definition's data.
        return mock as MockSource<Data>;
      }
      if (!standIns.sources.some((source) => source.name === definition.name)) {
        throw new RangeError(`The layout names no source ${name}.`);
      }
      throw new RangeError(`The deck made no mock for the source ${name}: the test supplied it in \`sources\` or asked for it in \`real\`.`);
    },
    advance,
  };
}

/**
 * Mount a layout on a headless deck and start it: the deck's clock ticks
 * once, at `0`, every source is refreshed once, and the promise resolves
 * once what each refresh brought has reached its keys and every sink fired
 * so far has finished. The clock then moves only when the test advances it,
 * with {@link HeadlessDeck.advance} or `advance` on any of the deck's keys
 * or flows ({@link HeadlessSurface.advance}, {@link HeadlessFlow.advance}).
 *
 * This is the way to mount a layout for a test that asserts what keys show
 * once their sources have answered. Give each source's data in
 * {@link StandInsOptions.data}, paired with the source by {@link serving},
 * and read each key at once with {@link HeadlessSurface.rendered}. A key's
 * {@link HeadlessSurface.renders} still starts with its look at mount,
 * before any data. A source named in {@link StandInsOptions.failing} has
 * failed its first refresh, so its keys show what they show before any
 * data. To change what any source serves partway through,
 * {@link HeadlessDeck.source} hands back the mock standing in for it, to
 * {@link MockSource.fail} or {@link MockSource.serve} anew. To see a
 * source's next refresh, advance by its cadence. To hold a key, call
 * {@link HeadlessDeck.down}, advance by {@link @liquideck/core#LONG_PRESS_MS},
 * then call {@link HeadlessDeck.up}. Everything else is as
 * {@link createHeadlessDeck} mounts it.
 *
 * @example
 * ```ts
 * const deck = await startHeadlessDeck(layout, { data: [serving(omnifocus, { pastDue: 3, dueToday: 5, dueSoon: 7 })] });
 * expect(deck.key(pastDue).rendered("ring")).toEqual({ type: "ring", color: "#ff3b30", text: "3", label: "past due", glow: 1 });
 * ```
 *
 * @param layout - The layout to mount.
 * @param options - The data each source serves, the stand-ins to supply,
 * the sources and sinks that fail, and the layout's own sources and sinks
 * to run for real; none by default.
 * @returns Resolves to the started deck once every source's first refresh
 * has reached its keys and every sink fired so far has finished.
 * @throws RangeError, as a rejection, for every mistake
 * {@link createHeadlessDeck} throws for.
 *
 * @public
 */
export async function startHeadlessDeck(layout: DeckLayout, options: HeadlessDeckOptions = {}): Promise<HeadlessDeck> {
  const deck = createHeadlessDeck(layout, options);
  await deck.advance(0);
  return deck;
}

/** Where `createHeadlessFlow` puts its one flow: the first dial. */
const THE_DIAL = 0;

/**
 * Mount a flow definition on a headless dial.
 *
 * The flow starts at its `initialState`, its children at theirs, and its
 * surface is taken once immediately, so {@link HeadlessFlow.surfaces} is
 * never empty. Every action the flow declares, its own and its children's,
 * is bound to a recorder, so a test reads what the flow fired from
 * {@link HeadlessFlow.fired} and no real sink is needed.
 *
 * @example
 * ```ts
 * const dial = createHeadlessFlow(avDial);
 * dial.rotate(3);
 * expect(dial.surfaces.at(-1)).toEqual({ strip: { type: "text", text: "volume\n53" } });
 * expect(dial.fired).toEqual([{ action: "volume.set", payload: 53 }]);
 * ```
 *
 * @param definition - The flow to mount.
 * @returns A dial that records what the flow produces and fires.
 *
 * @public
 */
export function createHeadlessFlow<State, Data, Actions extends ActionShape, C extends Children>(
  definition: FlowDefinition<State, Data, Actions, C>,
): HeadlessFlow {
  return createHeadlessDeck({
    device: STREAM_DECK_PLUS_XL,
    keys: [],
    flows: [{ flow: definition, dial: THE_DIAL, actions: {} }],
  }).dial(THE_DIAL);
}

/** Where `createHeadlessSurface` puts its one button: a layout of one key. */
const THE_SLOT: KeySlot = { row: 0, column: 0 };

/**
 * Mount a button definition on a headless surface.
 *
 * The button starts at its `initialState` and is rendered once immediately,
 * so {@link HeadlessSurface.renders} is never empty. The clock starts at `0`.
 * The button is mounted alone, with no source: a test delivers every event
 * itself, a source's data and failure events included, and the button turns
 * a failure into its stale look exactly as it would on the deck. Every
 * action the button declares is bound to a recorder, so a test reads what
 * it fired from {@link HeadlessSurface.fired} and no real sink is needed.
 *
 * @example
 * ```ts
 * const surface = createHeadlessSurface(counter);
 * surface.deliver({ type: "tap" });
 * expect(surface.renders.at(-1)).toEqual({ type: "text", text: "1" });
 * surface.advance(0);
 * expect(surface.frames).toEqual([{ type: "text", text: "1" }]);
 * ```
 *
 * @param definition - The button to mount.
 * @returns A surface that records what the button emits.
 *
 * @public
 */
export function createHeadlessSurface<State, Data, Actions extends ActionShape>(definition: ButtonDefinition<State, Data, Actions>): HeadlessSurface {
  return createHeadlessDeck({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: THE_SLOT, button: definition }] }).key(THE_SLOT);
}
