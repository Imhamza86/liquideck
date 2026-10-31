/**
 * The button model.
 *
 * A button receives input events and emits render descriptions. All of its
 * state lives inside it: nothing outside the button, surface included, keeps
 * or inspects that state to draw the key.
 *
 * Authors describe a button once, as a {@link ButtonDefinition}: an initial
 * state, how input changes the state, and how the state looks. A live
 * {@link Button} holds the state and is what a surface drives. Think of the
 * definition as the component and the live button as one mounted instance.
 */

import type { InputEvent } from "./input.js";
import type { RenderDescription } from "./render.js";

/**
 * Everything that makes one kind of button behave the way it does.
 *
 * A definition is plain data plus pure functions and holds no state of its
 * own, so one definition can be mounted many times (a test, a simulator and
 * the real deck each get a fresh `initialState`).
 *
 * @typeParam State - The data the button keeps between inputs. Treat it as
 * immutable: `onInput` returns the next state instead of changing the old one.
 *
 * @public
 */
export interface ButtonDefinition<State> {
  /** The state a freshly mounted button starts in. */
  readonly initialState: State;

  /**
   * How an input event changes the state.
   *
   * Pure: given the same state and event it returns the same next state and
   * touches nothing else. Return `state` unchanged to ignore an event.
   *
   * @param state - The state before the event.
   * @param event - The input the surface delivered.
   * @returns The state after the event.
   */
  onInput(state: State, event: InputEvent): State;

  /**
   * How a state looks on the key.
   *
   * Pure: the same state always renders the same description.
   *
   * @param state - The state to show.
   * @returns What the surface should draw.
   */
  render(state: State): RenderDescription;
}

/**
 * Author a button definition.
 *
 * This returns the definition unchanged; it exists so the state type is
 * inferred from `initialState` and so a user project reads as "this file
 * defines a button" without any type annotation.
 *
 * @example
 * ```ts
 * export const counter = defineButton({
 *   initialState: 0,
 *   onInput: (count) => count + 1,
 *   render: (count) => ({ type: "text", text: String(count) }),
 * });
 * ```
 *
 * @param definition - The button's initial state, input handling and rendering.
 * @returns The same definition, typed for mounting.
 *
 * @public
 */
export function defineButton<State>(definition: ButtonDefinition<State>): ButtonDefinition<State> {
  return definition;
}

/**
 * A live button: one mounted instance of a {@link ButtonDefinition} with its
 * own state.
 *
 * Surfaces drive a live button through two calls: {@link Button.render} for
 * the first draw, then {@link Button.deliver} for each input. Nothing else
 * can change the button's state.
 *
 * @public
 */
export interface Button {
  /**
   * Describe how the button looks right now, without changing it.
   *
   * @returns The render description for the current state.
   */
  render(): RenderDescription;

  /**
   * Apply one input event and describe how the button looks afterwards.
   *
   * @param event - The input to apply.
   * @returns The render description for the state after the event.
   */
  deliver(event: InputEvent): RenderDescription;
}

/**
 * Mount a button definition as a live button with fresh state.
 *
 * Each call creates an independent instance starting at the definition's
 * `initialState`; mounting the same definition twice shares nothing.
 *
 * @param definition - The button to mount.
 * @returns A live button a surface can drive.
 *
 * @public
 */
export function createButton<State>(definition: ButtonDefinition<State>): Button {
  let state = definition.initialState;
  return {
    render: () => definition.render(state),
    deliver: (event) => {
      state = definition.onInput(state, event);
      return definition.render(state);
    },
  };
}
