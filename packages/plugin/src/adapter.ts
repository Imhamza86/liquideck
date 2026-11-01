/**
 * The deck adapter: a user project's layout hosted on a Stream Deck.
 *
 * Like every surface it talks to buttons through two channels only: input
 * events in, render descriptions out. On the real deck the input channel is
 * the key going down and up, which this module turns into one tap, and the
 * output channel is a key image. Every description goes through core's render
 * scheduler, which holds the deck's frame budget and turns it into paced
 * frames; each frame is rendered with core's key renderer and sent through
 * the {@link DeckSdk} seam. The scheduler is ticked from a timer whenever it
 * has something due, so a pulsing key is redrawn at the scheduler's pace and
 * a still key is drawn once.
 *
 * Flows are hosted the same way on dials: a dial's turn is one `rotate`
 * event with the ticks the app batched into it, a dial going down and up is
 * one `press`, and the flow's surface is the image on the strip slice above
 * the dial, sent through the same scheduler and rendered with core's slice
 * renderer. A flow's actions reach the sinks the layout bound to them; the
 * deck supplies no stand-ins. A flow on keys is hosted by its home key and
 * region: the adapter tracks which app context shows each slot, resolves
 * what a slot shows through core's overlay (the flow's frame while it
 * borrows the slot, the button underneath otherwise), and routes a key-up
 * on a borrowed slot to the flow by the name of the key shown there. A
 * covered button stays mounted and fed and is simply not drawn.
 *
 * The adapter hosts by coordinates, not by device: a placement at row 0,
 * column 0 is drawn on whichever key the app reports at that position, on
 * whatever device the user put the profile on. The layout's device decides
 * the key grid the placements must fit and the key image size; a device the
 * app reports that core has no facts for is logged once and otherwise
 * treated the same.
 *
 * The adapter owns the buttons. Each placement in the layout is mounted once,
 * when the layout is, and lives for the life of the plugin; a slot appearing
 * or disappearing only changes which app context, if any, currently shows
 * that button. So a button's state survives a page or profile switch, and is
 * lost only when the plugin process ends, which is also when the app blanks
 * the deck.
 *
 * The adapter also owns the deck's sources. Each source definition the layout
 * names is mounted as the real client, and core's poller refreshes it on its
 * cadence from the same timer that paces the scheduler, visible or not, so a
 * key that reappears shows current data. What a source delivers goes to its
 * button and, when the button's slot is on screen, to the key.
 */

import {
  BLANK_KEY,
  bindActions,
  bindSources,
  createButton,
  createFlow,
  createOverlay,
  createRenderScheduler,
  createSourcePoller,
  deviceFacts,
  isDeviceType,
  placedSlots,
  renderKeyImage,
  renderSliceImage,
} from "@liquideck/core";
import type { Button, DeckLayout, Flow, FlowSurface, KeySlot, RegionPlacement, RenderDescription, SourceLog } from "@liquideck/core";

import type { DeckSdk, SlotAppearance } from "./sdk.js";

/**
 * The clock and timer the adapter paces frames with.
 *
 * The runtime uses the real ones; a test passes its own so the scheduler's
 * ticks happen at the times the test chooses.
 */
export interface Ticker {
  /** The current time in ms, on any monotonic clock. */
  readonly now: () => number;
  /**
   * Run a callback after a delay. Takes the delay in ms and what to run,
   * and returns a function that cancels the callback if it has not run.
   */
  readonly after: (ms: number, callback: () => void) => () => void;
}

/** The real clock and timer. */
const REAL_TICKER: Ticker = {
  now: () => performance.now(),
  after: (ms, callback) => {
    const handle = setTimeout(callback, ms);
    return () => {
      clearTimeout(handle);
    };
  },
};

/**
 * Choices for mounting a layout.
 */
export interface MountOptions {
  /**
   * Where a failed image command is reported.
   *
   * The deck's `setImage` can reject after the event that caused it has
   * already been handled, so the adapter cannot throw; it reports instead.
   * Defaults to `console.error`.
   */
  readonly report?: (error: unknown) => void;
  /**
   * Where notes about the deck go, such as a device type core has no facts
   * for. Defaults to `console.warn`.
   */
  readonly log?: (message: string) => void;
  /**
   * Where the sources' log lines go: one per refresh, data or failure with
   * its cause. Defaults to the console, as core's source base does.
   */
  readonly sourceLog?: SourceLog;
  /**
   * The clock and timer that pace the render scheduler and the source
   * poller. Defaults to `performance.now` and `setTimeout`.
   */
  readonly ticker?: Ticker;
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Check that every placement in a layout sits on a distinct slot inside the
 * device's key grid.
 *
 * @param layout - The layout to check.
 * @throws RangeError naming the first offending slot.
 */
function assertValidLayout(layout: DeckLayout): void {
  const device = deviceFacts(layout.device);
  const { rows, columns } = device.keys;
  const taken = new Set<string>();
  for (const { slot } of layout.keys) {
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
    const key = slotKey(slot);
    if (taken.has(key)) {
      throw new RangeError(`Slot ${key} is placed twice in the layout.`);
    }
    taken.add(key);
  }
}

/**
 * Host a layout on a deck.
 *
 * Mounts one live button per placement and one live source per definition
 * the layout names, then listens to the deck: when a key slot with a
 * placement appears its button's current look is shown on it, and each
 * key-down/key-up pair on it becomes one tap, whose resulting description is
 * shown in turn. The sources are polled on their cadences from the moment
 * the layout is mounted; each event goes to the bound button and its look is
 * shown on the key if the slot is on screen. Showing goes through the render
 * scheduler, so an effect keeps the key animating until the slot disappears
 * or the button emits a still frame. A dial slot with a flow placed on it
 * shows the flow's surface on its strip slice, and each turn and each
 * dial-down/dial-up pair on it becomes a `rotate` or a `press` for the flow.
 * A key slot a flow on keys uses, its home or one of its region, shows what
 * the overlay says is there, and a tap on it reaches the flow by its key's
 * name, or the button underneath when the slot is not borrowed. Slots
 * without a placement and slots inside multi-actions are left alone.
 *
 * @param sdk - The deck, real or fake.
 * @param layout - The user project's layout.
 * @param options - Where to report failed image commands, where logs go, and
 * the ticker.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, two placements name the same slot, or a flow's dial, home or region
 * fails the checks core's `bindActions` makes.
 */
export function mountLayout(sdk: DeckSdk, layout: DeckLayout, options: MountOptions = {}): void {
  assertValidLayout(layout);
  const device = deviceFacts(layout.device);
  const report =
    options.report ??
    ((error: unknown) => {
      console.error(error);
    });
  const log =
    options.log ??
    ((message: string) => {
      console.warn(message);
    });

  /** The live button for each placed slot. */
  const buttons = new Map<string, Button>();
  for (const placement of layout.keys) {
    buttons.set(slotKey(placement.slot), createButton(placement.button));
  }

  /** The live flow for each dial a flow is placed on. */
  const flows = new Map<number, Flow>();
  /** The live flow for each flow placed on keys, by its placement. */
  const regionFlows = new Map<RegionPlacement, Flow>();
  for (const [placement, sinks] of bindActions(layout)) {
    const flow = createFlow(placement.flow, sinks);
    if ("dial" in placement) {
      flows.set(placement.dial, flow);
    } else {
      regionFlows.set(placement, flow);
    }
  }
  const overlay = createOverlay(layout);
  // Each flow on keys holds its slots from the start, so a slot that appears
  // shows what the flow shows there, not the button it covers.
  for (const [placement, flow] of regionFlows) {
    overlay.apply(placement, flow.surface());
  }
  /** Every key slot the layout uses, as `slotKey`s: the only ones the adapter draws on. */
  const placed = new Set(placedSlots(layout).map(slotKey));

  /** The app context currently showing each placed slot, by `slotKey`, while it is on screen. */
  const contextOf = new Map<string, string>();
  /** The slot each visible key context shows. */
  const slotOf = new Map<string, KeySlot>();

  /** The flow each visible dial context currently shows. */
  const shownFlows = new Map<string, Flow>();

  /** Contexts whose key or dial is currently held down. */
  const pressed = new Set<string>();

  /** Device types the app has reported that core has no facts for, each noted once. */
  const unknownDevices = new Set<number>();

  const ticker = options.ticker ?? REAL_TICKER;
  const scheduler = createRenderScheduler({
    sink: (context, frame) => {
      if (shownFlows.has(context)) {
        sdk.setFeedback(context, renderSliceImage(frame, device.strip.sliceWidth, device.strip.sliceHeight)).catch(report);
      } else {
        sdk.setImage(context, renderKeyImage(frame, device.keyImageSize)).catch(report);
      }
    },
  });

  const bound = bindSources(layout, [], options.sourceLog === undefined ? {} : { log: options.sourceLog });
  const poller = createSourcePoller(bound.values(), { report });

  /** Cancels the pending tick, if one is scheduled. */
  let cancelTick: (() => void) | undefined;

  /**
   * Tick the scheduler and the poller now and arrange the next tick for when
   * either next has something due. One timer at a time, however many events
   * arrive.
   */
  function pump(): void {
    cancelTick?.();
    cancelTick = undefined;
    const now = ticker.now();
    const waits = [scheduler.tick(now), poller.tick(now)].filter((wait) => wait !== undefined);
    if (waits.length > 0) {
      cancelTick = ticker.after(Math.min(...waits), pump);
    }
  }

  /**
   * What a placed slot shows right now: the flow's frame while a flow holds
   * the slot, otherwise the button there as it is now, or a blank key for a
   * region slot with nothing under it.
   */
  function lookOf(slot: KeySlot): RenderDescription {
    return overlay.at(slot)?.frame ?? buttons.get(slotKey(slot))?.render() ?? BLANK_KEY;
  }

  /** Draw a slot's current look on the context showing it, if it is on screen. */
  function draw(slot: KeySlot): void {
    const context = contextOf.get(slotKey(slot));
    if (context !== undefined) {
      scheduler.show(context, lookOf(slot));
    }
  }

  /** A button emitted: draw it unless a flow is borrowing its slot. */
  function showButton(slot: KeySlot): void {
    if (overlay.at(slot) === undefined) {
      draw(slot);
      pump();
    }
  }

  /** A flow on keys produced a surface: lay it over the deck and draw every slot it changed. */
  function showOnKeys(placement: RegionPlacement, surface: FlowSurface): void {
    for (const { slot } of overlay.apply(placement, surface)) {
      draw(slot);
    }
    pump();
  }

  /** Show a flow's surface on the slice of the dial a context stands for. */
  function showFlow(context: string, flow: Flow, surface: FlowSurface): void {
    shownFlows.set(context, flow);
    if (surface.strip !== undefined) {
      scheduler.show(context, surface.strip);
      pump();
    }
  }

  for (const [placement, source] of bound) {
    if ("slot" in placement) {
      const button = buttons.get(slotKey(placement.slot));
      if (button === undefined) {
        continue;
      }
      source.subscribe((event) => {
        button.deliver(event);
        showButton(placement.slot);
      });
    } else if ("home" in placement) {
      const flow = regionFlows.get(placement);
      if (flow === undefined) {
        continue;
      }
      source.subscribe((event) => {
        showOnKeys(placement, flow.deliver(event));
      });
    } else {
      const flow = flows.get(placement.dial);
      if (flow === undefined) {
        continue;
      }
      source.subscribe((event) => {
        const surface = flow.deliver(event);
        for (const [context, visible] of shownFlows) {
          if (visible === flow) {
            showFlow(context, flow, surface);
          }
        }
      });
    }
  }

  sdk.listen({
    slotAppeared(slot: SlotAppearance) {
      if (!isDeviceType(slot.deviceType) && !unknownDevices.has(slot.deviceType)) {
        unknownDevices.add(slot.deviceType);
        log(
          `The Stream Deck app reports a device of type ${String(slot.deviceType)}, which LiquiDeck has no facts for; hosting its keys by the coordinates the app reports, with ${device.name} key images.`,
        );
      }
      if (slot.coordinates === undefined) {
        return;
      }
      if (slot.controller === "Encoder") {
        const flow = flows.get(slot.coordinates.column);
        if (flow !== undefined) {
          showFlow(slot.context, flow, flow.surface());
        }
        return;
      }
      const key = slotKey(slot.coordinates);
      if (!placed.has(key)) {
        return;
      }
      contextOf.set(key, slot.context);
      slotOf.set(slot.context, slot.coordinates);
      draw(slot.coordinates);
      pump();
    },
    slotDisappeared(context) {
      const slot = slotOf.get(context);
      if (slot !== undefined && contextOf.get(slotKey(slot)) === context) {
        contextOf.delete(slotKey(slot));
      }
      slotOf.delete(context);
      shownFlows.delete(context);
      pressed.delete(context);
      scheduler.forget(context);
      pump();
    },
    keyDown(context) {
      if (slotOf.has(context)) {
        pressed.add(context);
      }
    },
    keyUp(context) {
      if (!pressed.delete(context)) {
        return;
      }
      const slot = slotOf.get(context);
      if (slot === undefined) {
        return;
      }
      const held = overlay.at(slot);
      if (held !== undefined) {
        // The flow's key, by name; a blank slot of a borrowed region swallows the tap.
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
      button.deliver({ type: "tap" });
      showButton(slot);
    },
    dialRotated(context, ticks) {
      const flow = shownFlows.get(context);
      if (flow !== undefined && ticks !== 0) {
        showFlow(context, flow, flow.deliver({ type: "rotate", ticks }));
      }
    },
    dialDown(context) {
      if (shownFlows.has(context)) {
        pressed.add(context);
      }
    },
    dialUp(context) {
      if (!pressed.delete(context)) {
        return;
      }
      const flow = shownFlows.get(context);
      if (flow === undefined) {
        return;
      }
      showFlow(context, flow, flow.deliver({ type: "press" }));
    },
  });

  // Start polling now, slots or no slots: a key's data should be current by
  // the time its slot appears.
  pump();
}
