/**
 * The fake Stream Deck app: a model of what the real app does, for the
 * surface to be tested against.
 *
 * It implements the `DeckSdk` seam the Elgato wrapper does, and it plays
 * the app's part by itself, from what the app was seen to do on the + XL
 * (`findings/08-device-checks.md`, "After #170: install path and page
 * switching", unless a behaviour cites another finding). A test plays only
 * the user: it installs the plugin, swipes the strip, taps keys, turns and
 * presses dials, touches the strip and replugs the device. The app decides
 * which page the device shows, and when and in what order slots appear and
 * disappear:
 *
 * - **What it installs** is what the pack ships: the profile the profile
 *   generator writes for the deck, under the path the manifest declares.
 *   Which slots a page has, and the page name each carries in its settings,
 *   are read from the generated files, not assumed.
 * - **Install.** With the manifest's `AutoInstall: true` and
 *   `DontAutoSwitchWhenInstalled: false`, the app reports the device
 *   connected {@link INSTALL_CONNECT_MS} after the plugin starts, and moves
 *   the device onto the profile's page index 0 {@link INSTALL_SWITCH_MS}
 *   after that: keys appear, then dials, with no disappears, as the profile
 *   it left had no plugin slots.
 * - **A page request** resolves at once, and the device flips later, after a
 *   delay in the observed range ({@link SWITCH_DELAY_MS}) that the test
 *   chooses or seeds: never random.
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
 *   switch still lands at its moment, which is before or after the swipe as
 *   the test's timing makes it. A switch landing on the page already shown
 *   flips it afresh, like every other switch.
 * - **A replug** reports the device connected and nothing else.
 *
 * Where the fake differs from the real app is on purpose: it fails loudly
 * on what the app accepts silently and then gets wrong, or on what nobody
 * has seen it do:
 *
 * - a slot placed outside the device's key grid, or a touch-strip layout
 *   item past its slice edge, which the app drops without a word
 *   (`findings/03-dials-and-touch-strip.md`);
 * - an inline SVG image, which the app never renders
 *   (`findings/01-animation-stress.md`);
 * - images sent faster than the app's image FIFO drains, which build a
 *   backlog every later command waits behind (`findings/01-animation-stress.md`);
 * - a page request for a device the app never reported, for a page index
 *   that is not one of the profile's pages, or for a profile the manifest
 *   does not declare, which the app ignores;
 * - a manifest whose install settings no hardware run has tried, and a key
 *   or dial released after its page flipped away under it, which no run
 *   has produced.
 *
 * This is internal test infrastructure for `@liquideck/plugin`. User
 * projects test against `@liquideck/testing`, never against this.
 */

import type { Manifest } from "@elgato/streamdeck";
import { BEAT_MS, IMAGES_PER_SECOND, describeDeck, type Control, type Deck, type DeckDescription, type DeviceFacts, type DialNumber } from "@liquideck/core";

import { deckProfileFiles } from "../src/deck-profile.js";
import { KEY_ACTION_NAME, KEY_ACTION_UUID, PLUGIN_NAME, PLUGIN_UUID, buildManifest, profilePath } from "../src/manifest.js";
import type { DeckListeners, DeckSdk, SlotController, SlotCoordinates } from "../src/sdk.js";
import { between, type FakeTime } from "./fake-time.js";

/** The id the fake app gives the device being faked. */
export const FAKE_DEVICE_ID = "fake-device";

/** The id the fake app gives another device the user placed the plugin's action on by hand. */
export const OTHER_DEVICE_ID = "other-device";

/**
 * How long a page request takes to flip the device, in ms: the shortest and
 * longest of the three seen (30, 50 and 123 ms), from the request to the
 * flip's first event.
 */
export const SWITCH_DELAY_MS = { shortest: 30, longest: 123 } as const;

/** How long after the plugin starts at install the app reports the device connected, in ms (n = 1). */
export const INSTALL_CONNECT_MS = 207;

/** How long after reporting the device connected at install the app moves the device onto the profile, in ms (n = 1). */
export const INSTALL_SWITCH_MS = 4_850;

/** How long an install takes, from the plugin starting to the device showing the profile's first page, in ms. */
export const INSTALLED_MS = INSTALL_CONNECT_MS + INSTALL_SWITCH_MS;

/** The version the fake pack stamps on the manifest and the profile. */
const FAKE_VERSION = "0.0.0.1";

/** The name the fake pack gives the deck's profile. */
const FAKE_PROFILE_NAME = "Fake deck";

/**
 * One command the surface sent to draw on the device.
 */
export interface RecordedCall {
  /** Which command: a key image, or a dial's strip-slice image. */
  readonly method: "setImage" | "setFeedback";
  /** The slot it addressed. */
  readonly context: string;
  /** The image it carried, as the surface sent it. */
  readonly image: string;
}

/**
 * One request the surface sent to show a page on a device.
 */
export interface PageRequest {
  /** The device it addressed. */
  readonly device: string;
  /** The page asked for, by its place in the profile from 0. */
  readonly pageIndex: number;
  /** When it was sent, on the test's clock. */
  readonly at: number;
}

/**
 * A touch-strip layout as the SDK's `setFeedbackLayout` takes it: items
 * placed by `rect` inside one 200 by 100 slice.
 */
export interface StripLayout {
  readonly items: readonly {
    readonly key: string;
    /** `[x, y, width, height]` in slice pixels. */
    readonly rect: readonly [number, number, number, number];
  }[];
}

/** Which way the user swipes the strip: right to left is next, left to right is previous. */
export type SwipeDirection = "next" | "previous";

/**
 * How the fake app is set up.
 */
export interface FakeAppOptions {
  /**
   * The deck the plugin was packed from. The app installs the profile the
   * profile generator writes for it, so its pages and slots are the
   * device's. A test hosting another deck on the surface plays a profile
   * left from an older pack.
   */
  readonly deck: Deck;
  /** The clock the app answers on: the same one the surface is hosted on. */
  readonly time: FakeTime;
  /**
   * How long each page request takes to flip the device, in ms, within
   * {@link SWITCH_DELAY_MS}: one delay for every request, or one chosen per
   * request. Defaults to the shortest seen.
   *
   * @throws RangeError, from the request, for a delay outside the observed range.
   */
  readonly switchDelayMs?: number | ((request: PageRequest) => number);
  /**
   * The plugin's manifest. Defaults to the one the pack builds, declaring
   * the deck's profile; a test passes another to play one that does not.
   */
  readonly manifest?: Manifest;
  /**
   * The longest an image may wait in the modelled FIFO before the fake
   * fails, in ms. The app's own FIFO never fails, it only lags; this is the
   * lag the plugin promises never to cause. Defaults to one beat
   * (`BEAT_MS`): what the deck sends in a beat drains within it.
   */
  readonly maxBacklogMs?: number;
}

/** A key of the device, by row and column. */
type KeyAt = SlotCoordinates;

/**
 * The fake app a test drives as the user.
 */
export interface FakeApp extends DeckSdk {
  /** The device being faked: the deck's. */
  readonly device: DeviceFacts;
  /** The profile's pages, by name, in the profile's order. */
  readonly pages: readonly string[];
  /** Every image command the surface has sent, oldest first. */
  readonly calls: readonly RecordedCall[];
  /** Every request the surface has sent to show a page on a device, oldest first. */
  readonly pageRequests: readonly PageRequest[];

  /**
   * The page of the deck's profile the device shows, or `undefined` while it
   * shows none of them: before the install moves it there.
   */
  shownPage(): string | undefined;

  /** How many page requests have been sent and not yet flipped the device. */
  pendingSwitches(): number;

  /**
   * The user clicks Install on the packed plugin. The surface must be
   * listening, as the plugin starts first.
   *
   * @throws Error for install settings no hardware run has tried.
   */
  install(): void;

  /**
   * The user imports the profile by hand, as with `open` on the file: the
   * device moves onto its first page (`findings/08-device-checks.md`,
   * "Import fires `willAppear` with the page"). Only a profile the manifest
   * does not declare is imported this way; the pack ships no other.
   *
   * @throws Error when the manifest declares the profile.
   */
  importProfile(): void;

  /**
   * The user swipes the strip.
   *
   * @throws Error when the device shows none of the profile's pages.
   */
  swipe(direction: SwipeDirection): void;

  /** The user presses a key of the page shown down. */
  keyDown(key: KeyAt): void;

  /**
   * The user lets a key up.
   *
   * @throws Error when the key is not down, or its page flipped away while it was.
   */
  keyUp(key: KeyAt): void;

  /**
   * The user taps a key: down now, and up `heldMs` later on the clock (at
   * once by default). The taps seen were held 50 to 150 ms.
   */
  tap(key: KeyAt, heldMs?: number): void;

  /** The user turns a dial: one event carrying the ticks, clockwise positive. */
  turn(dial: DialNumber, ticks: number): void;

  /** The user presses a dial down. */
  dialDown(dial: DialNumber): void;

  /**
   * The user lets a dial up.
   *
   * @throws Error when the dial is not down, or its page flipped away while it was.
   */
  dialUp(dial: DialNumber): void;

  /** The user presses and releases a dial. */
  pressDial(dial: DialNumber): void;

  /** The user taps the strip over a dial's slice. */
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
  placeOnAnotherDevice(key: KeyAt, deviceType: number): void;

  /**
   * The context of the slot showing a control on the page the device shows.
   *
   * @throws Error when no slot of the page shown is that control.
   */
  contextAt(control: Control): string;

  /** The last image sent to a context, key or slice, or `undefined` when none was. */
  imageAt(context: string): string | undefined;

  /**
   * Set a dial's touch-strip layout, as the SDK's `setFeedbackLayout` would.
   *
   * @throws RangeError when an item reaches past the slice.
   */
  setFeedbackLayout(context: string, layout: StripLayout): void;
}

/** One slot of a profile page: where it is, and the page name its settings carry. */
interface ProfileSlot {
  readonly controller: SlotController;
  readonly coordinates: SlotCoordinates;
  readonly page: string | undefined;
}

/** One page of the installed profile, as the generated files lay it out. */
interface ProfilePage {
  /** The page name its slots carry. */
  readonly name: string;
  /** Its key slots, in the file's order. */
  readonly keys: readonly ProfileSlot[];
  /** Its dial slots, in the file's order. */
  readonly dials: readonly ProfileSlot[];
}

/** A slot the app shows, by context. */
interface VisibleSlot {
  readonly controller: SlotController;
  readonly coordinates: SlotCoordinates;
}

/** The time the app's queue spends on one image, in ms: the deck's image budget, `IMAGES_PER_SECOND`, as a service time. */
const IMAGE_MS = 1000 / IMAGES_PER_SECOND;

/** The one image encoding the app is known to draw. */
const BASE64_IMAGE = /^data:image\/(svg\+xml|png|jpeg);base64,[A-Za-z0-9+/]+=*$/;

/** A JSON object read from a generated file, or a failure naming the file. */
function objectIn(files: ReadonlyMap<string, string>, path: string): Record<string, unknown> {
  const text = files.get(path);
  if (text === undefined) throw new Error(`The generated profile has no ${path}.`);
  const value: unknown = JSON.parse(text);
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error(`${path} in the generated profile is not a JSON object.`);
  return value as Record<string, unknown>;
}

/**
 * The pages of a generated profile, read as the app reads them: the page
 * list in the profile's manifest, and on each page the plugin's action
 * where the page's manifest places it, with the page name in its settings.
 */
function readProfile(files: ReadonlyMap<string, string>): ProfilePage[] {
  const manifestPath = [...files.keys()].find((path) => /^Profiles\/[^/]+\.sdProfile\/manifest\.json$/.test(path));
  if (manifestPath === undefined) throw new Error("The generated profile has no profile manifest.");
  const dir = manifestPath.slice(0, -"/manifest.json".length);
  const pages = (objectIn(files, manifestPath)["Pages"] as { Pages?: unknown } | undefined)?.Pages;
  if (!Array.isArray(pages)) throw new Error("The generated profile lists no pages.");
  return pages.map((id: unknown) => {
    const path = `${dir}/Profiles/${String(id).toUpperCase()}/manifest.json`;
    const controllers = objectIn(files, path)["Controllers"];
    const slots = { Keypad: [] as ProfileSlot[], Encoder: [] as ProfileSlot[] };
    for (const controller of Array.isArray(controllers) ? (controllers as { Type?: unknown; Actions?: unknown }[]) : []) {
      if ((controller.Type !== "Keypad" && controller.Type !== "Encoder") || typeof controller.Actions !== "object" || controller.Actions === null) continue;
      for (const [where, placed] of Object.entries(controller.Actions as Record<string, { UUID?: unknown; Settings?: Record<string, unknown> }>)) {
        if (placed.UUID !== KEY_ACTION_UUID) continue;
        const [column, row] = where.split(",").map(Number);
        const page = placed.Settings?.["page"];
        slots[controller.Type].push({ controller: controller.Type, coordinates: { row: row ?? 0, column: column ?? 0 }, page: typeof page === "string" ? page : undefined });
      }
    }
    const name = [...slots.Keypad, ...slots.Encoder][0]?.page;
    if (name === undefined) throw new Error(`Page ${path} of the generated profile carries no page name.`);
    return { name, keys: slots.Keypad, dials: slots.Encoder };
  });
}

/** The name a slot of the page shown goes by: one per key and per dial. */
function slotName(controller: SlotController, coordinates: SlotCoordinates): string {
  return controller === "Keypad" ? `key ${String(coordinates.row)},${String(coordinates.column)}` : `dial ${String(coordinates.column + 1)}`;
}

/**
 * Create a fake app with the plugin packed from a deck.
 *
 * @param options - The deck, the clock, the switch delays, and the manifest and backlog limit when not the defaults.
 * @returns An app for the surface to host a deck on and a test to drive.
 */
export function createFakeApp(options: FakeAppOptions): FakeApp {
  const { time } = options;
  const description: DeckDescription = describeDeck(options.deck);
  const device = description.device;
  const maxBacklogMs = options.maxBacklogMs ?? BEAT_MS;
  const delayOf = options.switchDelayMs ?? SWITCH_DELAY_MS.shortest;
  const path = profilePath(FAKE_PROFILE_NAME);
  const manifest = options.manifest ?? buildManifest(FAKE_VERSION, { path, deviceType: device.type });
  const declared = (manifest.Profiles ?? []).find((profile) => profile.Name === path);
  const profile = readProfile(
    deckProfileFiles({
      deck: description,
      name: FAKE_PROFILE_NAME,
      plugin: { uuid: PLUGIN_UUID, name: PLUGIN_NAME, version: FAKE_VERSION, actionUuid: KEY_ACTION_UUID, actionName: KEY_ACTION_NAME },
      uuid: (() => {
        let next = 0;
        return () => {
          next += 1;
          return `00000000-0000-4000-8000-${next.toString(16).padStart(12, "0")}`;
        };
      })(),
    }),
  );

  const calls: RecordedCall[] = [];
  const pageRequests: PageRequest[] = [];
  /** The ids of the devices a slot has appeared on, which are the devices the app has reported. */
  const reported = new Set<string>();
  /** Every slot the app shows, by context. */
  const visible = new Map<string, VisibleSlot>();
  /** The context of each slot of the page shown, by {@link slotName}. */
  const onPage = new Map<string, string>();
  /** The context each key or dial went down on, by {@link slotName}, while it is down. */
  const down = new Map<string, string>();
  /** The cancels of the switches requested and not yet landed. */
  const pending = new Set<() => void>();
  let listeners: DeckListeners | undefined;
  let installed = false;
  /** The index of the profile page the device shows, or `undefined` while it shows none. */
  let shown: number | undefined;
  let nextContext = 0;
  /** When the modelled FIFO finishes the last image queued so far. */
  let fifoFreeAt = 0;

  function requireListeners(): DeckListeners {
    if (listeners === undefined) {
      throw new Error("Nothing is listening to the fake app: host a deck first.");
    }
    return listeners;
  }

  function requireVisible(context: string): VisibleSlot {
    const slot = visible.get(context);
    if (slot === undefined) {
      throw new Error(`No visible slot has the context ${context}.`);
    }
    return slot;
  }

  function newContext(): string {
    nextContext += 1;
    return nextContext.toString(16).padStart(32, "0");
  }

  /**
   * Record an image command after checking what the app would get wrong
   * silently: the encoding, and the FIFO's backlog.
   */
  function record(method: RecordedCall["method"], context: string, image: string): Promise<void> {
    if (!BASE64_IMAGE.test(image)) {
      throw new Error(`${method} on ${context} was not a base64 data URL; the Stream Deck app does not render inline SVG: ${image.slice(0, 40)}…`);
    }
    const current = time.now();
    fifoFreeAt = Math.max(current, fifoFreeAt) + IMAGE_MS;
    const wait = fifoFreeAt - current;
    if (wait > maxBacklogMs) {
      throw new Error(
        `Over the frame budget: an image sent at ${String(current)} ms would wait ${wait.toFixed(2)} ms in the app's FIFO (limit ${String(maxBacklogMs)} ms).`,
      );
    }
    calls.push({ method, context, image });
    return Promise.resolve();
  }

  /** Show a slot of the page the device flips to, failing on one the app would drop. */
  function appear(slot: ProfileSlot): void {
    const { row, column } = slot.coordinates;
    if (slot.controller === "Keypad" && !(row >= 0 && row < device.keys.rows && column >= 0 && column < device.keys.columns)) {
      throw new RangeError(`The profile places a key at ${String(row)},${String(column)}, outside the ${String(device.keys.columns)}x${String(device.keys.rows)} key grid of the ${device.name}; the app drops it.`);
    }
    if (slot.controller === "Encoder" && (row !== 0 || column < 0 || column >= device.dials)) {
      throw new RangeError(`The profile places dial ${String(column + 1)}, which the ${device.name} does not have; the app drops it.`);
    }
    const context = newContext();
    visible.set(context, { controller: slot.controller, coordinates: slot.coordinates });
    onPage.set(slotName(slot.controller, slot.coordinates), context);
    reported.add(FAKE_DEVICE_ID);
    requireListeners().slotAppeared({ context, controller: slot.controller, device: FAKE_DEVICE_ID, deviceType: device.type, coordinates: slot.coordinates, page: slot.page });
  }

  function disappear(name: string, context: string): void {
    visible.delete(context);
    onPage.delete(name);
    requireListeners().slotDisappeared(context);
  }

  /** Flip the device to a profile page, in the one order every flip was seen to take. */
  function flip(to: number): void {
    const page = profile[to];
    if (page === undefined) throw new Error(`The profile has no page ${String(to)}.`);
    const leaving = [...onPage].map(([name, context]) => ({ name, context, controller: requireVisible(context).controller }));
    for (const slot of leaving) if (slot.controller === "Keypad") disappear(slot.name, slot.context);
    for (const slot of page.keys) appear(slot);
    for (const slot of leaving) if (slot.controller === "Encoder") disappear(slot.name, slot.context);
    for (const slot of page.dials) appear(slot);
    shown = to;
  }

  function contextOf(controller: SlotController, coordinates: SlotCoordinates): string {
    const name = slotName(controller, coordinates);
    const context = onPage.get(name);
    if (context === undefined) throw new Error(`The page the device shows has no ${name}.`);
    return context;
  }

  /** Let a key or dial up on the context it went down on, which must still be visible. */
  function release(controller: SlotController, coordinates: SlotCoordinates): string {
    const name = slotName(controller, coordinates);
    const context = down.get(name);
    if (context === undefined) throw new Error(`The ${name} is not down.`);
    down.delete(name);
    if (!visible.has(context)) {
      throw new Error(`The ${name} was released after its page flipped away; no hardware run has produced that, so the model does not guess what the app reports.`);
    }
    return context;
  }

  const dialAt = (dial: DialNumber): SlotCoordinates => ({ row: 0, column: dial - 1 });

  const app: FakeApp = {
    device,
    pages: profile.map((page) => page.name),
    calls,
    pageRequests,

    listen(next) {
      if (listeners !== undefined) {
        throw new Error("The fake app already has listeners.");
      }
      listeners = next;
    },

    setImage(context, image) {
      if (requireVisible(context).controller !== "Keypad") {
        throw new Error(`${context} is a dial; a key image cannot be set on it.`);
      }
      return record("setImage", context, image);
    },

    setFeedback(context, image) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; only dials have a touch-strip slice to draw on.`);
      }
      return record("setFeedback", context, image);
    },

    showDevicePage(id, pageIndex) {
      if (!reported.has(id)) {
        throw new Error(`No slot has appeared on a device with the id ${id}; the app ignores a page request for a device it never reported.`);
      }
      if (declared === undefined) {
        throw new Error(`The manifest does not declare the profile ${path}; the app ignores a switch to a profile the plugin did not declare.`);
      }
      if (!Number.isInteger(pageIndex) || pageIndex < 0 || pageIndex >= profile.length) {
        throw new RangeError(`Page index ${String(pageIndex)} is not one of the profile's ${String(profile.length)} pages from 0; the app ignores it.`);
      }
      const request = { device: id, pageIndex, at: time.now() };
      pageRequests.push(request);
      const delay = typeof delayOf === "number" ? delayOf : delayOf(request);
      if (!(delay >= SWITCH_DELAY_MS.shortest && delay <= SWITCH_DELAY_MS.longest)) {
        throw new RangeError(`A switch delay of ${String(delay)} ms is outside the ${String(SWITCH_DELAY_MS.shortest)}–${String(SWITCH_DELAY_MS.longest)} ms seen.`);
      }
      const cancel = time.setTimer(() => {
        pending.delete(cancel);
        flip(pageIndex);
      }, delay);
      pending.add(cancel);
      return Promise.resolve();
    },

    shownPage() {
      return shown === undefined ? undefined : profile[shown]?.name;
    },

    pendingSwitches() {
      return pending.size;
    },

    install() {
      requireListeners();
      if (installed) throw new Error("The plugin is already installed.");
      installed = true;
      if (declared !== undefined && (declared.AutoInstall !== true || declared.DontAutoSwitchWhenInstalled !== false)) {
        throw new Error(
          `No hardware run has installed a profile declared with AutoInstall ${String(declared.AutoInstall)} and DontAutoSwitchWhenInstalled ${String(declared.DontAutoSwitchWhenInstalled)}; learn it on the device before modelling it.`,
        );
      }
      time.setTimer(() => {
        requireListeners().deviceConnected();
        if (declared !== undefined) time.setTimer(() => { flip(0); }, INSTALL_SWITCH_MS);
      }, INSTALL_CONNECT_MS);
    },

    importProfile() {
      if (declared !== undefined) throw new Error("The manifest declares the profile, so it installs with the plugin; the pack ships no profile to import.");
      flip(0);
    },

    swipe(direction) {
      if (shown === undefined) throw new Error("The device shows none of the profile's pages, so there is nothing of the deck's to swipe.");
      if (profile.length === 1) return;
      flip((shown + (direction === "next" ? 1 : profile.length - 1)) % profile.length);
    },

    keyDown(key) {
      const context = contextOf("Keypad", key);
      down.set(slotName("Keypad", key), context);
      requireListeners().keyDown(context);
    },

    keyUp(key) {
      requireListeners().keyUp(release("Keypad", key));
    },

    tap(key, heldMs = 0) {
      app.keyDown(key);
      if (heldMs === 0) app.keyUp(key);
      else time.setTimer(() => { app.keyUp(key); }, heldMs);
    },

    turn(dial, ticks) {
      requireListeners().dialRotated(contextOf("Encoder", dialAt(dial)), ticks);
    },

    dialDown(dial) {
      const context = contextOf("Encoder", dialAt(dial));
      down.set(slotName("Encoder", dialAt(dial)), context);
      requireListeners().dialDown(context);
    },

    dialUp(dial) {
      requireListeners().dialUp(release("Encoder", dialAt(dial)));
    },

    pressDial(dial) {
      app.dialDown(dial);
      app.dialUp(dial);
    },

    touch(dial) {
      requireListeners().touched(contextOf("Encoder", dialAt(dial)));
    },

    replug() {
      requireListeners().deviceConnected();
    },

    placeOnAnotherDevice(key, deviceType) {
      const context = newContext();
      visible.set(context, { controller: "Keypad", coordinates: key });
      reported.add(OTHER_DEVICE_ID);
      requireListeners().slotAppeared({ context, controller: "Keypad", device: OTHER_DEVICE_ID, deviceType, coordinates: key, page: undefined });
    },

    contextAt(control) {
      return control.kind === "key" ? contextOf("Keypad", control) : contextOf("Encoder", dialAt(control.dial));
    },

    imageAt(context) {
      return calls.findLast((call) => call.context === context)?.image;
    },

    setFeedbackLayout(context, layout) {
      if (requireVisible(context).controller !== "Encoder") {
        throw new Error(`${context} is a key; only dials have a touch-strip layout.`);
      }
      const { sliceWidth, sliceHeight } = device.strip;
      for (const item of layout.items) {
        const [x, y, width, height] = item.rect;
        if (x < 0 || y < 0 || x + width > sliceWidth || y + height > sliceHeight) {
          throw new RangeError(
            `Layout item ${item.key} at [${item.rect.join(", ")}] reaches past the ${String(sliceWidth)}x${String(sliceHeight)} slice; the app would drop the whole layout.`,
          );
        }
      }
    },
  };
  return app;
}

/**
 * Switch delays drawn from a seed: each request gets a whole number of ms
 * within {@link SWITCH_DELAY_MS}, the same sequence on every run.
 *
 * @param random - The source, from `seededRandom`.
 * @returns A `switchDelayMs` for {@link createFakeApp}.
 */
export function seededSwitchDelays(random: () => number): (request: PageRequest) => number {
  return () => between(random, SWITCH_DELAY_MS.shortest, SWITCH_DELAY_MS.longest);
}
