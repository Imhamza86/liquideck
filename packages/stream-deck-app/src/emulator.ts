/**
 * The emulated Stream Deck app: a model of what the real app does, run in
 * process.
 *
 * It implements the {@link StreamDeckApp} seam the plugin's Elgato adapter
 * does, and it plays the app's part by itself, from what the app was seen to
 * do on the + XL (`findings/08-device-checks.md`, "After #170: install path
 * and page switching", unless a behaviour cites another finding). Whoever
 * drives it plays only the user: installs the plugin, swipes the strip, taps
 * keys, turns and presses dials, touches the strip and replugs the device.
 * The app decides which page the device shows, and when and in what order
 * slots appear and disappear:
 *
 * - **What it shows** is the deck's profile layout: the slots
 *   {@link profileLayout} places, carrying their page's name.
 * - **Install.** With the profile declared to install with the plugin and
 *   move the device onto it, the app reports the device connected
 *   {@link INSTALL_CONNECT_MS} after the plugin starts, and moves the device
 *   onto the profile's page index 0 {@link INSTALL_SWITCH_MS} after that:
 *   keys appear, then dials, with no disappears, as the profile it left had
 *   no plugin slots. The waits can be collapsed; the order cannot.
 * - **A page request** resolves at once, and the device flips later, after a
 *   delay in the observed range ({@link SWITCH_DELAY_MS}).
 * - **Every flip has one order and shape**, whatever caused it: the old
 *   page's keys disappear, the new page's keys appear, the old page's dials
 *   disappear, the new page's dials appear, all at one moment.
 * - **A swipe** flips at once: next goes to the following page and previous
 *   to the one before, and both wrap. A one-page profile swallows swipes
 *   (`findings/03-dials-and-touch-strip.md`).
 * - **A tap** is a key going down and, `heldMs` later, coming up; what a tap
 *   does is the plugin's to decide on key-up.
 * - **A swipe while a switch is pending** was never produced on hardware: the
 *   app answers faster than a human swipes. The model does not guess. It
 *   defines the outcome the surface must tolerate as both flips happening,
 *   in either order: the swipe flips at once from the page shown, and the
 *   switch still lands at its moment. A switch landing on the page already
 *   shown flips it afresh, like every other switch.
 * - **A replug** reports the device connected and nothing else.
 *
 * Where the emulation differs from the real app is on purpose: what the app
 * accepts silently and then gets wrong, and what nobody has seen it do, is a
 * violation, reported loudly (thrown, unless the driver says otherwise):
 *
 * - an image that is not a base64 data URL, which the app never renders
 *   (`findings/01-animation-stress.md`);
 * - images sent faster than the app's image FIFO drains, which build a
 *   backlog every later command waits behind (`findings/01-animation-stress.md`);
 * - an image for a slot that is not visible, or for the wrong kind of slot;
 * - a slot outside the device's key grid, which the app drops without a word
 *   (`findings/03-dials-and-touch-strip.md`);
 * - a page request for a device the app never reported, for a page index
 *   the profile lacks, or for a profile the plugin does not declare, which
 *   the app ignores (`findings/08-device-checks.md`, "Check 1 and check 4");
 * - a profile declaration no hardware run has installed, and a key or dial
 *   released after its page flipped away under it, which no run produced.
 *
 * A violation that is not thrown leaves the emulation doing what the app
 * would: an image it would not render is not drawn, a backlogged one is, a
 * request it would ignore is ignored, a slot it would drop never appears,
 * and a release nobody has seen reported is not reported.
 *
 * Driving it wrongly (a swipe before the device shows the profile, a key
 * let up that is not down, a switch delay outside the range seen) is a
 * mistake of the driver's, not of the plugin's, and always throws.
 */

import { BEAT_MS, IMAGES_PER_SECOND, type Control, type DeviceFacts, type DialNumber } from "@liquideck/core";

import type { AppListeners, SlotController, SlotCoordinates, StreamDeckApp } from "./app.js";
import type { ProfileLayout } from "./profile-layout.js";
import { hostTimer, type SetTimer } from "./timer.js";

/**
 * How long a page request takes to flip the device, in ms: the shortest and
 * longest of the three seen (30, 50 and 123 ms), from the request to the
 * flip's first event.
 *
 * @public
 */
export const SWITCH_DELAY_MS = { shortest: 30, longest: 123 } as const;

/**
 * How long after the plugin starts at install the app reports the device
 * connected, in ms (n = 1).
 *
 * @public
 */
export const INSTALL_CONNECT_MS = 207;

/**
 * How long after reporting the device connected at install the app moves the
 * device onto the profile, in ms (n = 1).
 *
 * @public
 */
export const INSTALL_SWITCH_MS = 4_850;

/**
 * How long an install takes, from the plugin starting to the device showing
 * the profile's first page, in ms: {@link INSTALL_CONNECT_MS} plus
 * {@link INSTALL_SWITCH_MS}.
 *
 * @public
 */
export const INSTALLED_MS = INSTALL_CONNECT_MS + INSTALL_SWITCH_MS;

/**
 * The profile declaration the emulation models by default, and the only
 * one a hardware run has installed: the profile installs with the plugin,
 * and the app moves the device onto it.
 *
 * @public
 */
export const OBSERVED_DECLARATION: ProfileDeclaration = { declared: true, installsWithPlugin: true, movesDeviceOnInstall: true };

/** The id the emulation gives the device it emulates. */
const DEVICE_ID = "emulated-device";

/** The id the emulation gives another device the user placed the plugin's action on by hand. */
const OTHER_DEVICE_ID = "other-device";

/**
 * How the plugin's manifest declares the deck's profile, as far as the app's
 * handling of it goes.
 *
 * Declared, the plugin can switch the device between its pages; the two
 * install settings are the manifest's `AutoInstall` and the negation of its
 * `DontAutoSwitchWhenInstalled`. Not declared, the profile reaches the app
 * only by the user importing it, and the plugin cannot switch it.
 *
 * @public
 */
export type ProfileDeclaration =
  | {
      readonly declared: true;
      /** Whether the profile installs with the plugin: the manifest's `AutoInstall`. */
      readonly installsWithPlugin: boolean;
      /** Whether the app moves the device onto the profile when it installs: `DontAutoSwitchWhenInstalled` false. */
      readonly movesDeviceOnInstall: boolean;
    }
  | { readonly declared: false };

/**
 * One image command the surface sent.
 *
 * @public
 */
export interface ImageCommand {
  /** Which command: a key image, or a dial's strip-slice image. */
  readonly method: "setImage" | "setFeedback";
  /** The slot it addressed. */
  readonly slot: string;
  /** The image it carried, as the surface sent it. */
  readonly image: string;
}

/**
 * One request the surface sent to show a page on a device, which the app
 * acted on.
 *
 * @public
 */
export interface PageRequest {
  /** The device it addressed. */
  readonly device: string;
  /** The page asked for, by its place in the profile from 0. */
  readonly pageIndex: number;
  /** When it was sent, on the emulation's clock, in milliseconds since the epoch. */
  readonly at: number;
}

/**
 * Which way the user swipes the strip: right to left is next, left to right
 * is previous.
 *
 * @public
 */
export type SwipeDirection = "next" | "previous";

/**
 * How the emulated app is set up.
 *
 * @public
 */
export interface EmulatedAppOptions {
  /** The deck's profile, from {@link profileLayout}: the pages and slots the device shows. */
  readonly profile: ProfileLayout;
  /**
   * How the plugin declares the profile. Defaults to
   * {@link OBSERVED_DECLARATION}, the one the pack writes.
   */
  readonly declaration?: ProfileDeclaration;
  /** The wall clock, in milliseconds since the epoch. Defaults to `Date.now`. */
  readonly now?: () => number;
  /** How the app's answers are scheduled. Defaults to the host's `setTimeout`. */
  readonly setTimer?: SetTimer;
  /**
   * How long each page request takes to flip the device, in ms, within
   * {@link SWITCH_DELAY_MS}: one delay for every request, or one chosen per
   * request. Defaults to the shortest seen.
   */
  readonly switchDelayMs?: number | ((request: PageRequest) => number);
  /**
   * Play the install with no waits: the device is reported connected and
   * moved onto the profile's first page as soon as timers run, in the
   * recorded order. Left out, the install takes the observed
   * {@link INSTALLED_MS}.
   */
  readonly collapseInstallWait?: boolean;
  /**
   * The longest an image may wait in the modelled FIFO before it is a
   * violation, in ms. The app's own FIFO never fails, it only lags; this is
   * the lag the plugin promises never to cause. Defaults to one beat
   * (`BEAT_MS`): what the deck sends in a beat drains within it.
   */
  readonly maxBacklogMs?: number;
  /**
   * Where a violation is reported: something the real app would get wrong
   * silently, or that no hardware run has seen. Defaults to throwing an
   * `Error` with the message.
   */
  readonly violation?: (message: string) => void;
}

/**
 * The emulated Stream Deck app, driven as the user.
 *
 * @public
 */
export interface EmulatedStreamDeckApp extends StreamDeckApp {
  /** The device emulated: the profile's. */
  readonly device: DeviceFacts;
  /** The app's id for the emulated device, which its slots appear with. */
  readonly deviceId: string;
  /** The profile's pages, by name, in the profile's order. */
  readonly pages: readonly string[];
  /** Every image command the surface has sent that the app took, oldest first. */
  readonly imageCommands: readonly ImageCommand[];
  /** Every page request the app acted on, oldest first. */
  readonly pageRequests: readonly PageRequest[];

  /**
   * The page of the deck's profile the device shows, or `undefined` while it
   * shows none of them: before the install moves it there.
   */
  shownPage(): string | undefined;

  /** How many page requests the app has acted on that have not yet flipped the device. */
  pendingSwitches(): number;

  /**
   * The user clicks Install on the packed plugin. The surface must be
   * listening, as the plugin starts first.
   *
   * @throws Error when nothing listens yet, or the plugin is already installed.
   */
  install(): void;

  /**
   * The user imports the profile by hand, as with `open` on the file: the
   * device moves onto its first page at once (`findings/08-device-checks.md`,
   * "Import fires `willAppear` with the page"). Only a profile the plugin
   * does not declare reaches the app this way.
   *
   * @throws Error when the profile is declared.
   */
  importProfile(): void;

  /**
   * The user swipes the strip.
   *
   * @throws Error when the device shows none of the profile's pages.
   */
  swipe(direction: SwipeDirection): void;

  /**
   * The user presses a key of the page shown down.
   *
   * @throws Error when the page shown has no slot at that key.
   */
  keyDown(key: SlotCoordinates): void;

  /**
   * The user lets a key up.
   *
   * @throws Error when the key is not down.
   */
  keyUp(key: SlotCoordinates): void;

  /**
   * The user taps a key: down now, and up `heldMs` later on the clock, at
   * once when left out. The taps seen were held 50 to 150 ms.
   *
   * @throws Error when the page shown has no slot at that key.
   */
  tap(key: SlotCoordinates, heldMs?: number): void;

  /**
   * The user turns a dial: one event carrying the ticks, clockwise positive.
   *
   * @throws Error when the page shown has no slot at that dial.
   */
  turn(dial: DialNumber, ticks: number): void;

  /**
   * The user presses a dial down.
   *
   * @throws Error when the page shown has no slot at that dial.
   */
  dialDown(dial: DialNumber): void;

  /**
   * The user lets a dial up.
   *
   * @throws Error when the dial is not down.
   */
  dialUp(dial: DialNumber): void;

  /**
   * The user presses and releases a dial.
   *
   * @throws Error when the page shown has no slot at that dial.
   */
  pressDial(dial: DialNumber): void;

  /**
   * The user taps the strip over a dial's slice.
   *
   * @throws Error when the page shown has no slot at that dial.
   */
  touch(dial: DialNumber): void;

  /** The user unplugs the device and plugs it in again. */
  replug(): void;

  /**
   * The user places the plugin's action by hand on a key of another device,
   * which the app then reports as a slot with no page.
   *
   * @param key - Where; not checked against any grid.
   * @param deviceType - The other device's type number, as the app would report it.
   */
  placeOnAnotherDevice(key: SlotCoordinates, deviceType: number): void;

  /**
   * The id of the slot showing a control on the page the device shows.
   *
   * @throws Error when no slot of the page shown is that control.
   */
  slotAt(control: Control): string;

  /** The last image sent to a slot, key or slice, or `undefined` when none was. */
  imageAt(slot: string): string | undefined;
}

/** One slot of a profile page: where it is, and the page name its settings carry. */
interface PageSlot {
  readonly controller: SlotController;
  readonly coordinates: SlotCoordinates;
  readonly page: string;
}

/** The time the app's queue spends on one image, in ms: the deck's image budget, `IMAGES_PER_SECOND`, as a service time. */
const IMAGE_MS = 1000 / IMAGES_PER_SECOND;

/** The one image encoding the app is known to draw. */
const BASE64_IMAGE = /^data:image\/(svg\+xml|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/** The name a slot of the page shown goes by: one per key and per dial. */
function slotName(controller: SlotController, coordinates: SlotCoordinates): string {
  return controller === "Keypad" ? `key ${String(coordinates.row)},${String(coordinates.column)}` : `dial ${String(coordinates.column + 1)}`;
}

/** Where a dial's slot is: its place from 0 in `column`. */
const dialAt = (dial: DialNumber): SlotCoordinates => ({ row: 0, column: dial - 1 });

/**
 * Emulate the Stream Deck app with a deck's profile on it.
 *
 * @param options - The profile, and the declaration, clock, switch delays, install wait, backlog limit and violation handler when not the defaults.
 * @returns An app for the surface to host a deck on and a driver to play the user on.
 *
 * @public
 */
export function emulateStreamDeckApp(options: EmulatedAppOptions): EmulatedStreamDeckApp {
  const { device } = options.profile;
  const now = options.now ?? (() => Date.now());
  const setTimer = options.setTimer ?? hostTimer;
  const declaration = options.declaration ?? OBSERVED_DECLARATION;
  const maxBacklogMs = options.maxBacklogMs ?? BEAT_MS;
  const delayOf = options.switchDelayMs ?? SWITCH_DELAY_MS.shortest;
  const violation =
    options.violation ??
    ((message: string) => {
      throw new Error(message);
    });
  const pages = options.profile.pages.map((page) => ({
    name: page.name,
    keys: page.keys.map((coordinates): PageSlot => ({ controller: "Keypad", coordinates, page: page.name })),
    dials: page.dials.map((dial): PageSlot => ({ controller: "Encoder", coordinates: dialAt(dial), page: page.name })),
  }));

  const imageCommands: ImageCommand[] = [];
  const pageRequests: PageRequest[] = [];
  /** The ids of the devices a slot has appeared on, which are the devices the app has reported. */
  const reported = new Set<string>();
  /** Every slot the app shows, by id. */
  const visible = new Map<string, SlotController>();
  /** The id of each slot of the page shown, by {@link slotName}. */
  const onPage = new Map<string, string>();
  /** The slot each key or dial went down on, by {@link slotName}, while it is down. */
  const down = new Map<string, string>();
  /** The cancels of the switches acted on and not yet landed. */
  const pending = new Set<() => void>();
  let listeners: AppListeners | undefined;
  let installed = false;
  /** The index of the profile page the device shows, or `undefined` while it shows none. */
  let shown: number | undefined;
  let nextSlot = 0;
  /** When the modelled FIFO finishes the last image queued so far. */
  let fifoFreeAt = 0;

  function requireListeners(): AppListeners {
    if (listeners === undefined) {
      throw new Error("Nothing is listening to the emulated app: host a deck first.");
    }
    return listeners;
  }

  function newSlot(): string {
    nextSlot += 1;
    return nextSlot.toString(16).padStart(32, "0");
  }

  /**
   * Take an image command after checking what the app would get wrong
   * silently: the slot, the encoding, and the FIFO's backlog.
   */
  function take(method: ImageCommand["method"], slot: string, image: string): Promise<void> {
    const controller = visible.get(slot);
    if (controller === undefined) {
      violation(`${method} on ${slot}, which is not a visible slot.`);
      return Promise.resolve();
    }
    if (method === "setImage" && controller !== "Keypad") {
      violation(`setImage on ${slot}, which is a dial; a key image cannot be set on it.`);
      return Promise.resolve();
    }
    if (method === "setFeedback" && controller !== "Encoder") {
      violation(`setFeedback on ${slot}, which is a key; only dials have a touch-strip slice to draw on.`);
      return Promise.resolve();
    }
    if (!BASE64_IMAGE.test(image)) {
      violation(`${method} on ${slot} was not a base64 data URL; the Stream Deck app does not render inline SVG: ${image.slice(0, 40)}…`);
      return Promise.resolve();
    }
    const current = now();
    fifoFreeAt = Math.max(current, fifoFreeAt) + IMAGE_MS;
    const wait = fifoFreeAt - current;
    if (wait > maxBacklogMs) {
      violation(`Over the frame budget: an image sent at ${String(current)} ms would wait ${wait.toFixed(2)} ms in the app's FIFO (limit ${String(maxBacklogMs)} ms).`);
    }
    imageCommands.push({ method, slot, image });
    return Promise.resolve();
  }

  /** Show a slot of the page the device flips to, unless the app would drop it. */
  function appear(slot: PageSlot): void {
    const { row, column } = slot.coordinates;
    if (slot.controller === "Keypad" && !(row >= 0 && row < device.keys.rows && column >= 0 && column < device.keys.columns)) {
      violation(`The profile places a key at ${String(row)},${String(column)}, outside the ${String(device.keys.columns)}x${String(device.keys.rows)} key grid of the ${device.name}; the app drops it.`);
      return;
    }
    if (slot.controller === "Encoder" && (row !== 0 || column < 0 || column >= device.dials)) {
      violation(`The profile places dial ${String(column + 1)}, which the ${device.name} does not have; the app drops it.`);
      return;
    }
    const id = newSlot();
    visible.set(id, slot.controller);
    onPage.set(slotName(slot.controller, slot.coordinates), id);
    reported.add(DEVICE_ID);
    requireListeners().slotAppeared({ slot: id, controller: slot.controller, device: DEVICE_ID, deviceType: device.type, coordinates: slot.coordinates, page: slot.page });
  }

  function disappear(name: string, slot: string): void {
    visible.delete(slot);
    onPage.delete(name);
    requireListeners().slotDisappeared(slot);
  }

  /** Flip the device to a profile page, in the one order every flip was seen to take. */
  function flip(to: number): void {
    const page = pages[to];
    if (page === undefined) return;
    const leaving = [...onPage].map(([name, slot]) => ({ name, slot, controller: visible.get(slot) }));
    for (const slot of leaving) if (slot.controller === "Keypad") disappear(slot.name, slot.slot);
    for (const slot of page.keys) appear(slot);
    for (const slot of leaving) if (slot.controller === "Encoder") disappear(slot.name, slot.slot);
    for (const slot of page.dials) appear(slot);
    shown = to;
  }

  function slotOf(controller: SlotController, coordinates: SlotCoordinates): string {
    const name = slotName(controller, coordinates);
    const slot = onPage.get(name);
    if (slot === undefined) throw new Error(`The page the device shows has no ${name}.`);
    return slot;
  }

  /**
   * Let a key or dial up on the slot it went down on, or report that the
   * slot flipped away while it was down.
   *
   * @returns The slot, or `undefined` when there is nothing the app was seen to report.
   */
  function release(controller: SlotController, coordinates: SlotCoordinates): string | undefined {
    const name = slotName(controller, coordinates);
    const slot = down.get(name);
    if (slot === undefined) throw new Error(`The ${name} is not down.`);
    down.delete(name);
    if (!visible.has(slot)) {
      violation(`The ${name} was released after its page flipped away; no hardware run has produced that, so the emulation does not guess what the app reports.`);
      return undefined;
    }
    return slot;
  }

  const app: EmulatedStreamDeckApp = {
    device,
    deviceId: DEVICE_ID,
    pages: pages.map((page) => page.name),
    imageCommands,
    pageRequests,

    listen(next) {
      if (listeners !== undefined) {
        throw new Error("The emulated app already has listeners.");
      }
      listeners = next;
    },

    setImage(slot, image) {
      return take("setImage", slot, image);
    },

    setFeedback(slot, image) {
      return take("setFeedback", slot, image);
    },

    showDevicePage(id, pageIndex) {
      if (!reported.has(id)) {
        violation(`No slot has appeared on a device with the id ${id}; the app ignores a page request for a device it never reported.`);
        return Promise.resolve();
      }
      if (!declaration.declared) {
        violation("The plugin does not declare the profile; the app ignores a switch to a profile the plugin did not declare.");
        return Promise.resolve();
      }
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= pages.length) {
        violation(`Page index ${String(pageIndex)} is not one of the profile's ${String(pages.length)} pages from 0; the app ignores it.`);
        return Promise.resolve();
      }
      const request = { device: id, pageIndex, at: now() };
      const delay = typeof delayOf === "number" ? delayOf : delayOf(request);
      if (!(delay >= SWITCH_DELAY_MS.shortest && delay <= SWITCH_DELAY_MS.longest)) {
        throw new RangeError(`A switch delay of ${String(delay)} ms is outside the ${String(SWITCH_DELAY_MS.shortest)}–${String(SWITCH_DELAY_MS.longest)} ms seen.`);
      }
      pageRequests.push(request);
      const cancel = setTimer(() => {
        pending.delete(cancel);
        flip(pageIndex);
      }, delay);
      pending.add(cancel);
      return Promise.resolve();
    },

    shownPage() {
      return shown === undefined ? undefined : pages[shown]?.name;
    },

    pendingSwitches() {
      return pending.size;
    },

    install() {
      requireListeners();
      if (installed) throw new Error("The plugin is already installed.");
      installed = true;
      const collapse = options.collapseInstallWait === true;
      let moves = false;
      if (declaration.declared) {
        if (declaration.installsWithPlugin && declaration.movesDeviceOnInstall) moves = true;
        else violation(`No hardware run has installed a profile declared with installsWithPlugin ${String(declaration.installsWithPlugin)} and movesDeviceOnInstall ${String(declaration.movesDeviceOnInstall)}; learn it on the device before modelling it.`);
      }
      setTimer(() => {
        requireListeners().deviceConnected();
        if (moves) setTimer(() => { flip(0); }, collapse ? 0 : INSTALL_SWITCH_MS);
      }, collapse ? 0 : INSTALL_CONNECT_MS);
    },

    importProfile() {
      if (declaration.declared) throw new Error("The plugin declares the profile, so it installs with the plugin; there is no profile to import.");
      flip(0);
    },

    swipe(direction) {
      if (shown === undefined) throw new Error("The device shows none of the profile's pages, so there is nothing of the deck's to swipe.");
      if (pages.length === 1) return;
      flip((shown + (direction === "next" ? 1 : pages.length - 1)) % pages.length);
    },

    keyDown(key) {
      const slot = slotOf("Keypad", key);
      down.set(slotName("Keypad", key), slot);
      requireListeners().keyDown(slot);
    },

    keyUp(key) {
      const slot = release("Keypad", key);
      if (slot !== undefined) requireListeners().keyUp(slot);
    },

    tap(key, heldMs = 0) {
      app.keyDown(key);
      if (heldMs === 0) app.keyUp(key);
      else setTimer(() => { app.keyUp(key); }, heldMs);
    },

    turn(dial, ticks) {
      requireListeners().dialRotated(slotOf("Encoder", dialAt(dial)), ticks);
    },

    dialDown(dial) {
      const slot = slotOf("Encoder", dialAt(dial));
      down.set(slotName("Encoder", dialAt(dial)), slot);
      requireListeners().dialDown(slot);
    },

    dialUp(dial) {
      const slot = release("Encoder", dialAt(dial));
      if (slot !== undefined) requireListeners().dialUp(slot);
    },

    pressDial(dial) {
      app.dialDown(dial);
      app.dialUp(dial);
    },

    touch(dial) {
      requireListeners().touched(slotOf("Encoder", dialAt(dial)));
    },

    replug() {
      requireListeners().deviceConnected();
    },

    placeOnAnotherDevice(key, deviceType) {
      const slot = newSlot();
      visible.set(slot, "Keypad");
      reported.add(OTHER_DEVICE_ID);
      requireListeners().slotAppeared({ slot, controller: "Keypad", device: OTHER_DEVICE_ID, deviceType, coordinates: key, page: undefined });
    },

    slotAt(control) {
      return control.kind === "key" ? slotOf("Keypad", control) : slotOf("Encoder", dialAt(control.dial));
    },

    imageAt(slot) {
      return imageCommands.findLast((command) => command.slot === slot)?.image;
    },
  };
  return app;
}
