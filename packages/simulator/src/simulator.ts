/**
 * The simulator's deck model: a Stream Deck in memory.
 *
 * Like every surface it talks to buttons through two channels only: input
 * events in, render descriptions out. It adds what a surface with a physical
 * layout needs on top of that: slots to host buttons at, core's render
 * scheduler to turn descriptions into paced frames, and the image FIFO
 * between a frame and the key that shows it. A key the layout feeds from a
 * source receives that source's events as input too, from the live source
 * supplied at creation or, failing that, from the definition mounted as the
 * real client, and the model polls those sources on its clock through
 * core's poller, as the real deck does: a source is refreshed at the first
 * tick and then once per cadence, so `pnpm run dev` shows live data with
 * nobody calling `refresh`. A flow the layout places on a dial is mounted
 * with its sinks, the supplied stand-ins or the layout's own, receives the
 * dial's turns and presses as events, and shows its surface on the strip
 * slice above the dial through the same scheduler and FIFO as a key image.
 * A flow the layout places on a home key with a region is mounted the same
 * way and fed from its source like a key; its keys are laid over the region
 * through core's overlay, so a click on the region reaches the flow by the
 * key's name while the buttons underneath stay mounted, fed and undrawn
 * until the flow gives their slots back. The model has no screen; the
 * viewer draws it, and a test reads it directly.
 *
 * The scheduler and the FIFO play different parts. The scheduler is the
 * plugin's side: it holds the frame budget and decides when a frame goes
 * out. The FIFO is the Stream Deck app's side: it takes whatever it is given,
 * one image per service time, and never drops one. With the scheduler doing
 * its job the FIFO is always nearly empty; if the scheduler ever over-sent,
 * the FIFO would show it as lag, exactly as the device would.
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
} from "@liquideck/core";
import type {
  ActionStandIn,
  Button,
  ButtonDefinition,
  DeckLayout,
  DeviceFacts,
  Flow,
  FlowSurface,
  FrameDescription,
  KeySlot,
  RegionPlacement,
  RenderDescription,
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
   * Live sources standing in for source definitions the layout names,
   * matched by name, such as a mock in a test. A definition no supplied
   * source stands in for is mounted as the real client. The simulator polls
   * every bound source, supplied or mounted, on its clock.
   */
  readonly sources?: readonly Source<unknown>[];
  /**
   * Sinks standing in for those the layout binds to a flow, by its dial or
   * home key, such as recorders in a test. A flow no stand-in names fires
   * the layout's own sinks.
   */
  readonly actions?: readonly ActionStandIn[];
}

/**
 * A deck in memory: slots that host buttons, and keys that show what the
 * buttons emit once the scheduler has sent it and the image FIFO delivered it.
 *
 * Input goes in through {@link Simulator.click}; what each key shows comes out
 * through {@link Simulator.displayed}. Between them a description becomes
 * frames in the scheduler, each frame waits in the FIFO like a real key
 * image, and {@link Simulator.tick} moves both along.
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
   * occupied slot replaces the button there with a fresh mount.
   *
   * @param slot - Where to host the button; must lie inside the device's
   * key grid and not be a flow's home key.
   * @param definition - The button to mount.
   * @throws RangeError when the slot is outside the key grid, or is the home
   * key of a flow, which is the flow's alone.
   */
  place<State>(slot: KeySlot, definition: ButtonDefinition<State>): void;

  /**
   * Click a key, the way a finger presses it on the real deck.
   *
   * If a flow is showing one of its keys at the slot, the flow receives one
   * tap by that key's name and the frames for the surface it produces are
   * queued for every slot it changed. Otherwise the button hosted at the
   * slot receives one tap, and the frame for the description it emits is
   * queued for the key. A click on an empty slot, or on a blank slot of a
   * borrowed region, does nothing, as on a deck.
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
   * Press and release a dial.
   *
   * The flow on the dial receives one `press` event. A press on a dial no
   * flow sits on does nothing.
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
 * Create a simulated deck from a layout.
 *
 * Every placement in the layout is mounted as if by {@link Simulator.place},
 * so each button's first frame is already queued when this returns, and
 * every placement that names a source, key or flow, is subscribed to the
 * live source standing in for it, so a source's events reach it as a click
 * does. Each flow's first surface is queued too: its strip slice, or its
 * home key and whatever it lays over its region. The sources are polled
 * from {@link Simulator.tick}; nothing is refreshed until the first tick.
 *
 * @param options - The layout to simulate and, optionally, the clock and the
 * live sources.
 * @returns A deck model showing the layout once its first tick delivers.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, two placements name the same slot, a supplied source has a name
 * the layout never feeds anything from, a flow's dial, home or region fails
 * the checks core's `bindActions` makes, or sinks are supplied for a dial or
 * home no flow sits on.
 *
 * @public
 */
export function createSimulator(options: SimulatorOptions): Simulator {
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
  const actions = bindActions(options.layout, options.actions);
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

  function place(slot: KeySlot, definition: ButtonDefinition<unknown>): void {
    assertInGrid(slot);
    const key = slotKey(slot);
    if (homes.has(key)) {
      throw new RangeError(`Slot ${key} is a flow's home key; no button can be placed on it.`);
    }
    const button = createButton(definition);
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
    place(placement.slot, placement.button);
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
    const flow = createFlow(placement.flow, sinks);
    if ("dial" in placement) {
      flows.set(placement.dial, flow);
      showFlow(placement.dial, flow.surface());
    } else {
      regionFlows.set(placement, flow);
      showOnKeys(placement, flow.surface());
    }
  }

  const bound = bindSources(options.layout, options.sources);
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

  return {
    device,
    place,
    click(slot) {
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
      showButton(slot, button.deliver({ type: "tap" }));
    },
    displayed: (slot) => shown.get(slotKey(slot)),
    rotate(dial, ticks) {
      const flow = flows.get(dial);
      if (flow !== undefined && ticks !== 0) {
        showFlow(dial, flow.deliver({ type: "rotate", ticks }));
      }
    },
    pressDial(dial) {
      const flow = flows.get(dial);
      if (flow !== undefined) {
        showFlow(dial, flow.deliver({ type: "press" }));
      }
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
