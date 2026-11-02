/**
 * The button model.
 *
 * A button receives input events and emits render descriptions. All of its
 * state lives inside it: nothing outside the button, surface included, keeps
 * or inspects that state to draw the key.
 *
 * Authors describe a button once, as a {@link ButtonDefinition}: an initial
 * state, how input changes the state, and how the state looks. (A key whose
 * state is just the data it shows is described more briefly with
 * `defineDataButton`, which builds this definition for it.) A button that
 * shows data also declares the shape of data it accepts, and from then on a
 * source's data is input to it like taps; which source feeds it is the
 * layout's business, never the button's. A live {@link Button} holds the
 * state and is what a surface drives. Think of the definition as the
 * component and the live button as one mounted instance.
 *
 * The live button also holds something the definition never writes: whether
 * the data it shows is still fresh. When the source fails, the live button
 * keeps the data and marks it stale, so the key keeps showing its last count
 * rather than a zero or a blank; when data arrives again the mark clears.
 * The definition is told the mark only when it renders, so a data button
 * writes what stale looks like and nothing about how it came to be.
 *
 * A button that must reach the outside world on a press (open an app, say)
 * fires an action, exactly as a flow does: it declares the actions by name
 * and payload kind (`actions: { open: "string" }`), the layout binds a sink
 * to each name, and `onInput` fires them through `act`. The calls are
 * recorded while `onInput` runs and performed after it returns, so `onInput`
 * stays a function of its arguments and a test runs the button with a
 * recorder in the sinks' place. A sink may fail; how it went never reaches
 * the button, which shows the same thing either way.
 */

import { boundSinks, checkSinks, recordingAct } from "./actions.js";
import type { Act, ActionShape, ActionSinks } from "./actions.js";
import type { InputEvent, KeyInput } from "./input.js";
import type { RenderDescription } from "./render.js";
import type { DataOf, DataShape } from "./schema.js";

/**
 * How current the data a button shows is, as the runtime knows it.
 *
 * Handed to `render` beside the state. A button that shows no data is always
 * fresh.
 *
 * @public
 */
export interface Freshness {
  /**
   * `true` while the button's source has failed since it last delivered
   * data, so the data shown is the last known rather than the current.
   * `false` before any data has arrived, however the source is doing: there
   * is nothing to be stale yet.
   */
  readonly stale: boolean;
}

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
 * so receives presses alone.
 * @typeParam Actions - The actions the button fires; `never` for a button
 * that fires none.
 *
 * @public
 */
export interface ButtonDefinition<State, Data = never, Actions extends ActionShape = never> {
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

  /**
   * The actions this button fires, by name and payload kind, as a flow
   * declares its own (`{ open: "string" }`; see `ActionShape`).
   *
   * This is the button's side of the contract with whatever performs them:
   * the layout binds a sink to each name, checked for the payload kind
   * when it does. Absent for a button that fires none.
   */
  readonly actions?: Actions;

  /** The state a freshly mounted button starts in. */
  readonly initialState: State;

  /**
   * How an input event changes the state, and which actions to fire for it.
   *
   * Pure: given the same state and event it returns the same next state and
   * fires the same actions. Return `state` unchanged to ignore an event.
   *
   * @param state - The state before the event.
   * @param event - The input the surface delivered: a tap or a hold, or for
   * a button that accepts data, new data from its source.
   * @param act - The button's actions, to fire by name. Calls are recorded
   * and performed once `onInput` has returned. A button that declares no
   * actions leaves it unread.
   * @returns The state after the event.
   */
  onInput(state: State, event: InputEvent<Data>, act: Act<Actions>): State;

  /**
   * How a state looks on the key.
   *
   * Pure: the same state and freshness always render the same description.
   *
   * @param state - The state to show.
   * @param freshness - Whether the data shown is current or stale. A button
   * that shows no data, or one with one look for both, leaves it unread.
   * @returns What the surface should draw.
   */
  render(state: State, freshness: Freshness): RenderDescription;
}

/**
 * Author a button definition.
 *
 * This returns the definition unchanged; it exists so the state type is
 * inferred from `initialState`, the data type from `accepts`, the action
 * names from `actions`, and so a user project reads as "this file defines a
 * button" without any type annotation. A button that declares `accepts`
 * receives a source's data as input, typed by the shape; one that declares
 * none receives presses alone. A button that declares `actions` fires them
 * through `act`, typed by their payload kinds. A key that shows its source's
 * data and keeps nothing of its own is written with `defineDataButton`
 * instead, with no initial state and no `onInput`.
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
 * @typeParam State - Inferred from `initialState`.
 * @typeParam Shape - Inferred from `accepts`; `never` when there is none.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @param definition - The button's initial state, input handling and
 * rendering, the shape of data it accepts if it shows any, and the actions
 * it fires if any.
 * @returns The same definition, typed for mounting.
 *
 * @public
 */
export function defineButton<State, const Shape extends DataShape = never, const Actions extends ActionShape = never>(
  definition: ButtonDefinition<State, DataOf<Shape>, Actions> & { readonly accepts?: Shape },
): ButtonDefinition<State, DataOf<Shape>, Actions> {
  return definition;
}

/**
 * A live button: one mounted instance of a {@link ButtonDefinition} with its
 * own state and the freshness of the data it shows.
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
   * @returns The render description for the current state and freshness.
   */
  render(): RenderDescription;

  /**
   * Apply what arrived at the key and describe how the button looks
   * afterwards.
   *
   * A tap or a hold reaches the definition's `onInput`, and the actions it
   * fires are then started, in the order fired, none waiting for another. A source's data event
   * reaches `onInput` too, and marks the data fresh. A source's failure
   * reaches `onInput` not at all: the state is kept, and if data has arrived
   * before, it is marked stale, so the key keeps showing its last data with
   * the look the definition gives stale data. If `onInput` throws, nothing
   * is fired and the state is unchanged. A surface delivers presses from the
   * button's own key and the events of the one source the layout bound to
   * it, so what arrives here is always input the definition was written for.
   *
   * @param event - What arrived at the key.
   * @returns The render description for the state and freshness afterwards.
   */
  deliver(event: KeyInput): RenderDescription;
}

/**
 * Mount a button definition as a live button with fresh state, its actions
 * bound to sinks.
 *
 * Each call creates an independent instance starting at the definition's
 * `initialState`, with no data and so nothing stale; mounting the same
 * definition twice shares nothing. Every action the definition declares
 * must have a sink, and nothing else may: the layout's types check this
 * where the layout is written, and this is where the erasure is checked
 * again.
 *
 * @param definition - The button to mount.
 * @param sinks - The sinks for its actions, by name; none for a button that
 * declares none. A surface passes the sinks `bindActions` bound, which
 * report their own failures; a sink passed otherwise is called as it is,
 * so one that throws throws out of `deliver`.
 * @returns A live button a surface can drive.
 * @throws RangeError when an action the button declares has no sink, or a
 * sink is given for an action it does not declare.
 *
 * @public
 */
export function createButton<State, Data, Actions extends ActionShape>(
  definition: ButtonDefinition<State, Data, Actions>,
  sinks: ActionSinks = {},
): Button {
  const bound = boundSinks(sinks);
  checkSinks("The button", Object.keys(definition.actions ?? {}), bound);
  let state = definition.initialState;
  /** Whether a source has delivered data to this button yet. */
  let hasData = false;
  let stale = false;
  const look = (): RenderDescription => definition.render(state, { stale });
  /**
   * Run `onInput` for an event with a recording `act`, then perform what it
   * fired. The layout's types hold the definition's parameters; a live
   * button is where that erasure is undone, so `act` is handed as the
   * erased shape.
   */
  function reduce(event: InputEvent<Data>): void {
    const recorded: (() => void)[] = [];
    state = definition.onInput(state, event, recordingAct("The button", bound, "", recorded) as Act<Actions>);
    for (const fire of recorded) {
      fire();
    }
  }
  return {
    render: look,
    deliver: (event) => {
      switch (event.type) {
        case "tap":
        case "hold":
          reduce(event);
          break;
        case "data":
          hasData = true;
          stale = false;
          // The layout's types hold that a button is fed only data it
          // accepts; a live button is where that erasure is undone.
          reduce(event as InputEvent<Data>);
          break;
        case "failure":
          // Nothing new to show: keep the last data, and mark it stale if
          // there is any. Before the first data there is nothing to mark.
          stale = hasData;
          break;
      }
      return look();
    },
  };
}
