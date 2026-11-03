/**
 * The plugin's surface: a running deck hosted on a Stream Deck.
 *
 * The deck does the thinking; this module carries the device's events to it
 * and its frames back, through the {@link DeckSdk} seam, and keeps the two
 * clocks together. Each slot the app shows is matched to a control of the
 * deck by its coordinates: a key's row and column, a dial's number. A key
 * or dial going down and coming up is passed on as it happens; the deck
 * measures the press on its own clock and decides tap or hold, so a press
 * means the same here as in a test. A slot's settings name the deck page
 * the profile placed it on, so the first slot of a page to appear tells the
 * deck the device flipped. A device connecting is a replug.
 *
 * Frames are drawn when something changed and on a timer otherwise: on the
 * frame tick while a tree moves, else when the deck says something next
 * falls due. Each frame holds only the controls whose image changed, and
 * each is sent once, so a still deck sends nothing and the app's image
 * queue never backs up. What the deck refuses at a press is logged and the
 * plugin goes on; a surface on the device has no author to throw to.
 */

import { FRAME_MS, mountDeck, controlId, type Control, type Deck, type MountedDeck, type World } from "@liquideck/core/next";

import type { DeckListeners, DeckSdk, SlotAppearance } from "./sdk.js";

/**
 * How a deck is hosted.
 */
export interface HostOptions {
  /** Where the deck's runs, fetches and connections go. */
  readonly world: World;
  /** Where a refusal at a press, a failed run or a failed image command is logged. */
  readonly log: (line: string, cause?: unknown) => void;
  /** The wall clock, in milliseconds since the epoch. Defaults to `Date.now`. */
  readonly now?: () => number;
  /**
   * How a frame is scheduled: call `fire` after `ms`, and return how to
   * cancel. Defaults to `setTimeout`. A test hands in its own to drive time.
   */
  readonly setTimer?: (fire: () => void, ms: number) => () => void;
}

/**
 * A deck hosted on a Stream Deck.
 */
export interface HostedDeck {
  /** The running deck, for inspection. */
  readonly deck: MountedDeck;
  /** Stop the deck and the frame timer. */
  stop(): void;
}

/** The control a slot stands for, from its coordinates, or `undefined` for a slot the deck has no control at. */
function controlOf(slot: SlotAppearance): Control | undefined {
  if (slot.coordinates === undefined) return undefined;
  const { row, column } = slot.coordinates;
  if (slot.controller === "Keypad") return { kind: "key", row, column };
  const dial = column + 1;
  return dial === 1 || dial === 2 || dial === 3 || dial === 4 || dial === 5 || dial === 6 ? { kind: "slice", dial } : undefined;
}

/**
 * Host a deck on a Stream Deck: mount it and start listening.
 *
 * @param sdk - The deck, real or fake.
 * @param deck - The user project's deck.
 * @param options - The world, the log, and the clock and timer when not the real ones.
 * @returns The hosted deck.
 * @throws What `mountDeck` refuses: the deck's own faults, found before anything is drawn.
 */
export function hostDeck(sdk: DeckSdk, deck: Deck, options: HostOptions): HostedDeck {
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? ((fire, ms) => {
    const handle = setTimeout(fire, ms);
    return () => { clearTimeout(handle); };
  });
  /** The control each visible slot stands for, by context. */
  const controls = new Map<string, Control>();
  /** The visible slot showing each control, by control id. */
  const contexts = new Map<string, string>();
  let cancel: (() => void) | undefined;
  let stopped = false;

  const running = mountDeck(deck, {
    at: new Date(now()),
    world: options.world,
    log: (line) => { options.log(line); },
    changed: () => { schedule(0); },
  });

  /** Draw a frame after `ms`, unless one is already due sooner. */
  function schedule(ms: number): void {
    if (stopped) return;
    cancel?.();
    cancel = setTimer(draw, ms);
  }

  /** Move the deck clock to the wall clock. */
  function sync(): void {
    running.advanceTo(new Date(now()));
  }

  /** Send the deck's frame to the device, and decide when to draw next. */
  function draw(): void {
    cancel = undefined;
    if (stopped) return;
    sync();
    const frame = running.frame();
    for (const { control, image } of frame.changed) {
      const context = contexts.get(controlId(control));
      if (context === undefined) continue;
      const sent = control.kind === "key" ? sdk.setImage(context, image) : sdk.setFeedback(context, image);
      sent.catch((error: unknown) => { options.log(`Failed to set the image of ${controlId(control)}`, error); });
    }
    const next = frame.moving ? now() + FRAME_MS : running.nextDue()?.getTime();
    if (next !== undefined) schedule(Math.max(0, next - now()));
  }

  /** Give the deck an input, logging what it refuses, then draw. */
  function input(what: string, deliver: () => void): void {
    sync();
    try {
      deliver();
    } catch (error: unknown) {
      options.log(`${what} was refused`, error);
    }
    schedule(0);
  }

  const listeners: DeckListeners = {
    slotAppeared(slot) {
      const control = controlOf(slot);
      if (control === undefined) return;
      controls.set(slot.context, control);
      contexts.set(controlId(control), slot.context);
      input(`Showing the page ${JSON.stringify(slot.page ?? "")}`, () => {
        if (slot.page !== undefined && slot.page !== running.page) running.pageShown(slot.page);
        running.appeared(control);
      });
    },
    slotDisappeared(context) {
      const control = controls.get(context);
      controls.delete(context);
      if (control === undefined) return;
      if (contexts.get(controlId(control)) === context) contexts.delete(controlId(control));
      running.disappeared(control);
    },
    keyDown(context) {
      const control = controls.get(context);
      if (control?.kind === "key") input("A key going down", () => { running.keyDown(control.row, control.column); });
    },
    keyUp(context) {
      const control = controls.get(context);
      if (control?.kind === "key") input("A key coming up", () => { running.keyUp(control.row, control.column); });
    },
    dialRotated(context, ticks) {
      const control = controls.get(context);
      if (control?.kind === "slice") input("A dial turning", () => { running.dialTurn(control.dial, ticks); });
    },
    dialDown(context) {
      const control = controls.get(context);
      if (control?.kind === "slice") input("A dial going down", () => { running.dialDown(control.dial); });
    },
    dialUp(context) {
      const control = controls.get(context);
      if (control?.kind === "slice") input("A dial coming up", () => { running.dialUp(control.dial); });
    },
    touched(context) {
      const control = controls.get(context);
      if (control?.kind === "slice") input("A touch on the strip", () => { running.touch(control.dial); });
    },
    deviceConnected() {
      input("A device connecting", () => { running.replugged(); });
    },
  };

  sdk.listen(listeners);
  schedule(0);

  return {
    deck: running,
    stop() {
      stopped = true;
      cancel?.();
      cancel = undefined;
      running.stop();
    },
  };
}
