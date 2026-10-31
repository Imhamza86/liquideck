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
 */

import { createButton, createRenderScheduler } from "@liquideck/core";
import type { ButtonDefinition, FrameDescription, InputEvent, RenderDescription } from "@liquideck/core";

/** The scheduler's id for the one key this surface has. */
const THE_KEY = "key";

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
   * later entry is the look after one delivered event, so `renders.length`
   * is always one more than the number of events delivered. This is the
   * controller-level record: an effect appears here as the effect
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
   * Deliver one input event to the button.
   *
   * @param event - The input to deliver.
   * @returns The render description the button emitted in response. The same
   * description is appended to {@link HeadlessSurface.renders}, and the
   * scheduler is told about it; its frames arrive on the next advance.
   */
  deliver(event: InputEvent): RenderDescription;

  /**
   * Move the clock forward and let the scheduler send what is due.
   *
   * The clock starts at `0` when the surface is created and moves only
   * through this call. It ticks the scheduler at the new time once, so an
   * effect's frames land at the times a test asks for; advance in steps no
   * larger than the pace interval to see every frame in between.
   *
   * @param ms - How far to move the clock, in ms; must not be negative. `0`
   * ticks at the current time.
   * @throws RangeError when `ms` is negative: the clock never goes backwards.
   */
  advance(ms: number): void;
}

/**
 * Mount a button definition on a headless surface.
 *
 * The button starts at its `initialState` and is rendered once immediately,
 * so {@link HeadlessSurface.renders} is never empty. The clock starts at `0`.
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
export function createHeadlessSurface<State>(definition: ButtonDefinition<State>): HeadlessSurface {
  const button = createButton(definition);
  const renders: RenderDescription[] = [];
  const frames: FrameDescription[] = [];
  let now = 0;
  const scheduler = createRenderScheduler({
    sink: (_key, frame) => {
      frames.push(frame);
    },
  });

  function emit(description: RenderDescription): RenderDescription {
    renders.push(description);
    scheduler.show(THE_KEY, description);
    return description;
  }

  emit(button.render());

  return {
    renders,
    frames,
    deliver: (event) => emit(button.deliver(event)),
    advance(ms) {
      if (!(ms >= 0)) {
        throw new RangeError(`advance needs a non-negative number of ms; got ${String(ms)}.`);
      }
      now += ms;
      scheduler.tick(now);
    },
  };
}
