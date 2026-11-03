/**
 * The plugin's surface: a running deck hosted on a Stream Deck.
 *
 * The deck does the thinking; this module carries the device's events to it
 * and its frames back, through the {@link DeckSdk} seam, and keeps the two
 * clocks together. Each slot the app shows is matched to a control of the
 * deck by its coordinates: a key's row and column, a dial's number. A key
 * or dial going down and coming up is passed on as it happens; the deck
 * measures the press on its own clock and decides tap or hold, so a press
 * means the same here as in a test. A device connecting is a replug.
 *
 * The deck's page and the device's page are kept in step both ways. A
 * slot's settings name the deck page the profile placed it on, so the first
 * slot of a page to appear tells the deck the device flipped. When the deck
 * moves to a page for any other reason (a press that shows a page, say),
 * the surface asks each device to show that page of the profile, and the
 * device's answer, the asked-for page's slots appearing, is not taken for a
 * flip of its own. Until that answer comes, slots that appear for a page the
 * device was moving away from are late news and do not move the deck back
 * (`findings/08-device-checks.md`).
 *
 * Frames are drawn when something changed and on a timer otherwise: on the
 * frame tick while a tree moves, else when the deck says something next
 * falls due. Each frame holds only the controls whose image changed, and
 * each is sent once, so a still deck sends nothing and the app's image
 * queue never backs up. What the deck refuses at a press is logged and the
 * plugin goes on; a surface on the device has no author to throw to.
 */

import { FRAME_MS, controlId, describeDeck, mountDeck, type Control, type Deck, type MountedDeck, type World } from "@liquideck/core";

import type { DeckListeners, DeckSdk, SlotAppearance } from "./sdk.js";

/**
 * How a deck is hosted.
 */
export interface HostOptions {
  /** Where the deck's runs, fetches and connections go. */
  readonly world: World;
  /** Where a refusal at a press, a failed run, or a failed image command or page request is logged. */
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

/**
 * What the surface knows of the page one device shows.
 */
interface DevicePage {
  /**
   * The deck page the device last showed by its own slots, or `undefined`
   * when it showed a page the deck does not have, which the surface leaves
   * alone.
   */
  readonly shows: string | undefined;
  /**
   * The page the surface asked the device to show, while the device has not
   * yet shown it, with `movingFrom`: the pages the device showed or was asked
   * for before, whose late slots do not move the deck; `undefined` when
   * nothing is asked.
   */
  readonly asked: { readonly page: string; readonly movingFrom: ReadonlySet<string> } | undefined;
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
  /** The page each device that has shown a deck page shows, by the app's device id. */
  const devices = new Map<string, DevicePage>();
  let cancel: (() => void) | undefined;
  let stopped = false;

  const running = mountDeck(deck, {
    at: new Date(now()),
    world: options.world,
    log: (line) => { options.log(line); },
    changed: () => { schedule(0); },
  });
  /** The deck's pages in order: a page's place here is its place in the profile. */
  const pages = describeDeck(deck).pages;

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
    showOnDevices();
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

  /**
   * Take in that a device shows a deck page by its own slots: flip the deck
   * to it, unless it is the device's answer to a page the surface asked for,
   * or late news from a page the device was moving away from.
   */
  function deviceShows(device: string, page: string): void {
    const known = devices.get(device);
    if (known?.asked !== undefined) {
      if (page === known.asked.page) {
        devices.set(device, { shows: page, asked: undefined });
        return;
      }
      if (known.asked.movingFrom.has(page)) return;
    }
    devices.set(device, { shows: pages.includes(page) ? page : undefined, asked: undefined });
    if (page !== running.page) running.pageShown(page);
  }

  /** Ask every device that shows another page of the deck to show the deck's page. */
  function showOnDevices(): void {
    const page = running.page;
    for (const [device, known] of devices) {
      const showing = known.asked?.page ?? known.shows;
      if (showing === undefined || showing === page) continue;
      const movingFrom = new Set(known.asked?.movingFrom);
      movingFrom.add(showing);
      movingFrom.delete(page);
      devices.set(device, { shows: known.shows, asked: { page, movingFrom } });
      sdk.showDevicePage(device, pages.indexOf(page)).catch((error: unknown) => {
        options.log(`Failed to ask the device ${device} to show the page ${JSON.stringify(page)}`, error);
      });
    }
  }

  /** Give the deck an input, logging what it refuses, keep the devices on its page, then draw. */
  function input(what: string, deliver: () => void): void {
    sync();
    try {
      deliver();
    } catch (error: unknown) {
      options.log(`${what} was refused`, error);
    }
    showOnDevices();
    schedule(0);
  }

  const listeners: DeckListeners = {
    slotAppeared(slot) {
      const control = controlOf(slot);
      if (control === undefined) return;
      controls.set(slot.context, control);
      contexts.set(controlId(control), slot.context);
      input(`Showing the page ${JSON.stringify(slot.page ?? "")}`, () => {
        if (slot.page !== undefined) deviceShows(slot.device, slot.page);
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
