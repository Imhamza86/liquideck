/**
 * Data buttons that share one look: several keys that differ only in data.
 *
 * A deck often shows several fields of one source the same way: past due,
 * due today and due soon, each a ring in its own colour with its own label.
 * Written one `defineDataButton` per key, every key repeats the look, its
 * `accepts`, its `actions` and its press, and a look shared through a helper
 * has its parameters typed by hand. None of those lines says anything about
 * the deck. `defineDataButtons` takes the look once and the buttons as data:
 * each button is named by the field it shows and carries what is its own,
 * such as a colour and a label, and the look is handed that field's value and
 * the button's own data, typed from what was written.
 *
 * It composes `defineDataButton` and adds nothing to what a button is. Each
 * button it returns is an ordinary data button that accepts its one field,
 * so the layout places, feeds and binds each one as it would any other key,
 * and a key's sinks are its own placement's.
 */

import type { Act, ActionShape } from "./actions.js";
import type { ButtonDefinition, Freshness } from "./button.js";
import { defineDataButton } from "./data-button.js";
import type { HoldEvent, TapEvent } from "./input.js";
import type { RenderDescription } from "./render.js";
import type { DataOf, DataShape } from "./schema.js";

/**
 * Everything that makes a set of data buttons behave the way they do: the
 * kind of field each one shows, the buttons by field with what is each one's
 * own, the actions they fire, what a press does, and the look they share.
 *
 * @typeParam Value - The TypeScript type of the field each button shows, as
 * `accepts` describes it.
 * @typeParam Own - What one button carries of its own: the type of an entry
 * in `buttons`.
 * @typeParam Actions - The actions every button fires; `never` for buttons
 * that fire none.
 *
 * @public
 */
export interface DataButtonsDefinition<Value, Own, Actions extends ActionShape = never> {
  /**
   * The kind of the one field each button shows, as a source's shape names a
   * field's kind: `"integer"` for a count, `"date"`, or the shape of a record
   * or a list. See `DataShape`.
   *
   * Every button shows a field of this kind, and each accepts only its own
   * field, `{ pastDue: "integer" }` for the button named `pastDue`, so the
   * layout checks each one against the source that feeds it.
   */
  readonly accepts: DataShape[string];

  /**
   * The buttons, each named by the field of the source's data it shows, with
   * what is that button's own:
   * `{ pastDue: { color: "#ff3b30", label: "past due" } }`. The names become
   * the returned buttons' names, and the entries are handed to `render` and
   * `onPress` as written.
   *
   * A name ends in `?` when the source may have no value for the field, as in
   * the source's shape; `render` then gets `undefined` for it after data as
   * well as before. Give every entry the same fields: `render` reads them from
   * whichever button it is drawing, so a field one entry leaves out cannot be
   * read from any.
   */
  readonly buttons: Readonly<Record<string, Own>>;

  /**
   * The actions every button fires, by name and payload kind
   * (`{ open: "string" }`; see `ActionShape`). Each placement in the layout
   * binds its own sinks to them, as for any button. Absent for buttons that
   * fire none.
   */
  readonly actions?: Actions;

  /**
   * What a press on one of the keys does: the actions it fires.
   *
   * As for a single data button: called for a tap and for a hold, told
   * apart by `press.type`, and returning nothing, because a press never
   * changes what the key shows. Calls on `act` are recorded and performed
   * once it has returned; if it throws, nothing is fired. Absent for keys a
   * press does nothing on.
   *
   * @param press - The gesture: a tap or a hold.
   * @param act - The pressed button's actions, to fire by name; they reach
   * the sinks its placement binds.
   * @param button - The pressed button's own entry from `buttons`, so a press
   * can fire with what is that key's, `act.open(label)`.
   */
  onPress?(press: TapEvent | HoldEvent, act: Act<Actions>, button: Own): void;

  /**
   * The look every button shares: how one button's field looks on its key.
   *
   * Pure: the same value, freshness and button always render the same
   * description.
   *
   * @param value - The button's field from the data the source last
   * delivered; `undefined` before the first data has arrived, so the look
   * says what "nothing yet" is. A failure after data keeps the last value
   * here and marks it stale.
   * @param freshness - Whether the value shown is current or stale, as for
   * any button.
   * @param button - The button's own entry from `buttons`: its colour, its
   * label, whatever the entries carry.
   * @returns What the surface should draw on that button's key.
   */
  render(value: Value | undefined, freshness: Freshness, button: Own): RenderDescription;
}

/**
 * Author several data buttons that share one look and differ only in data.
 *
 * Each entry in `buttons` becomes a button named as the entry is, which
 * shows the field of that name. The value's type comes from `accepts`, the
 * button's own data from its entry and the action names from `actions`, so
 * nothing needs an annotation or a cast. The result holds one ordinary data
 * button per entry: place each in the layout with a source that serves its
 * field, as any data button. A field the source does not serve is a compile
 * error at that layout line. A key whose look or actions are its own is
 * written with `defineDataButton`.
 *
 * @example
 * ```ts
 * export const { pastDue, dueToday, dueSoon } = defineDataButtons({
 *   accepts: "integer",
 *   buttons: {
 *     pastDue: { color: "#ff3b30", label: "past due" },
 *     dueToday: { color: "#ff9500", label: "due today" },
 *     dueSoon: { color: "#ffcc00", label: "due soon" },
 *   },
 *   actions: { openForecast: "none" },
 *   onPress: (_press, act) => act.openForecast(),
 *   render: (count, { stale }, { color, label }) => ({
 *     type: "ring",
 *     color: count ? color : "#8e8e93",
 *     text: count === undefined ? "…" : String(count),
 *     label: stale ? `${label} (stale)` : label,
 *     glow: count ? 1 : 0,
 *   }),
 * });
 * ```
 *
 * @typeParam Kind - Inferred from `accepts`.
 * @typeParam Buttons - Inferred from `buttons`.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @param definition - The kind of field each button shows, the buttons by
 * field with what is each one's own, the actions they fire if any, what a
 * press does if anything, and the look they share.
 * @returns One button per entry, under the entry's name, each typed for the
 * layout as accepting its own field.
 *
 * @public
 */
export function defineDataButtons<
  const Kind extends DataShape[string],
  const Buttons extends Readonly<Record<string, object>>,
  const Actions extends ActionShape = never,
>(
  definition: DataButtonsDefinition<DataOf<{ readonly value: Kind }>["value"], Buttons[keyof Buttons], Actions> & {
    readonly accepts: Kind;
    readonly buttons: Buttons;
  },
): {
  readonly [Field in keyof Buttons & string]: ButtonDefinition<
    DataOf<Readonly<Record<Field, Kind>>> | undefined,
    DataOf<Readonly<Record<Field, Kind>>>,
    Actions
  >;
} {
  const { accepts, buttons, actions } = definition;
  const defined: Record<string, unknown> = {};
  for (const [field, own] of Object.entries<Buttons[keyof Buttons]>(buttons)) {
    // A field that may be missing is named with its `?`; the data holds it without.
    const name = field.endsWith("?") ? field.slice(0, -1) : field;
    defined[field] = defineDataButton({
      accepts: { [field]: accepts },
      ...(actions === undefined ? {} : { actions }),
      onPress: (press: TapEvent | HoldEvent, act: Act<Actions>) => {
        definition.onPress?.(press, act, own);
      },
      render: (data, freshness) => definition.render((data as Readonly<Record<string, never>> | undefined)?.[name], freshness, own),
    });
  }
  return defined as never;
}
