/**
 * The simulator's deck model: a Stream Deck in memory.
 *
 * Like every surface it talks to buttons through two channels only: input
 * events in, render descriptions out. It adds what a surface with a physical
 * layout needs on top of that: slots to host buttons at, and the image FIFO
 * between a button's description and the key that shows it. The model has no
 * screen; the viewer draws it, and a test reads it directly.
 */

import { createButton, deviceFacts } from "@liquideck/core";
import type { Button, ButtonDefinition, DeckLayout, DeviceFacts, KeySlot, RenderDescription } from "@liquideck/core";

import { createImageFifo } from "./fifo.js";

/**
 * The time the Stream Deck app spends delivering one key image, in ms.
 *
 * The midpoint of the 1.2–1.5 ms measured in Phase 1 (experiment 01).
 */
const KEY_IMAGE_MS = 1.35;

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
   * The clock the image FIFO runs on, in ms.
   *
   * Defaults to `performance.now`. A test passes its own so delivery times
   * are plain numbers it controls.
   */
  readonly now?: () => number;
}

/**
 * A deck in memory: slots that host buttons, and keys that show what the
 * buttons emit once the image FIFO delivers it.
 *
 * Input goes in through {@link Simulator.click}; what each key shows comes out
 * through {@link Simulator.displayed}. Between them a description waits in the
 * FIFO like a real key image, and {@link Simulator.tick} moves the ones that
 * are due onto their keys.
 *
 * @public
 */
export interface Simulator {
  /** The device being simulated. */
  readonly device: DeviceFacts;

  /**
   * Mount a button definition at a key slot.
   *
   * The button starts at its `initialState` and its first render is queued
   * for the key at once. Placing on an occupied slot replaces the button
   * there with a fresh mount.
   *
   * @param slot - Where to host the button; must lie inside the device's key grid.
   * @param definition - The button to mount.
   * @throws RangeError when the slot is outside the key grid.
   */
  place<State>(slot: KeySlot, definition: ButtonDefinition<State>): void;

  /**
   * Click a key, the way a finger presses it on the real deck.
   *
   * The button hosted at the slot receives one tap, and the description it
   * emits in response is queued for the key. A click on an empty slot does
   * nothing, as on a deck.
   *
   * @param slot - The key that was clicked.
   */
  click(slot: KeySlot): void;

  /**
   * What a key shows right now: the last description the FIFO delivered to
   * it, or `undefined` for a key nothing has reached yet.
   *
   * @param slot - The key to read.
   */
  displayed(slot: KeySlot): RenderDescription | undefined;

  /**
   * Deliver every queued description whose time has come, and tell
   * subscribers if any key changed.
   *
   * @returns How many ms until the next queued description is due, or
   * `undefined` when the queue is empty.
   */
  tick(): number | undefined;

  /** How many descriptions are still waiting in the FIFO. */
  readonly backlog: number;

  /**
   * Be told after a tick changes what some key shows.
   *
   * @param listener - Called once per tick that delivered something.
   * @returns A function that removes the listener.
   */
  subscribe(listener: () => void): () => void;
}

/** A description on its way to a key. */
interface KeyImage {
  readonly slot: KeySlot;
  readonly description: RenderDescription;
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Create a simulated deck from a layout.
 *
 * Every placement in the layout is mounted as if by {@link Simulator.place},
 * so each button's first render is already queued when this returns.
 *
 * @param options - The layout to simulate and, optionally, the clock.
 * @returns A deck model showing the layout once its first tick delivers.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, or two placements name the same slot.
 *
 * @public
 */
export function createSimulator(options: SimulatorOptions): Simulator {
  const device = deviceFacts(options.layout.device);
  const now = options.now ?? (() => performance.now());
  const buttons = new Map<string, Button>();
  const shown = new Map<string, RenderDescription>();
  const fifo = createImageFifo<KeyImage>(KEY_IMAGE_MS);
  const listeners = new Set<() => void>();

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

  function place(slot: KeySlot, definition: ButtonDefinition<unknown>): void {
    assertInGrid(slot);
    const button = createButton(definition);
    buttons.set(slotKey(slot), button);
    fifo.enqueue({ slot, description: button.render() }, now());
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

  return {
    device,
    place,
    click(slot) {
      const button = buttons.get(slotKey(slot));
      if (button === undefined) {
        return;
      }
      fifo.enqueue({ slot, description: button.deliver({ type: "tap" }) }, now());
    },
    displayed: (slot) => shown.get(slotKey(slot)),
    tick() {
      const current = now();
      const delivered = fifo.drain(current);
      for (const { slot, description } of delivered) {
        shown.set(slotKey(slot), description);
      }
      if (delivered.length > 0) {
        for (const listener of listeners) {
          listener();
        }
      }
      const due = fifo.nextDue();
      return due === undefined ? undefined : Math.max(0, due - current);
    },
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
