/**
 * A set of data buttons that share one look: several buttons that differ
 * only in the field each shows and in what each carries of its own.
 *
 * A deck often shows several fields of one source the same way: past due,
 * due today and due soon, each a ring in its own colour with its own label.
 * Written one `defineDataButton` per button, every button repeats the look,
 * its `accepts`, its `actions` and its press, and a look shared through a
 * helper has its parameters typed by hand. None of those lines says anything
 * about the deck. `defineDataButtonSet` takes the look once and one entry per
 * button: each button is named by the field it shows, its entry holds what
 * is its own, such as a colour and a label, and the look is handed that
 * field's value and the button's entry, typed from what was written.
 *
 * It composes `defineDataButton` and adds nothing to what a button is. Each
 * button in the set is an ordinary data button that accepts its one field,
 * so the layout places it on a key, feeds it and binds its sinks as it would
 * any other button.
 */

import type { Act, ActionShape } from "./actions.js";
import type { ButtonDefinition, Freshness } from "./button.js";
import { defineDataButton } from "./data-button.js";
import type { HoldEvent, TapEvent } from "./input.js";
import type { RenderDescription } from "./render.js";
import type { DataOf, FieldKind, FieldValue } from "./schema.js";

/**
 * Everything that makes a set of data buttons behave the way it does: the
 * kind of field each button shows, the buttons by field with each one's
 * entry, the actions they fire, what a press does, and the look they share.
 *
 * @typeParam Value - The TypeScript type of the field each button shows, as
 * `kind` describes it.
 * @typeParam Entry - What one button carries of its own: the type of an
 * entry in `buttons`.
 * @typeParam Actions - The actions every button fires; `never` for buttons
 * that fire none.
 *
 * @public
 */
export interface DataButtonSetDefinition<Value, Entry, Actions extends ActionShape = never> {
  /**
   * The kind of the one field each button shows, as a source's shape names a
   * field's kind: `"integer"` for a whole number such as a count, `"date"`,
   * or the shape of a record or a list. See `FieldKind`.
   *
   * Every button shows a field of this kind. Each button in the set accepts
   * only its own field, `{ pastDue: "integer" }` for the button named
   * `pastDue`, so the layout checks each one against the source that feeds
   * it.
   */
  readonly kind: FieldKind;

  /**
   * The buttons, each named by the field it shows, with its entry: what is
   * that button's own, such as
   * `{ pastDue: { color: "#ff3b30", label: "past due" } }`. The names become
   * the set's buttons' names, and each entry is handed to `render` and
   * `onPress` as written.
   *
   * Each entry is an object, so the look reads what a button carries by
   * name, and what a button carries can grow a field without changing the
   * form of every entry. Give every entry the same fields: the look reads
   * them from whichever button it is drawing, so a field one entry leaves
   * out cannot be read from any.
   *
   * A name is written with `?` when the source may have no value for the
   * field, as in the source's shape; `render` then gets `undefined` for it
   * after data as well as before (see `render`). As in a shape, the `?` is
   * not part of the name: the button for `"due?"` is the set's `due`. A name
   * is never empty, never only `?`, and never given both with and without
   * it: `defineDataButtonSet` refuses a set that breaks any of these with a
   * `RangeError` naming the field.
   */
  readonly buttons: Readonly<Record<string, Entry>>;

  /**
   * The actions every button fires, by name and payload kind
   * (`{ open: "string" }`; see `ActionShape`). Each placement in the layout
   * binds its own sinks to them, as for any button. Absent for buttons that
   * fire none.
   */
  readonly actions?: Actions;

  /**
   * What a press on the key of one of the set's buttons does: the actions it
   * fires.
   *
   * As for a single data button: called for a tap and for a hold, told
   * apart by `press.type`, and returning nothing, because a press never
   * changes what the key shows. Calls on `act` are recorded and performed
   * once it has returned; if it throws, nothing is fired. Absent for buttons
   * a press does nothing on.
   *
   * @param press - The gesture: a tap or a hold.
   * @param act - The pressed button's actions, to fire by name; they reach
   * the sinks its placement binds.
   * @param entry - The pressed button's entry from `buttons`, so a press can
   * fire with what is that button's: `act.open(entry.label)`.
   */
  onPress?(press: TapEvent | HoldEvent, act: Act<Actions>, entry: Entry): void;

  /**
   * The look every button in the set shares: how one button's field looks on
   * its key.
   *
   * Pure: the same value, freshness and entry always render the same
   * description.
   *
   * @param value - The button's field from the data the source last
   * delivered; `undefined` before the first data has arrived, so the look
   * says what "nothing yet" is. A failure after data keeps the last value
   * here and marks it stale. For an entry written with `?` in `buttons`,
   * such as `"due?"`, it is also `undefined` after data whenever the source
   * has no value for the field, and the look cannot tell that from "nothing
   * yet": `freshness` is `{ stale: false }` in both. A button that must draw
   * the two differently is a `defineDataButton`, whose `render` is handed
   * the whole data, or `undefined` only before the first.
   * @param freshness - Whether the value shown is current or stale: `stale`
   * is `true` while the source has failed since it last delivered, and
   * `false` before any data and whenever the value is current.
   * @param entry - The button's entry from `buttons`: its colour, its label,
   * whatever the entries carry.
   * @returns What the surface should draw on the button's key.
   */
  render(value: Value | undefined, freshness: Freshness, entry: Entry): RenderDescription;
}

/**
 * Author a set of data buttons that share one look and differ only in the
 * field each shows and in its entry.
 *
 * Each entry in `buttons` becomes a button that shows the field the entry is
 * named for, and is named for that field without the `?` an entry's name may
 * end in. The value's type comes from `kind`, each entry's type from what is
 * written in `buttons`, and the action names from `actions`, so nothing
 * needs an annotation or a cast. The set holds one ordinary data button per
 * entry: place each on a key in the layout with a source that serves its
 * field, as any data button. A field the source does not serve is a compile
 * error at that layout line. A button whose look or actions are its own is
 * written with `defineDataButton`.
 *
 * @example
 * ```ts
 * export const { pastDue, dueToday, dueSoon } = defineDataButtonSet({
 *   kind: "integer",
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
 * @typeParam Kind - Inferred from `kind`.
 * @typeParam Buttons - The entries as written in `buttons`, by the field
 * each button shows. Each entry is an object of what that button carries of
 * its own, so `render` and `onPress` read it by name.
 * @typeParam Actions - Inferred from `actions`; `never` when there are none.
 * @param definition - The kind of field each button shows, the buttons by
 * field with each one's entry, the actions they fire if any, what a press
 * does if anything, and the look they share.
 * @returns One button per entry, under the field's name, each typed for the
 * layout as accepting its own field. A name written with `?` is returned
 * without it, as the data names the field: `export const { due } = …` for
 * `"due?"`.
 * @throws RangeError when a name in `buttons` is empty or only `?`, or the
 * same name is given twice, once with the `?` and once without: each would
 * leave a button without a name of its own. The message names the field.
 *
 * @public
 */
export function defineDataButtonSet<
  const Kind extends FieldKind,
  const Buttons extends Readonly<Record<string, object>>,
  const Actions extends ActionShape = never,
>(
  definition: DataButtonSetDefinition<FieldValue<Kind>, Buttons[keyof Buttons], Actions> & {
    readonly kind: Kind;
    readonly buttons: Buttons;
  },
): {
  readonly [Field in keyof Buttons & string as Field extends `${infer Name}?` ? Name : Field]: ButtonDefinition<
    DataOf<Readonly<Record<Field, Kind>>> | undefined,
    DataOf<Readonly<Record<Field, Kind>>>,
    Actions
  >;
} {
  const { kind, buttons, actions } = definition;
  // A Map, so a name is found only when the set holds it, never through an object's prototype.
  const set = new Map<string, unknown>();
  for (const [field, entry] of Object.entries<Buttons[keyof Buttons]>(buttons)) {
    // A field that may be missing is written with its `?`; the data and the set name it without.
    const name = field.endsWith("?") ? field.slice(0, -1) : field;
    if (name === "") throw new RangeError(`A data button set names a field ${JSON.stringify(field)}; a field needs a name.`);
    if (set.has(name)) throw new RangeError(`A data button set names the field ${JSON.stringify(name)} twice, with and without "?"; name it once.`);
    set.set(name, defineDataButton({
      accepts: { [field]: kind },
      ...(actions === undefined ? {} : { actions }),
      onPress: (press: TapEvent | HoldEvent, act: Act<Actions>) => {
        definition.onPress?.(press, act, entry);
      },
      // Only the data's own field: a missing `toString` is undefined, not the object's built-in.
      render: (data, freshness) =>
        definition.render(data !== undefined && Object.hasOwn(data, name) ? (data as Readonly<Record<string, never>>)[name] : undefined, freshness, entry),
    }));
  }
  return Object.fromEntries(set) as never;
}
