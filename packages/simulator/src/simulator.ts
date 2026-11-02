/**
 * The simulator's deck model: a Stream Deck in memory.
 *
 * Like every surface it talks to buttons through two channels only: input
 * events in, render descriptions out. It adds what a surface with a physical
 * layout needs on top of that: slots to host buttons at, core's render
 * scheduler to turn descriptions into paced frames, and the image FIFO
 * between a frame and the key that shows it. A press is what the device
 * reports and nothing more, a key or a dial going down and coming up; the
 * model measures the pair on its own clock and delivers one event when the
 * control comes up, a tap or a press when it was short, a hold when it was
 * long, with core's `LONG_PRESS_MS` as the line between them, so a button or
 * a flow on the simulator sees the same gesture as on the deck. A button the
 * layout places with actions is mounted with its sinks, the supplied
 * stand-ins or, on the dev run, the layout's own, so what it fires on a
 * press reaches the world the same way a flow's actions do. A key the layout
 * feeds from a source receives that source's events as input too, from the
 * live source supplied at creation or, on the dev run, from the definition
 * mounted as the real client, and the model polls those sources on its
 * clock through core's poller, as the real deck does: a source is refreshed
 * at the first tick and then once per cadence, so `pnpm run dev` shows live
 * data with nobody calling `refresh`. A flow the layout places on a dial is
 * mounted with its sinks, the supplied stand-ins or the layout's own, receives the
 * dial's turns and presses as events, and shows its surface on the strip
 * slice above the dial through the same scheduler and FIFO as a key image.
 * A flow the layout places on a home key with a region is mounted the same
 * way and fed from its source like a key; its keys are laid over the region
 * through core's overlay, so a press on the region, short or long, reaches
 * the flow as a tap by the key's name while the buttons underneath stay
 * mounted, fed and undrawn until the flow gives their slots back. The model
 * has no screen; the viewer draws it, and a test reads it directly.
 *
 * The scheduler and the FIFO play different parts. The scheduler is the
 * plugin's side: it holds the frame budget and decides when a frame goes
 * out. The FIFO is the Stream Deck app's side: it takes whatever it is given,
 * one image per service time, and never drops one. With the scheduler doing
 * its job the FIFO is always nearly empty; if the scheduler ever over-sent,
 * the FIFO would show it as lag, exactly as the device would.
 *
 * Only the dev run reaches the user's real apps. `createSimulator`, the
 * mount every other caller makes, a test above all, connects only what it
 * is given: a source the layout names and the caller did not supply is
 * never polled, so its key shows what it shows before any data, and a sink
 * the caller did not supply does nothing. A test that forgets a stand-in
 * therefore reaches nothing real, whatever it forgot. A test that wants the
 * keys fed and the actions recorded gets every stand-in at once from
 * `@liquideck/testing`'s `createStandIns`; the simulator cannot make mocks
 * itself, since it is runtime and never depends on the test library. The
 * page the `liquideck-simulator` command serves mounts through
 * `createDevSimulator`, which is not exported: it connects the layout's own
 * sources and sinks wherever none were supplied, as the real deck does, so
 * the dev run shows the deck as the user sees it, its sources reading the
 * secrets they declare from the user's own store through the dev server.
 */

import {
  BLANK_KEY,
  KEY_IMAGE_MS,
  bindActions,
  bindSources,
  createButton,
  createFlow,
  createOverlay,
  createRenderScheduler,
  createSourcePoller,
  deviceFacts,
  isLongPress,
} from "@liquideck/core";
import type {
  ActionShape,
  ActionSink,
  ActionSinks,
  ActionStandIn,
  Button,
  ButtonDefinition,
  DeckLayout,
  DeviceFacts,
  Flow,
  FlowSurface,
  FrameDescription,
  KeySlot,
  Placement,
  RegionPlacement,
  RenderDescription,
  SecretStore,
  SinkLog,
  Source,
} from "@liquideck/core";

import { createImageFifo } from "./fifo.js";

/**
 * What a simulator needs to stand in for a deck.
 *
 * @public
 */
export interface SimulatorOptions {
  /**
   * The deck to simulate: the device, whose facts give the layout and the
   * valid slots, and the buttons to mount on its keys at creation.
   */
  readonly layout: DeckLayout;
  /**
   * The clock the scheduler and the image FIFO run on, in ms.
   *
   * Defaults to `performance.now`. A test passes its own so delivery times
   * are plain numbers it controls.
   */
  readonly now?: () => number;
  /**
   * Live sources for the source definitions the layout names, matched by
   * name, such as mocks in a test. The simulator polls each on its clock. A
   * definition nothing here stands in for is not connected: the simulator
   * never mounts a real client it was not given, and the keys it feeds show
   * what they show before any data. Defaults to none.
   */
  readonly sources?: readonly Source<unknown>[];
  /**
   * Sinks for those the layout binds to a flow, by its dial or home key, or
   * to a button, by its slot, such as recorders in a test. A placement
   * nothing here names fires into sinks that do nothing: the simulator never
   * runs a layout's own sink it was not given. Defaults to none.
   */
  readonly actions?: readonly ActionStandIn[];
  /**
   * Where a failed sink of the layout's placements is reported, with the
   * action's name and the placement that fired it. Sinks handed to `place`
   * are called as they are, so one that throws throws out of the press.
   * `createStandIns` makes one that records each
   * failure for its `failed`, so spreading the stand-ins in wires it.
   * Defaults to the console, as core's `bindActions` does.
   */
  readonly sinkLog?: SinkLog;
}

/**
 * A deck in memory: slots that host buttons, and keys that show what the
 * buttons emit once the scheduler has sent it and the image FIFO delivered it.
 *
 * Input goes in through {@link Simulator.down} and {@link Simulator.up}, or
 * {@link Simulator.click} for the quick gesture; what each key shows comes
 * out through {@link Simulator.displayed}. Between them a description
 * becomes frames in the scheduler, each frame waits in the FIFO like a real
 * key image, and {@link Simulator.tick} moves both along.
 *
 * @public
 */
export interface Simulator {
  /** The device being simulated. */
  readonly device: DeviceFacts;

  /**
   * Mount a button definition at a key slot.
   *
   * The button starts at its `initialState` and its first frame is queued
   * for the key at once, unless a flow is borrowing the slot, in which case
   * the button waits covered until the slot is given back. Placing on an
   * occupied slot replaces the button there with a fresh mount. A
   * definition that declares actions is mounted with the sinks given here,
   * so what it fires reaches them; mounting it without them is refused, as
   * core refuses it, since the button would have nowhere to fire.
   *
   * @param slot - Where to host the button; must lie inside the device's
   * key grid and not be a flow's home key.
   * @param definition - The button to mount.
   * @param actions - The sinks for the actions the definition declares, by
   * name; none for a button that declares none.
   * @throws RangeError when the slot is outside the key grid, or is the home
   * key of a flow, which is the flow's alone; or when an action the
   * definition declares has no sink, or a sink is given for an action it
   * does not declare.
   */
  place<State, Actions extends ActionShape = never>(
    slot: KeySlot,
    definition: ButtonDefinition<State, never, Actions>,
    actions?: ActionSinks,
  ): void;

  /**
   * Press a key down, the way a finger lands on it on the real deck.
   *
   * Nothing is delivered yet: the press is one event, decided and delivered
   * when the key comes up ({@link Simulator.up}). The moment is taken from
   * the simulator's clock, so a test that moves the clock between the two
   * calls chooses how long the key was held. A second `down` on a key still
   * down restarts the press.
   *
   * @param slot - The key that went down.
   */
  down(slot: KeySlot): void;

  /**
   * Release a key, the way a finger lifts off it on the real deck.
   *
   * The press is measured from the matching {@link Simulator.down} on the
   * clock against core's `LONG_PRESS_MS`: held for the threshold or longer it
   * is a hold, shorter a tap. If a flow is showing one of its keys at the
   * slot, the flow receives one tap by that key's name whatever the length,
   * and the frames for the surface it produces are queued for every slot it
   * changed. Otherwise the button hosted at the slot receives the tap or the
   * hold, and the frame for the description it emits is queued for the key.
   * A release of an empty slot, or of a blank slot of a borrowed region,
   * does nothing, as on a deck; nor does a release with no `down` before it.
   *
   * @param slot - The key that came up.
   */
  up(slot: KeySlot): void;

  /**
   * Click a key: the quick gesture, down and up at once.
   *
   * Equivalent to {@link Simulator.down} followed by {@link Simulator.up}
   * with no time between them, so the key always receives a tap: the flow
   * showing one of its keys at the slot receives it by the key's name, or
   * else the button hosted there receives it. A click on an empty slot, or
   * on a blank slot of a borrowed region, does nothing, as on a deck.
   *
   * @param slot - The key that was clicked.
   */
  click(slot: KeySlot): void;

  /**
   * What a key shows right now.
   *
   * @param slot - The key to read.
   * @returns The last frame the FIFO delivered to the key, or `undefined` for
   * a key nothing has reached yet, an empty slot, or a slot outside the key
   * grid (no `RangeError`, unlike {@link Simulator.place}).
   */
  displayed(slot: KeySlot): FrameDescription | undefined;

  /**
   * Turn a dial, the way a finger turns it on the real deck.
   *
   * The flow on the dial receives one `rotate` event carrying the ticks,
   * signed as the device signs them: clockwise positive. A fast turn on the
   * device arrives as one event with several ticks, so a driver that
   * batches turns within the device's 50 ms grid models it faithfully. A
   * turn of a dial no flow sits on does nothing, as on a deck without a
   * profile for it.
   *
   * @param dial - The dial, counted from the left starting at zero.
   * @param ticks - How far it turned: clockwise positive, counter-clockwise negative.
   */
  rotate(dial: number, ticks: number): void;

  /**
   * Press a dial down, the way a finger lands on it on the real deck.
   *
   * Nothing is delivered yet: the press is one event, decided and delivered
   * when the dial comes up ({@link Simulator.dialUp}). The moment is taken
   * from the simulator's clock. A second `dialDown` on a dial still down
   * restarts the press.
   *
   * @param dial - The dial, counted from the left starting at zero.
   */
  dialDown(dial: number): void;

  /**
   * Release a dial, the way a finger lifts off it on the real deck.
   *
   * The press is measured from the matching {@link Simulator.dialDown} on
   * the clock against core's `LONG_PRESS_MS`: the flow on the dial receives
   * one `hold` when it was held for the threshold or longer, one `press`
   * when shorter. A release of a dial no flow sits on does nothing, nor
   * does a release with no `dialDown` before it.
   *
   * @param dial - The dial, counted from the left starting at zero.
   */
  dialUp(dial: number): void;

  /**
   * Press and release a dial: the quick gesture, down and up at once.
   *
   * Equivalent to {@link Simulator.dialDown} followed by
   * {@link Simulator.dialUp} with no time between them, so the flow on the
   * dial always receives one `press` event. A press on a dial no flow sits
   * on does nothing.
   *
   * @param dial - The dial, counted from the left starting at zero.
   */
  pressDial(dial: number): void;

  /**
   * What the touch-strip slice above a dial shows right now.
   *
   * @param dial - The dial whose slice to read.
   * @returns The last frame the FIFO delivered to the slice, or `undefined`
   * for a slice nothing has reached yet, a dial no flow sits on, or a dial
   * the device lacks.
   */
  displayedSlice(dial: number): FrameDescription | undefined;

  /**
   * Whether the key at a slot is showing an effect rather than a still frame.
   *
   * @param slot - The key to ask about.
   * @returns `true` while the button there is showing an effect; `false` for
   * a still key, an empty slot, or a slot outside the key grid (no
   * `RangeError`, unlike {@link Simulator.place}).
   */
  isAnimating(slot: KeySlot): boolean;

  /**
   * Advance the deck to the current time: let the scheduler send the frames
   * that are due into the FIFO, refresh every source whose cadence has
   * passed, deliver every queued frame whose time has come, and tell
   * subscribers if any key changed.
   *
   * @returns How many ms until the simulator next has something to do (a
   * frame comes due in the scheduler or the FIFO, or a source is due a
   * refresh), or `undefined` when no key is animating, the FIFO is empty and
   * the layout has no sources.
   */
  tick(): number | undefined;

  /**
   * Wait for every source refresh a tick has started to deliver its event
   * to its key. What it delivered is then in the FIFO, shown by the next
   * tick. Resolves at once when no refresh is in flight.
   *
   * @returns Resolves once the refreshes have delivered.
   */
  settled(): Promise<void>;

  /** How many frames are still waiting in the FIFO. */
  readonly backlog: number;

  /**
   * Be told when the deck needs looking at: after a tick that changed what
   * some key shows, and when a source delivers to a key between ticks, so
   * that whatever drives the clock ticks again soon rather than sleeping
   * until the next cadence.
   *
   * @param listener - Called once per such moment.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void;
}

/** A frame on its way to a key. */
interface KeyImage {
  readonly key: string;
  readonly frame: FrameDescription;
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * The map key for a dial's strip slice. A slice shares the scheduler and the
 * FIFO with the keys, so it needs a name no slot can have.
 */
function sliceKey(dial: number): string {
  return `dial:${String(dial)}`;
}

/**
 * Create a simulated deck from a layout, connected to the sources and sinks
 * the caller supplies and to nothing else.
 *
 * Every placement in the layout is mounted as if by {@link Simulator.place},
 * with the stand-ins supplied for its sinks, so each button's first frame is already queued when this
 * returns, and every placement that names a source, key or flow, is
 * subscribed to the live source standing in for it, so a source's events
 * reach it as a press does. Each flow's first surface is queued too: its
 * strip slice, or its home key and whatever it lays over its region. The
 * sources are polled from {@link Simulator.tick}; nothing is refreshed until
 * the first tick.
 *
 * A source nothing stands in for is never polled, and a sink nothing stands
 * in for does nothing, so a caller that supplies nothing reaches no real
 * app. A test that wants the keys fed and the actions recorded makes every
 * stand-in at once with `@liquideck/testing`'s `createStandIns` and spreads
 * them in:
 *
 * @example
 * ```ts
 * const standIns = createStandIns(layout);
 * const simulator = createSimulator({ layout, now: () => clock.now, ...standIns });
 * ```
 *
 * @param options - The layout to simulate and, optionally, the clock, the
 * live sources for the sources it names and the sinks for those it binds.
 * @returns A deck model showing the layout once its first tick delivers.
 * @throws RangeError when a placement's slot is outside the device's key grid, two placements
 * name the same slot, a supplied source has a name the layout never feeds
 * anything from, a flow's dial, home or region fails the checks core's
 * `bindActions` makes, or sinks are supplied for a dial or home no flow
 * sits on or a slot no button sits on.
 *
 * @public
 */
export function createSimulator(options: SimulatorOptions): Simulator {
  return mountSimulator(options, undefined);
}

/**
 * Create the simulated deck the dev run shows: the layout connected to its
 * own sources and sinks wherever none were supplied, as the real deck
 * mounts it. Only the page the `liquideck-simulator` command serves calls
 * this; it is not exported from the package, so a test cannot reach a real
 * app through it.
 *
 * @param options - As for {@link createSimulator}.
 * @param secretStore - The user's secret store, as the page reaches it, which
 * the layout's own sources read the secrets they declare from.
 * @returns A deck model showing the layout once its first tick delivers.
 * @throws RangeError for the layout's own faults, as {@link createSimulator}
 * does.
 */
export function createDevSimulator(options: SimulatorOptions, secretStore: SecretStore): Simulator {
  return mountSimulator(options, { secretStore });
}

/** The table with every sink replaced by one that does nothing, at the same names. */
function unconnected(sinks: ActionSinks): ActionSinks {
  return Object.fromEntries(
    Object.entries(sinks).map(([name, entry]: [string, ActionSink | ActionSinks]) => [name, typeof entry === "function" ? doNothing : unconnected(entry)]),
  );
}

/** A sink nobody supplied, off the dev run: the action goes nowhere. */
function doNothing(): void {
  // Nothing: see `SimulatorOptions.actions`.
}

/** How a placement is named for its stand-in: by slot, by dial or by home key. */
function placementAddress(placement: Placement): string {
  if ("slot" in placement) {
    return `slot ${slotKey(placement.slot)}`;
  }
  return "dial" in placement ? `dial ${String(placement.dial)}` : `home ${slotKey(placement.home)}`;
}

/** The placement a stand-in names, in the same form as {@link placementAddress}. */
function standInAddress(standIn: ActionStandIn): string {
  if ("slot" in standIn) {
    return `slot ${slotKey(standIn.slot)}`;
  }
  return "dial" in standIn ? `dial ${String(standIn.dial)}` : `home ${slotKey(standIn.home)}`;
}

/**
 * Mount the layout, connected to the supplied sources and sinks, and where
 * none were supplied to the layout's own, reading the given secret store,
 * when `dev` is set (the dev run) or to nothing when it is not.
 */
function mountSimulator(options: SimulatorOptions, dev: { readonly secretStore: SecretStore } | undefined): Simulator {
  const connectLayout = dev !== undefined;
  const device = deviceFacts(options.layout.device);
  const now = options.now ?? (() => performance.now());
  const buttons = new Map<string, Button>();
  const shown = new Map<string, FrameDescription>();
  const fifo = createImageFifo<KeyImage>(KEY_IMAGE_MS);
  const listeners = new Set<() => void>();
  /** The time of the tick in progress, so the scheduler's sink enqueues at it. */
  let ticking = 0;
  const scheduler = createRenderScheduler({
    sink: (key, frame) => {
      fifo.enqueue({ key, frame }, ticking);
    },
  });

  function assertInGrid(slot: KeySlot): void {
    const { rows, columns } = device.keys;
    const inGrid =
      Number.isInteger(slot.row) &&
      Number.isInteger(slot.column) &&
      slot.row >= 0 &&
      slot.row < rows &&
      slot.column >= 0 &&
      slot.column < columns;
    if (!inGrid) {
      throw new RangeError(
        `Slot ${slotKey(slot)} is outside the ${String(columns)}x${String(rows)} key grid of the ${device.name}.`,
      );
    }
  }

  /**
   * Hand a description to the scheduler and let it send what the budget
   * allows right away, so a still frame enters the FIFO at the moment it is
   * emitted, as the plugin's does; the budget still decides, so an effect's
   * pace is unchanged.
   */
  function show(key: string, description: ReturnType<Button["render"]>): void {
    scheduler.show(key, description);
    ticking = now();
    scheduler.tick(ticking);
  }

  const overlay = createOverlay(options.layout);
  const supplied = new Set((options.actions ?? []).map(standInAddress));
  const actions = new Map(
    [...bindActions(options.layout, options.actions, options.sinkLog === undefined ? {} : { log: options.sinkLog })].map(([placement, sinks]) => [
      placement,
      connectLayout || supplied.has(placementAddress(placement)) ? sinks : unconnected(sinks),
    ]),
  );
  /** The flow placements on keys, by their home key, to refuse a button there. */
  const homes = new Set([...actions.keys()].flatMap((placement) => ("home" in placement ? [slotKey(placement.home)] : [])));

  /**
   * Show a button's description on its slot, unless a flow is borrowing the
   * slot: a covered button keeps its state and is drawn when the slot is
   * given back.
   */
  function showButton(slot: KeySlot, description: RenderDescription): void {
    if (overlay.at(slot) === undefined) {
      show(slotKey(slot), description);
    }
  }

  function place(slot: KeySlot, definition: ButtonDefinition<unknown, unknown, ActionShape>, sinks?: ActionSinks): void {
    assertInGrid(slot);
    const key = slotKey(slot);
    if (homes.has(key)) {
      throw new RangeError(`Slot ${key} is a flow's home key; no button can be placed on it.`);
    }
    const button = createButton(definition, sinks);
    buttons.set(key, button);
    if (overlay.at(slot) === undefined) {
      scheduler.forget(key);
    }
    showButton(slot, button.render());
  }

  const taken = new Set<string>();
  for (const placement of options.layout.keys) {
    const key = slotKey(placement.slot);
    if (taken.has(key)) {
      throw new RangeError(`Slot ${key} is placed twice in the layout.`);
    }
    taken.add(key);
    // `bindActions` maps every key placement, so a key with no actions is
    // bound to an empty table rather than missing.
    place(placement.slot, placement.button, actions.get(placement));
  }

  function notify(): void {
    for (const listener of listeners) {
      listener();
    }
  }

  /** The live flow on each dial, by dial index. */
  const flows = new Map<number, Flow>();
  /** The live flow on each home key, by its placement. */
  const regionFlows = new Map<RegionPlacement, Flow>();
  /** Show a flow's surface: its strip frame on the slice above its dial. */
  function showFlow(dial: number, surface: FlowSurface): void {
    if (surface.strip !== undefined) {
      show(sliceKey(dial), surface.strip);
    }
  }
  /**
   * Show a flow's surface on keys: every slot the overlay says, and for a
   * slot given back the button underneath as it is now, or a blank key.
   */
  function showOnKeys(placement: RegionPlacement, surface: FlowSurface): void {
    for (const { slot, frame } of overlay.apply(placement, surface)) {
      const key = slotKey(slot);
      show(key, frame ?? buttons.get(key)?.render() ?? BLANK_KEY);
    }
  }
  for (const [placement, sinks] of actions) {
    if ("slot" in placement) {
      // A key placement: its button was mounted with these sinks above.
      continue;
    }
    const flow = createFlow(placement.flow, sinks);
    if ("dial" in placement) {
      flows.set(placement.dial, flow);
      showFlow(placement.dial, flow.surface());
    } else {
      regionFlows.set(placement, flow);
      showOnKeys(placement, flow.surface());
    }
  }

  // Off the dev run only a supplied source is polled; the client core
  // makes for any other is dropped unrefreshed, so nothing is ever fetched.
  const given = new Set<Source<unknown>>(options.sources);
  const bound = new Map(
    [...bindSources(options.layout, options.sources, dev === undefined ? {} : { secretStore: dev.secretStore })].filter(
      ([, source]) => connectLayout || given.has(source),
    ),
  );
  const poller = createSourcePoller(bound.values());
  for (const [placement, source] of bound) {
    if ("slot" in placement) {
      const { slot } = placement;
      source.subscribe((event) => {
        const button = buttons.get(slotKey(slot));
        if (button !== undefined) {
          showButton(slot, button.deliver(event));
          notify();
        }
      });
    } else if ("home" in placement) {
      source.subscribe((event) => {
        const flow = regionFlows.get(placement);
        if (flow !== undefined) {
          showOnKeys(placement, flow.deliver(event));
          notify();
        }
      });
    } else {
      source.subscribe((event) => {
        const flow = flows.get(placement.dial);
        if (flow !== undefined) {
          showFlow(placement.dial, flow.deliver(event));
          notify();
        }
      });
    }
  }

  /** The smaller of two waits, where `undefined` means nothing to wait for. */
  function soonest(a: number | undefined, b: number | undefined): number | undefined {
    if (a === undefined) {
      return b;
    }
    return b === undefined ? a : Math.min(a, b);
  }

  /** When each key now down went down, on the clock, by slot. */
  const keyDowns = new Map<string, number>();
  /** When each dial now down went down, on the clock, by dial index. */
  const dialDowns = new Map<number, number>();

  /**
   * Deliver a finished press on a key: to the flow borrowing the slot as a
   * tap by the key's name whatever the gesture (a hold on a flow's key is
   * not delivered yet), or else to the button hosted there as the gesture.
   */
  function pressKey(slot: KeySlot, gesture: "tap" | "hold"): void {
    const held = overlay.at(slot);
    if (held !== undefined) {
      const flow = regionFlows.get(held.placement);
      if (held.key !== undefined && flow !== undefined) {
        showOnKeys(held.placement, flow.deliver({ type: "tap", key: held.key }));
      }
      return;
    }
    const button = buttons.get(slotKey(slot));
    if (button === undefined) {
      return;
    }
    showButton(slot, button.deliver({ type: gesture }));
  }

  /** Deliver a finished press on a dial to the flow sitting on it, if any. */
  function pressOnDial(dial: number, gesture: "press" | "hold"): void {
    const flow = flows.get(dial);
    if (flow !== undefined) {
      showFlow(dial, flow.deliver({ type: gesture }));
    }
  }

  return {
    device,
    place,
    down(slot) {
      keyDowns.set(slotKey(slot), now());
    },
    up(slot) {
      const key = slotKey(slot);
      const since = keyDowns.get(key);
      if (since === undefined) {
        return;
      }
      keyDowns.delete(key);
      pressKey(slot, isLongPress(now() - since) ? "hold" : "tap");
    },
    click(slot) {
      pressKey(slot, "tap");
    },
    displayed: (slot) => shown.get(slotKey(slot)),
    rotate(dial, ticks) {
      const flow = flows.get(dial);
      if (flow !== undefined && ticks !== 0) {
        showFlow(dial, flow.deliver({ type: "rotate", ticks }));
      }
    },
    dialDown(dial) {
      dialDowns.set(dial, now());
    },
    dialUp(dial) {
      const since = dialDowns.get(dial);
      if (since === undefined) {
        return;
      }
      dialDowns.delete(dial);
      pressOnDial(dial, isLongPress(now() - since) ? "hold" : "press");
    },
    pressDial(dial) {
      pressOnDial(dial, "press");
    },
    displayedSlice: (dial) => shown.get(sliceKey(dial)),
    isAnimating: (slot) => scheduler.isAnimating(slotKey(slot)),
    tick() {
      ticking = now();
      const scheduled = scheduler.tick(ticking);
      const polled = poller.tick(ticking);
      const delivered = fifo.drain(ticking);
      for (const { key, frame } of delivered) {
        shown.set(key, frame);
      }
      if (delivered.length > 0) {
        notify();
      }
      const due = fifo.nextDue();
      const queued = due === undefined ? undefined : Math.max(0, due - ticking);
      return soonest(soonest(scheduled, queued), polled);
    },
    settled: () => poller.settled(),
    get backlog() {
      return fifo.pending;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
