/**
 * The headless surface: a surface with no screen, for tests.
 *
 * Like every surface it talks to a button through two channels only: input
 * events in, render descriptions out. Instead of drawing, it keeps every
 * description the button emits so a test can assert on them. It also runs
 * core's render scheduler on a clock the test owns, so a test can see the
 * frames a key would have shown at chosen moments, with no real time
 * passing. Everything is in memory and synchronous; a test with a few taps
 * and a few advances takes milliseconds.
 *
 * It comes in two sizes. `createHeadlessSurface` mounts one button alone,
 * for proving a button's own behaviour. `createHeadlessDeck` mounts a whole
 * layout, the way the simulator and the real deck do, and is where a test
 * supplies the live sources the layout's placements are fed from: a mock
 * handed in here takes the place of the real client, so a key that shows
 * data is proven against generated data and never against a real app. The
 * deck polls those sources exactly as the real deck does, on its clock: a
 * test that advances past a source's cadence sees the key fed, with nobody
 * calling `refresh`.
 */

import { STREAM_DECK_PLUS_XL, bindSources, createButton, createRenderScheduler, createSourcePoller, deviceFacts } from "@liquideck/core";
import type {
  Button,
  ButtonDefinition,
  DeckLayout,
  FrameDescription,
  KeyInput,
  KeySlot,
  RenderDescription,
  Source,
} from "@liquideck/core";

/**
 * A mounted button whose output is recorded instead of drawn.
 *
 * Two records are kept. {@link HeadlessSurface.renders} is the controller's
 * side: every description the button emitted. {@link HeadlessSurface.frames}
 * is the view's side: every frame the render scheduler would have drawn on
 * the key, which for an effect depends on time, so it grows only as the test
 * calls {@link HeadlessSurface.advance}.
 *
 * @public
 */
export interface HeadlessSurface {
  /**
   * Every render description the button has emitted, oldest first.
   *
   * The first entry is the button's look at mount, before any input. Each
   * later entry is the look after one delivered event, whether a test
   * delivered it or a source the layout bound did, so `renders.length` is
   * always one more than the number of events the button received. This is
   * the controller-level record: an effect appears here as the effect
   * description, not as its frames.
   */
  readonly renders: readonly RenderDescription[];

  /**
   * Every frame the render scheduler has sent to the key, oldest first: what
   * a viewer would have drawn.
   *
   * Frames are sent only when time advances, so this is empty until the
   * first {@link HeadlessSurface.advance}, even `advance(0)`. A still
   * description yields one frame; an effect yields a frame at each pace
   * interval the clock crosses, and none when the frame would not change.
   */
  readonly frames: readonly FrameDescription[];

  /**
   * Deliver one event to the button, as its key would: a tap, or an event of
   * the source feeding it, data or failure.
   *
   * @param event - What arrived at the key.
   * @returns The render description the button emitted in response. The same
   * description is appended to {@link HeadlessSurface.renders}, and the
   * scheduler is told about it; its frames arrive on the next advance.
   */
  deliver(event: KeyInput): RenderDescription;

  /**
   * Move the clock forward: let the scheduler send what is due, and refresh
   * every source whose cadence has passed.
   *
   * The clock starts at `0` when the surface is created and moves only
   * through this call. It ticks the scheduler at the new time once, so an
   * effect's frames land at the times a test asks for; advance in steps no
   * larger than the pace interval to see every frame in between. On a
   * headless deck the clock is the deck's: advancing one key advances them
   * all, and the deck's sources are polled as the real deck polls them, at
   * the first advance and then once per cadence. What a refresh delivers
   * reaches the key before the returned promise resolves, so a test awaits
   * the advance and then reads the key.
   *
   * @param ms - How far to move the clock, in ms; must not be negative. `0`
   * ticks at the current time.
   * @returns Resolves once every refresh this advance started has delivered.
   * @throws RangeError when `ms` is negative: the clock never goes backwards.
   */
  advance(ms: number): Promise<void>;
}

/**
 * A whole layout mounted headless: one recording surface per placed key,
 * fed by the sources the test supplied.
 *
 * @public
 */
export interface HeadlessDeck {
  /**
   * The surface recording the key at a slot.
   *
   * @param slot - A slot the layout places a button on.
   * @returns That key's surface; the same object on every call.
   * @throws RangeError when the layout places nothing at the slot.
   */
  key(slot: KeySlot): HeadlessSurface;

  /**
   * Move the deck's clock forward; the same as `advance` on any of its keys.
   *
   * @param ms - How far to move the clock, in ms; must not be negative.
   * @returns Resolves once every refresh this advance started has delivered.
   * @throws RangeError when `ms` is negative.
   */
  advance(ms: number): Promise<void>;
}

/**
 * What a headless deck is mounted with, beyond the layout.
 *
 * @public
 */
export interface HeadlessDeckOptions {
  /**
   * Live sources standing in for source definitions the layout names,
   * matched by name: a `mockSource` of the definition is the usual one. A
   * definition no supplied source stands in for is mounted as the real
   * client, exactly as the deck would mount it.
   */
  readonly sources?: readonly Source<unknown>[];
}

/** The map key for a slot, so slots compare by position rather than identity. */
function slotKey(slot: KeySlot): string {
  return `${String(slot.row)},${String(slot.column)}`;
}

/**
 * Mount a layout on a headless deck.
 *
 * Every placement is mounted at once and rendered once, so each key's
 * {@link HeadlessSurface.renders} starts with its look at mount. Each
 * placement that names a source is subscribed to the live source standing
 * in for it (see `bindSources` in core), and the deck polls those sources
 * on its clock (see `createSourcePoller`): the first advance refreshes each
 * once, and each is refreshed again whenever its cadence has passed, so
 * what a mock serves reaches the key's button as input and its description
 * lands in `renders` like a tap's would. The deck's clock starts at `0`, and
 * nothing is refreshed until it moves.
 *
 * @example
 * ```ts
 * const tasks = mockSource(taskCounts, { seed: 1 });
 * const served: SourceEvent<unknown>[] = [];
 * tasks.subscribe((event) => served.push(event));
 * const deck = createHeadlessDeck(layout, { sources: [tasks] });
 * await deck.advance(taskCounts.cadenceMs);
 * expect(deck.key({ row: 0, column: 3 }).renders.at(-1)).toEqual({ type: "text", text: String(served[0].data.overdue) });
 * ```
 *
 * @param layout - The layout to mount.
 * @param options - The live sources to supply.
 * @returns The mounted deck.
 * @throws RangeError when a placement's slot is outside the device's key
 * grid, two placements name the same slot, or a supplied source has a name
 * the layout never feeds a key from.
 *
 * @public
 */
export function createHeadlessDeck(layout: DeckLayout, options: HeadlessDeckOptions = {}): HeadlessDeck {
  const device = deviceFacts(layout.device);
  const surfaces = new Map<string, HeadlessSurface>();
  const framesByKey = new Map<string, FrameDescription[]>();
  let now = 0;
  const scheduler = createRenderScheduler({
    sink: (key, frame) => {
      framesByKey.get(key)?.push(frame);
    },
  });
  const bound = bindSources(layout, options.sources);
  const poller = createSourcePoller(bound.values());

  function advance(ms: number): Promise<void> {
    if (!(ms >= 0)) {
      throw new RangeError(`advance needs a non-negative number of ms; got ${String(ms)}.`);
    }
    now += ms;
    scheduler.tick(now);
    poller.tick(now);
    return poller.settled();
  }

  function mount(key: string, button: Button): HeadlessSurface {
    const renders: RenderDescription[] = [];
    const frames: FrameDescription[] = [];
    framesByKey.set(key, frames);
    function emit(description: RenderDescription): RenderDescription {
      renders.push(description);
      scheduler.show(key, description);
      return description;
    }
    emit(button.render());
    return { renders, frames, deliver: (event) => emit(button.deliver(event)), advance };
  }

  for (const placement of layout.keys) {
    const { slot } = placement;
    const { rows, columns } = device.keys;
    const inGrid = Number.isInteger(slot.row) && Number.isInteger(slot.column) && slot.row >= 0 && slot.row < rows && slot.column >= 0 && slot.column < columns;
    if (!inGrid) {
      throw new RangeError(`Slot ${slotKey(slot)} is outside the ${String(columns)}x${String(rows)} key grid of the ${device.name}.`);
    }
    const key = slotKey(slot);
    if (surfaces.has(key)) {
      throw new RangeError(`Slot ${key} is placed twice in the layout.`);
    }
    surfaces.set(key, mount(key, createButton(placement.button)));
  }

  for (const [placement, source] of bound) {
    const surface = surfaces.get(slotKey(placement.slot));
    if (surface !== undefined) {
      source.subscribe((event) => {
        surface.deliver(event);
        // A refresh delivers between advances; draw what it brought at the
        // current time, as the deck does the moment an event arrives.
        scheduler.tick(now);
      });
    }
  }

  return {
    key(slot) {
      const surface = surfaces.get(slotKey(slot));
      if (surface === undefined) {
        throw new RangeError(`The layout places nothing at slot ${slotKey(slot)}.`);
      }
      return surface;
    },
    advance,
  };
}

/** Where `createHeadlessSurface` puts its one button: a layout of one key. */
const THE_SLOT: KeySlot = { row: 0, column: 0 };

/**
 * Mount a button definition on a headless surface.
 *
 * The button starts at its `initialState` and is rendered once immediately,
 * so {@link HeadlessSurface.renders} is never empty. The clock starts at `0`.
 * The button is mounted alone, with no source: a test delivers every event
 * itself, a source's data and failure events included, and the button turns
 * a failure into its stale look exactly as it would on the deck.
 *
 * @example
 * ```ts
 * const surface = createHeadlessSurface(counter);
 * surface.deliver({ type: "tap" });
 * expect(surface.renders.at(-1)).toEqual({ type: "text", text: "1" });
 * surface.advance(0);
 * expect(surface.frames).toEqual([{ type: "text", text: "1" }]);
 * ```
 *
 * @param definition - The button to mount.
 * @returns A surface that records what the button emits.
 *
 * @public
 */
export function createHeadlessSurface<State, Data>(definition: ButtonDefinition<State, Data>): HeadlessSurface {
  return createHeadlessDeck({ device: STREAM_DECK_PLUS_XL, keys: [{ slot: THE_SLOT, button: definition }] }).key(THE_SLOT);
}
