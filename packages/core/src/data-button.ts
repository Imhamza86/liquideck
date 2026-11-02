/**
 * The data button: a button whose state is the data it accepts.
 *
 * Most keys that show data keep nothing of their own: the count on the key
 * is the count the source last delivered, and a press opens something
 * without changing what the key shows. Written as a plain
 * `ButtonDefinition`, such a key restates that in lines the deck never
 * asked for: an initial state widened to "nothing yet", an `onInput` that
 * copies the accepted field into state, and a press that returns the state
 * unchanged. A data button says only what is the deck's: the shape it
 * accepts, the actions it fires, what a press does, and how the data looks.
 *
 * It is a button, not a new kind of thing. `defineDataButton` turns the
 * definition into a `ButtonDefinition` whose state is the last data (or
 * `undefined` before the first), so the layout, every surface and the live
 * button's freshness treat it exactly as any other button: a failure keeps
 * the last data and marks it stale, and the render is told so. A key that
 * keeps state of its own beside its data (a toggle, a step it has reached)
 * is still written with `defineButton` and its reducer.
 */

import type { Act, ActionShape } from "./actions.js";
import type { ButtonDefinition, Freshness } from "./button.js";
import type { HoldEvent, TapEvent } from "./input.js";
import type { RenderDescription } from "./render.js";
import type { DataOf, DataShape } from "./schema.js";

/**
 * Everything that makes a data button behave the way it does: the data it
 * accepts, the actions it fires, what a press does, and how the data looks.
 *
 * There is no state to declare. The button shows the data its source last
 * delivered, so there is no initial state and nothing copies data into one;
 * a press fires actions and returns nothing, because it changes nothing the
 * key shows.
 *
 * @typeParam Data - The data the button accepts, as its `accepts` shape
 * describes it.
 * @typeParam Actions - The actions the button fires; `never` for a button
 * that fires none.
 *
 * @public
 */
export interface DataButtonDefinition<Data, Actions extends ActionShape = never> {
  /**
   * The shape of data this button accepts, in the shorthand a source's shape
   * is written in: `{ pastDue: "integer" }`, or
   * `{ title: "string", "due?": "date" }` for a task whose due date may be
   * missing. See `DataShape`.
   *
   * As on any button, this names the fields the button reads and nothing
   * more, and the layout is checked against it when it binds a source.
   * Required: a button that accepts no data is written with `defineButton`.
   */
  readonly accepts: DataShape;

  /**
   * The actions this button fires, by name and payload kind
   * (`{ open: "string" }`; see `ActionShape`), bound to sinks at the layout
   * as any button's are. Absent for a button that fires none.
   */
  readonly actions?: Actions;

  /**
   * What a press on the key does: the actions it fires.
   *
   * Called for a tap and for a hold, told apart by `press.type`, so a key
   * that opens an app on either gesture writes one call and a key that
   * opens it on a hold alone says so (`if (press.type === "hold")`). It
   * returns nothing: a press never changes what the key shows. Calls on
   * `act` are recorded and performed once it has returned; if it throws,
   * nothing is fired. Absent for a key a press does nothing on.
   *
   * @param press - The gesture: a tap or a hold.
   * @param act - The button's actions, to fire by name.
   */
  onPress?(press: TapEvent | HoldEvent, act: Act<Actions>): void;

  /**
   * How the data looks on the key.
   *
   * Pure: the same data and freshness always render the same description.
   *
   * @param data - The data the source last delivered, typed by `accepts`;
   * `undefined` before the first data has arrived, so the button writes
   * what "nothing yet" looks like. A failure after data keeps the last data
   * here and marks it stale. Within the data, a `"date"` field is a `Date`,
   * and a field `accepts` marks with `?` is `undefined` when the source had
   * none.
   * @param freshness - Whether the data shown is current or stale: `stale`
   * is `true` while the source has failed since it last delivered, and
   * `false` before any data and whenever the data is current.
   * @returns What the surface should draw.
   */
  render(data: Data | undefined, freshness: Freshness): RenderDescription;
}

/**
 * Author a button whose state is the data it accepts.
 *
 * The data type is inferred from `accepts` and the action names from
 * `actions`, so the definition needs no annotation and no cast. The result
 * is an ordinary `ButtonDefinition` whose state is the last data, or
 * `undefined` before the first: place it in the layout with a source, as
 * any button that accepts data. A button that keeps state of its own is
 * written with `defineButton`.
 *
 * @example
 * ```ts
 * export const pastDue = defineDataButton({
 *   accepts: { pastDue: "integer" },
 *   actions: { open: "string" },
 *   onPress: (press, act) => { if (press.type === "hold") act.open("past due"); },
 *   render: (counts, { stale }) => ({
 *     type: "ring",
 *     color: "#ff3b30",
 *     text: counts ? String(counts.pastDue) : "…",
 *     label: stale ? "past due (stale)" : "past due",
 *     glow: counts?.pastDue ? 1 : 0,
 *   }),
 * });
 * ```
 *
 * @typeParam Shape - Inferred from `accepts`.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @param definition - The shape of data the button accepts, the actions it
 * fires if any, what a press does if anything, and how the data looks.
 * @returns The button the definition describes, typed for the layout.
 *
 * @public
 */
export function defineDataButton<const Shape extends DataShape, const Actions extends ActionShape = never>(
  definition: DataButtonDefinition<DataOf<Shape>, Actions> & { readonly accepts: Shape },
): ButtonDefinition<DataOf<Shape> | undefined, DataOf<Shape>, Actions> {
  return {
    accepts: definition.accepts,
    ...(definition.actions === undefined ? {} : { actions: definition.actions }),
    initialState: undefined,
    onInput: (data, event, act) => {
      if (event.type === "data") return event.data;
      definition.onPress?.(event, act);
      return data;
    },
    render: (data, freshness) => definition.render(data, freshness),
  };
}
