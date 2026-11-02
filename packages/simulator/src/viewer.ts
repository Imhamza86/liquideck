/**
 * The viewer: the simulator's deck model drawn in a browser.
 *
 * It lays out the device from its facts (keys at their image size, one strip
 * slice and one dial per dial), turns the pointer landing on and lifting
 * off a key into {@link Simulator.down} and {@link Simulator.up}, the same
 * on a knob into {@link Simulator.dialDown} and {@link Simulator.dialUp}, so
 * the model measures how long the key or the dial was held and decides the
 * gesture as it does for the deck, and the wheel over a dial, or its arrow
 * buttons, into {@link Simulator.rotate}, and repaints keys and slices from
 * {@link Simulator.displayed} and {@link Simulator.displayedSlice} whenever a
 * tick delivers something. Each key and each slice shows the very image
 * core's renderer would send to the real deck for that frame. It keeps no
 * deck state of its own: every pixel it shows comes from the model, so what
 * a test reads from the model is what a person sees here. The one thing it
 * remembers is how far each knob has been turned, to draw its notch.
 *
 * Wheel ticks within one device grid interval are batched into one `rotate`
 * event, as the device batches a fast turn, so a flow on the simulator sees
 * the same shape of input as on the deck.
 */

import { renderKeyImage, renderSliceImage } from "@liquideck/core";
import type { FrameDescription, KeySlot } from "@liquideck/core";

import type { Simulator } from "./simulator.js";

/** The gap between keys and between dials, in CSS px. */
const GAP = 16;

/**
 * How long wheel ticks on a dial are gathered before one `rotate` event is
 * delivered, in ms: the device's input grid (`findings/03-dials-and-touch-strip.md`).
 */
const ROTATE_BATCH_MS = 50;

/** How far a knob's notch turns per tick, in degrees. */
const DEGREES_PER_TICK = 15;

/** The viewer's look, attached once per document. */
const STYLE = `
.liquideck-deck {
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
  background: #000;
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

/** The slot a key element stands for, read back from its data attributes. */
function slotOf(key: HTMLElement): KeySlot {
  return { row: Number(key.dataset["row"]), column: Number(key.dataset["column"]) };
}

/** The CSS background for a key showing a frame, or none for an empty key. */
function backgroundFor(frame: FrameDescription | undefined, size: number): string {
  return frame === undefined ? "" : `url("${renderKeyImage(frame, size)}")`;
}

/** The CSS background for a strip slice showing a frame, or none for an empty slice. */
function sliceBackgroundFor(frame: FrameDescription | undefined, width: number, height: number): string {
  return frame === undefined ? "" : `url("${renderSliceImage(frame, width, height)}")`;
}

/**
 * Draw a simulator into a DOM element and keep the drawing current.
 *
 * Pressing a key with the pointer presses the simulator's slot down and
 * releasing it brings the slot up, so a quick press is a tap and a long one
 * a hold, measured by the model; the same on a knob presses its dial; the
 * wheel over a knob, or the arrow buttons beside it, turn the dial. The
 * pointer is captured on the way down, so the release reaches the same key
 * or knob wherever the pointer has strayed to. A loop driven by
 * {@link Simulator.tick} runs the scheduler, the source poller and the FIFO
 * when they have something due and repaints the keys and slices that
 * changed, so an effect pulses at the scheduler's pace, a source's data
 * appears on its key once per cadence, and a backlog in the FIFO would be
 * visible as lag, exactly as on the device. A release, a turn, or a source
 * delivering between ticks, wakes the loop at once rather than waiting out
 * the current sleep.
 *
 * @param root - The element to draw into; its existing content is replaced.
 * @param simulator - The deck model to draw and drive.
 *
 * @public
 */
export function mountViewer(root: HTMLElement, simulator: Simulator): void {
  const { device } = simulator;
  const doc = root.ownerDocument;

  if (doc.querySelector("style[data-liquideck-viewer]") === null) {
    const style = doc.createElement("style");
    style.dataset["liquideckViewer"] = "";
    style.textContent = STYLE;
    doc.head.append(style);
  }

  const deck = doc.createElement("div");
  deck.className = "liquideck-deck";
  deck.setAttribute("aria-label", device.name);

  const keys = doc.createElement("div");
  keys.className = "liquideck-keys";
  keys.style.gridTemplateColumns = `repeat(${String(device.keys.columns)}, ${String(device.keyImageSize)}px)`;
  const keyElements: HTMLButtonElement[] = [];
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
      keys.append(key);
      keyElements.push(key);
    }
  }

  const strip = doc.createElement("div");
  strip.className = "liquideck-strip";
  const sliceElements: HTMLElement[] = [];
  for (let index = 0; index < device.strip.slices; index += 1) {
    const slice = doc.createElement("div");
    slice.className = "liquideck-slice";
    slice.style.width = `${String(device.strip.sliceWidth)}px`;
    slice.style.height = `${String(device.strip.sliceHeight)}px`;
    slice.setAttribute("aria-label", `Strip slice ${String(index)}`);
    strip.append(slice);
    sliceElements.push(slice);
  }

  /**
   * Turn a dial by some ticks, batched: ticks arriving within one grid
   * interval of the first are delivered together as one `rotate`, as the
   * device delivers a fast turn. The knob's notch turns at once.
   */
  const pending = new Map<number, { ticks: number; timer: ReturnType<typeof setTimeout> }>();
  const turned = new Map<number, number>();
  const notches = new Map<number, HTMLElement>();
  function turn(index: number, ticks: number): void {
    const angle = (turned.get(index) ?? 0) + ticks;
    turned.set(index, angle);
    const notch = notches.get(index);
    if (notch !== undefined) {
      notch.style.transform = `rotate(${String(angle * DEGREES_PER_TICK)}deg)`;
    }
    const batch = pending.get(index);
    if (batch !== undefined) {
      batch.ticks += ticks;
      return;
    }
    pending.set(index, {
      ticks,
      timer: setTimeout(() => {
        const due = pending.get(index);
        pending.delete(index);
        if (due !== undefined && due.ticks !== 0) {
          simulator.rotate(index, due.ticks);
          wake();
        }
      }, ROTATE_BATCH_MS),
    });
  }

  const dials = doc.createElement("div");
  dials.className = "liquideck-dials";
  for (let index = 0; index < device.dials; index += 1) {
    const dial = doc.createElement("div");
    dial.className = "liquideck-dial";

    const left = doc.createElement("button");
    left.type = "button";
    left.className = "liquideck-turn";
    left.textContent = "\u21BA";
    left.setAttribute("aria-label", `Turn dial ${String(index)} counter-clockwise`);
    left.addEventListener("click", () => {
      turn(index, -1);
    });

    const knob = doc.createElement("button");
    knob.type = "button";
    knob.className = "liquideck-knob";
    knob.setAttribute("aria-label", `Dial ${String(index)}`);
    const notch = doc.createElement("span");
    notch.className = "liquideck-notch";
    knob.append(notch);
    notches.set(index, notch);
    knob.addEventListener("pointerdown", (event) => {
      knob.setPointerCapture(event.pointerId);
      simulator.dialDown(index);
    });
    knob.addEventListener("pointerup", () => {
      simulator.dialUp(index);
      wake();
    });
    knob.addEventListener("wheel", (event) => {
      event.preventDefault();
      const ticks = Math.sign(event.deltaY);
      if (ticks !== 0) {
        turn(index, ticks);
      }
    });

    const right = doc.createElement("button");
    right.type = "button";
    right.className = "liquideck-turn";
    right.textContent = "\u21BB";
    right.setAttribute("aria-label", `Turn dial ${String(index)} clockwise`);
    right.addEventListener("click", () => {
      turn(index, 1);
    });

    dial.append(left, knob, right);
    dials.append(dial);
  }

  deck.append(keys, strip, dials);
  root.replaceChildren(deck);

  /** The image each key and slice currently shows, so an unchanged one is not repainted. */
  const painted = new Map<HTMLElement, string>();
  function repaint(element: HTMLElement, background: string): void {
    if (painted.get(element) !== background) {
      painted.set(element, background);
      element.style.backgroundImage = background;
    }
  }
  function paint(): void {
    for (const key of keyElements) {
      repaint(key, backgroundFor(simulator.displayed(slotOf(key)), device.keyImageSize));
    }
    sliceElements.forEach((slice, index) => {
      repaint(slice, sliceBackgroundFor(simulator.displayedSlice(index), device.strip.sliceWidth, device.strip.sliceHeight));
    });
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  /** Whether a tick is in progress, so a notification from inside it does not start another. */
  let ticking = false;
  function pump(): void {
    timer = undefined;
    ticking = true;
    const wait = simulator.tick();
    ticking = false;
    if (wait !== undefined) {
      timer = setTimeout(pump, wait);
    }
  }

  /** Tick now instead of at the scheduled time: something new has arrived. */
  function wake(): void {
    if (ticking) {
      return;
    }
    clearTimeout(timer);
    pump();
  }

  simulator.subscribe(() => {
    paint();
    wake();
  });
  /** The key element under a pointer event, or none when the pointer is between keys. */
  function keyUnder(event: Event): HTMLElement | null {
    return (event.target as HTMLElement).closest<HTMLElement>(".liquideck-key");
  }
  keys.addEventListener("pointerdown", (event) => {
    const key = keyUnder(event);
    if (key === null) {
      return;
    }
    key.setPointerCapture(event.pointerId);
    simulator.down(slotOf(key));
  });
  keys.addEventListener("pointerup", (event) => {
    const key = keyUnder(event);
    if (key === null) {
      return;
    }
    simulator.up(slotOf(key));
    wake();
  });

  paint();
  pump();
}
