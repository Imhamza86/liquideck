/**
 * The deck viewer: a running deck drawn in a browser.
 *
 * It lays the device out from the deck's description (keys at their image
 * size, one strip slice and one knob per dial, a button per page), carries
 * the pointer to the deck as the device would carry its hardware, and draws
 * the frames the deck hands back. A key or knob going down and coming up is
 * passed on as it happens; the deck measures the press on its own clock and
 * decides tap or hold, so a press means the same here as on the device and
 * in a test. A click on a slice is a touch on the strip; a page button is
 * the device flipping to that page. Wheel ticks over a knob within one grid
 * interval are gathered into one turn, as the device gathers a fast turn.
 *
 * Frames are drawn when something changed and on a timer otherwise: on the
 * frame tick while a tree moves, else when the deck says something next
 * falls due. Each control shows the very image the plugin would send to the
 * device for that frame, and an unchanged one is left alone. The viewer
 * keeps no deck state of its own; the one thing it remembers is how far
 * each knob was turned, to draw its notch. What the deck refuses at a press
 * is logged and the viewer goes on, as the plugin does.
 *
 * The device is drawn at its natural size, and shrunk as a whole, never
 * enlarged, when the window is narrower than that: one uniform scale on the
 * whole frame, so proportions hold and the browser maps each pointer to the
 * control drawn under it. It follows the window as it is resized.
 */

import { FRAME_MS, controlId, describeDeck, mountDeck } from "@liquideck/core";
import type { Deck, DialNumber, MountedDeck, World } from "@liquideck/core";

/** The gap between keys and between dials, in CSS px. */
const GAP = 16;

/**
 * How long wheel ticks on a knob are gathered before one turn is delivered,
 * in ms: the device's input grid (`findings/03-dials-and-touch-strip.md`).
 */
const TURN_BATCH_MS = 50;

/** How far a knob's notch turns per tick, in degrees. */
const DEGREES_PER_TICK = 15;

/** The six dial numbers, left to right. */
const DIALS: readonly DialNumber[] = [1, 2, 3, 4, 5, 6];

/**
 * The scale that fits a drawing `natural` px wide into `available` px: 1
 * when it already fits, since the viewer only ever shrinks, and otherwise
 * the ratio. Nothing is known of a window or drawing with no width yet, so
 * those stay at 1 too.
 */
function fitScale(available: number, natural: number): number {
  return available > 0 && natural > available ? available / natural : 1;
}

/** The viewer's look, attached once per document. */
const STYLE = `
.liquideck-fit {
  flex: none;
}
.liquideck-deck {
  transform-origin: 0 0;
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: ${String(GAP * 2)}px;
  padding: ${String(GAP * 2)}px;
  border-radius: 24px;
  background: #1c1c1e;
  color: #f2f2f7;
  font-family: system-ui, sans-serif;
}
.liquideck-pages {
  display: flex;
  gap: ${String(GAP / 2)}px;
}
.liquideck-page {
  padding: 4px 12px;
  border: 0;
  border-radius: 12px;
  background: #2c2c2e;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.liquideck-page[aria-pressed="true"] {
  background: #f2f2f7;
  color: #1c1c1e;
}
.liquideck-keys {
  display: grid;
  gap: ${String(GAP)}px;
}
.liquideck-key {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: #000 center / cover no-repeat;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.liquideck-key:active {
  filter: brightness(1.4);
}
.liquideck-strip {
  display: flex;
}
.liquideck-slice {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: #000 center / cover no-repeat;
  cursor: pointer;
}
.liquideck-slice + .liquideck-slice {
  box-shadow: inset 1px 0 0 #2c2c2e;
}
.liquideck-dials {
  display: flex;
  justify-content: space-around;
  align-self: stretch;
}
.liquideck-dial {
  display: flex;
  align-items: center;
  gap: 4px;
}
.liquideck-knob {
  position: relative;
  width: 72px;
  height: 72px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #3a3a3c;
  box-shadow: inset 0 0 0 6px #2c2c2e;
  cursor: pointer;
}
.liquideck-knob:active {
  filter: brightness(1.4);
}
.liquideck-notch {
  position: absolute;
  top: 8px;
  left: calc(50% - 3px);
  width: 6px;
  height: 14px;
  border-radius: 3px;
  background: #f2f2f7;
  transform-origin: 3px 28px;
}
.liquideck-turn {
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: #2c2c2e;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
`;

/**
 * How a deck is shown.
 */
export interface DeckViewerOptions {
  /** Where the deck's runs, fetches and connections go. */
  readonly world: World;
  /**
   * Where a refusal at a press, a failed run or a failed refresh is logged,
   * one line each. A refusal also passes what was thrown as `cause`, so a
   * browser console can show its stack; the deck's own lines have none.
   * Left out, the console's error stream.
   */
  readonly log?: (line: string, cause?: unknown) => void;
  /** The wall clock, in milliseconds since the epoch. Defaults to `Date.now`. */
  readonly now?: () => number;
  /**
   * How a frame, or a batched turn, is scheduled: call `fire` after `ms`,
   * and return how to cancel. Defaults to `setTimeout`. A test hands in its
   * own to drive time.
   */
  readonly setTimer?: (fire: () => void, ms: number) => () => void;
}

/**
 * A deck shown in a page.
 */
export interface DeckViewer {
  /** The running deck, for inspection. */
  readonly deck: MountedDeck;
  /** Stop the deck, the frame timer and any turn still gathering. */
  stop(): void;
}

/**
 * Draw a deck into a DOM element and run it there.
 *
 * @param root - The element to draw into; its existing content is replaced.
 * @param deck - The user project's deck.
 * @param options - The world, and the log, clock and timer when not the real ones.
 * @returns The viewer, with the running deck.
 * @throws What `mountDeck` refuses: the deck's own faults, found before anything is drawn.
 */
export function mountDeckViewer(root: HTMLElement, deck: Deck, options: DeckViewerOptions): DeckViewer {
  const now = options.now ?? (() => Date.now());
  const log = options.log ?? ((line: string, cause?: unknown) => { console.error(line, cause); });
  const setTimer = options.setTimer ?? ((fire, ms) => {
    const handle = setTimeout(fire, ms);
    return () => { clearTimeout(handle); };
  });
  const description = describeDeck(deck);
  const { device } = description;
  const doc = root.ownerDocument;
  let cancel: (() => void) | undefined;
  let stopped = false;

  const running = mountDeck(deck, {
    at: new Date(now()),
    world: options.world,
    log: (line) => { log(line); },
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

  /** Give the deck an input, logging what it refuses, then draw. */
  function input(what: string, deliver: () => void): void {
    if (stopped) return;
    sync();
    try {
      deliver();
    } catch (error: unknown) {
      log(`${what} was refused`, error);
    }
    schedule(0);
  }

  if (doc.querySelector("style[data-liquideck-viewer]") === null) {
    const style = doc.createElement("style");
    style.dataset["liquideckViewer"] = "";
    style.textContent = STYLE;
    doc.head.append(style);
  }

  const frame = doc.createElement("div");
  frame.className = "liquideck-deck";
  frame.setAttribute("aria-label", device.name);

  const pages = doc.createElement("div");
  pages.className = "liquideck-pages";
  const pageButtons = new Map<string, HTMLButtonElement>();
  for (const name of description.pages) {
    const button = doc.createElement("button");
    button.type = "button";
    button.className = "liquideck-page";
    button.dataset["page"] = name;
    button.textContent = name;
    button.setAttribute("aria-pressed", "false");
    button.addEventListener("click", () => {
      input(`Showing the page ${JSON.stringify(name)}`, () => { running.pageShown(name); });
    });
    pages.append(button);
    pageButtons.set(name, button);
  }

  /** Mark the page showing on its button. */
  function showPage(name: string): void {
    for (const [page, button] of pageButtons) button.setAttribute("aria-pressed", page === name ? "true" : "false");
  }

  /** The element showing each control, by control id. */
  const elements = new Map<string, HTMLElement>();

  /** Wire a key or knob: pressing it puts the control down, releasing brings it up, wherever the pointer strayed to. */
  function pressable(element: HTMLButtonElement, what: string, down: () => void, up: () => void): void {
    element.addEventListener("pointerdown", (event) => {
      element.setPointerCapture(event.pointerId);
      input(`${what} going down`, down);
    });
    element.addEventListener("pointerup", () => {
      input(`${what} coming up`, up);
    });
  }

  const keys = doc.createElement("div");
  keys.className = "liquideck-keys";
  keys.style.gridTemplateColumns = `repeat(${String(device.keys.columns)}, ${String(device.keyImageSize)}px)`;
  for (let row = 0; row < device.keys.rows; row += 1) {
    for (let column = 0; column < device.keys.columns; column += 1) {
      const key = doc.createElement("button");
      key.type = "button";
      key.className = "liquideck-key";
      key.dataset["row"] = String(row);
      key.dataset["column"] = String(column);
      key.style.width = `${String(device.keyImageSize)}px`;
      key.style.height = `${String(device.keyImageSize)}px`;
      key.setAttribute("aria-label", `Key row ${String(row)} column ${String(column)}`);
      pressable(key, "A key", () => { running.keyDown(row, column); }, () => { running.keyUp(row, column); });
      keys.append(key);
      elements.set(controlId({ kind: "key", row, column }), key);
    }
  }

  const strip = doc.createElement("div");
  strip.className = "liquideck-strip";
  for (const dial of DIALS.slice(0, device.strip.slices)) {
    const slice = doc.createElement("button");
    slice.type = "button";
    slice.className = "liquideck-slice";
    slice.dataset["slice"] = String(dial);
    slice.style.width = `${String(device.strip.sliceWidth)}px`;
    slice.style.height = `${String(device.strip.sliceHeight)}px`;
    slice.setAttribute("aria-label", `Strip slice ${String(dial)}`);
    slice.addEventListener("click", () => {
      input("A touch on the strip", () => { running.touch(dial); });
    });
    strip.append(slice);
    elements.set(controlId({ kind: "slice", dial }), slice);
  }

  /**
   * Turn a dial by some ticks, batched: ticks arriving within one grid
   * interval of the first are delivered together as one turn, as the device
   * delivers a fast turn. The knob's notch turns at once.
   */
  const gathering = new Map<DialNumber, { ticks: number; cancel: () => void }>();
  const turned = new Map<DialNumber, number>();
  const notches = new Map<DialNumber, HTMLElement>();
  function turn(dial: DialNumber, ticks: number): void {
    if (stopped) return;
    const angle = (turned.get(dial) ?? 0) + ticks;
    turned.set(dial, angle);
    const notch = notches.get(dial);
    if (notch !== undefined) notch.style.transform = `rotate(${String(angle * DEGREES_PER_TICK)}deg)`;
    const batch = gathering.get(dial);
    if (batch !== undefined) {
      batch.ticks += ticks;
      return;
    }
    const started: { ticks: number; cancel: () => void } = { ticks, cancel: () => undefined };
    gathering.set(dial, started);
    started.cancel = setTimer(() => {
      gathering.delete(dial);
      if (started.ticks !== 0) input("A dial turning", () => { running.dialTurn(dial, started.ticks); });
    }, TURN_BATCH_MS);
  }

  const dials = doc.createElement("div");
  dials.className = "liquideck-dials";
  for (const dial of DIALS.slice(0, device.dials)) {
    const holder = doc.createElement("div");
    holder.className = "liquideck-dial";

    const left = doc.createElement("button");
    left.type = "button";
    left.className = "liquideck-turn";
    left.textContent = "↺";
    left.setAttribute("aria-label", `Turn dial ${String(dial)} counter-clockwise`);
    left.addEventListener("click", () => { turn(dial, -1); });

    const knob = doc.createElement("button");
    knob.type = "button";
    knob.className = "liquideck-knob";
    knob.dataset["dial"] = String(dial);
    knob.setAttribute("aria-label", `Dial ${String(dial)}`);
    const notch = doc.createElement("span");
    notch.className = "liquideck-notch";
    knob.append(notch);
    notches.set(dial, notch);
    pressable(knob, "A dial", () => { running.dialDown(dial); }, () => { running.dialUp(dial); });
    knob.addEventListener("wheel", (event) => {
      event.preventDefault();
      const ticks = Math.sign(event.deltaY);
      if (ticks !== 0) turn(dial, ticks);
    });

    const right = doc.createElement("button");
    right.type = "button";
    right.className = "liquideck-turn";
    right.textContent = "↻";
    right.setAttribute("aria-label", `Turn dial ${String(dial)} clockwise`);
    right.addEventListener("click", () => { turn(dial, 1); });

    holder.append(left, knob, right);
    dials.append(holder);
  }

  frame.append(pages, keys, strip, dials);

  // The frame keeps its natural size and is scaled by a transform, which
  // moves no layout; the fit box around it takes the scaled size so the page
  // is no wider or taller than what is drawn.
  const fit = doc.createElement("div");
  fit.className = "liquideck-fit";
  fit.append(frame);
  root.replaceChildren(fit);

  /** Scale the frame to the window's width, and size the fit box to match. */
  function rescale(): void {
    const width = frame.offsetWidth;
    const height = frame.offsetHeight;
    if (width <= 0 || height <= 0) return;
    const scale = fitScale(doc.documentElement.clientWidth, width);
    frame.style.transform = scale === 1 ? "" : `scale(${String(scale)})`;
    fit.style.width = `${String(width * scale)}px`;
    fit.style.height = `${String(height * scale)}px`;
  }
  const view = doc.defaultView;
  view?.addEventListener("resize", rescale);
  rescale();

  /** Draw the deck's frame, and decide when to draw next. */
  function draw(): void {
    cancel = undefined;
    if (stopped) return;
    sync();
    const drawn = running.frame();
    for (const { control, image } of drawn.changed) {
      const element = elements.get(controlId(control));
      if (element !== undefined) element.style.backgroundImage = `url("${image}")`;
    }
    showPage(drawn.page);
    const next = drawn.moving ? now() + FRAME_MS : running.nextDue()?.getTime();
    if (next !== undefined) schedule(Math.max(0, next - now()));
  }

  schedule(0);

  return {
    deck: running,
    stop() {
      stopped = true;
      view?.removeEventListener("resize", rescale);
      cancel?.();
      cancel = undefined;
      for (const batch of gathering.values()) batch.cancel();
      gathering.clear();
      running.stop();
    },
  };
}
