/**
 * The button model.
 *
 * A button receives input events and emits render descriptions. All of its
 * state lives inside it: nothing outside the button, surface included, keeps
 * or inspects that state to draw the key.
 *
 * Authors describe a button once, as a {@link ButtonDefinition}: an initial
 * state, how input changes the state, and how the state looks. A button that
 * shows data also declares the shape of data it accepts, and from then on a
 * source's events are input to it like taps; which source feeds it is the
 * layout's business, never the button's. A live {@link Button} holds the
 * state and is what a surface drives. Think of the definition as the
 * component and the live button as one mounted instance.
 */

import type { InputEvent } from "./input.js";
import type { RenderDescription } from "./render.js";
import type { DataOf, DataShape } from "./schema.js";

/**
 * Everything that makes one kind of button behave the way it does.
 *
 * A definition is plain data plus pure functions and holds no state of its
 * own, so one definition can be mounted many times (a test, a simulator and
 * the real deck each get a fresh `initialState`).
 *
 * @typeParam State - The data the button keeps between inputs. Treat it as
 * immutable: `onInput` returns the next state instead of changing the old one.
 * @typeParam Data - The data the button accepts from a source, as its
 * `accepts` shape describes it; `never` for a button that shows no data and
 * so receives taps alone.
 *
 * @public
 */
export interface ButtonDefinition<State, Data = never> {
  /**
   * The shape of data this button accepts, in the shorthand a source's shape
   * is written in (`{ overdue: "integer" }`); see `DataShape`.
   *
   * This is the button's side of the contract with whatever feeds it: it
   * names the fields it reads and nothing more, so any source whose data
   * carries those fields can feed it, and the layout is checked for that
   * when it binds one. `Data` is this shape's data type. Absent for a button
   * that shows no data.
   */
  readonly accepts?: DataShape;

  /** The state a freshly mounted button starts in. */
  readonly initialState: State;

  /**
   * How an input event changes the state.
   *
   * Pure: given the same state and event it returns the same next state and
   * touches nothing else. Return `state` unchanged to ignore an event.
   *
   * @param state - The state before the event.
   * @param event - The input the surface delivered: a tap, or for a button
   * that accepts data, a source's data or failure.
   * @returns The state after the event.
   */
  onInput(state: State, event: InputEvent<Data>): State;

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
 * inferred from `initialState`, the data type from `accepts`, and so a user
 * project reads as "this file defines a button" without any type annotation.
 * A button that declares `accepts` receives a source's events as input, typed
 * by the shape; one that declares none receives taps alone.
 *
 * @example
 * ```ts
 * export const counter = defineButton({
 *   initialState: 0,
 *   onInput: (count) => count + 1,
 *   render: (count) => ({ type: "text", text: String(count) }),
 * });
 *
 * export const overdueCount = defineButton({
 *   accepts: { overdue: "integer" },
 *   initialState: undefined as number | undefined,
 *   onInput: (count, event) => (event.type === "data" ? event.data.overdue : count),
 *   render: (count) => ({ type: "text", text: count === undefined ? "…" : String(count) }),
 * });
 * ```
 *
 * @typeParam State - Inferred from `initialState`.
 * @typeParam Shape - Inferred from `accepts`; `never` when there is none.
 * @param definition - The button's initial state, input handling and
 * rendering, and the shape of data it accepts if it shows any.
 * @returns The same definition, typed for mounting.
 *
 * @public
 */
export function defineButton<State, const Shape extends DataShape = never>(
  definition: ButtonDefinition<State, DataOf<Shape>> & { readonly accepts?: Shape },
): ButtonDefinition<State, DataOf<Shape>> {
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
   * A surface delivers taps from the button's own key and the events of the
   * one source the layout bound to it, so what arrives here is always input
   * the definition was written for.
   *
   * @param event - The input to apply.
   * @returns The render description for the state after the event.
   */
  deliver(event: InputEvent<unknown>): RenderDescription;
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
export function createButton<State, Data>(definition: ButtonDefinition<State, Data>): Button {
  let state = definition.initialState;
  return {
    render: () => definition.render(state),
    deliver: (event) => {
      // The layout's types hold that a button is fed only data it accepts;
      // a live button is where that erasure is undone.
      state = definition.onInput(state, event as InputEvent<Data>);
      return definition.render(state);
    },
  };
}
