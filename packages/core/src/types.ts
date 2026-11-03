/**
 * The words every part of the model shares: what a press makes (`Do`), what a
 * source and its expected changes are, and what a view reads (`View`,
 * `Reading`, `StateRef`).
 *
 * Types only, and a leaf but for the drawing tree's types: the drawing half
 * imports `View` from here for the style's `look`, so this module must not
 * import the runtime or the drawing half's code.
 */
import type { DataShape } from "./shape.js";

/**
 * Something to perform: an action with its payload, a message to UI state,
 * or a page to show. Making one runs nothing.
 *
 * @public
 */
export interface Do {
  /** What is performed: an action's name, a message's `state.handler`, or `showPage`. */
  readonly do: string;
  /** What it is performed with; absent when it takes nothing. */
  readonly payload?: unknown;
}

/**
 * What a press does: nothing, a thing to do, or several in order.
 *
 * @public
 */
export type Effects = Do | readonly Do[] | undefined;

/**
 * What a data change expects: made by `source.patch`, laid over the
 * source's data by the runtime.
 *
 * @public
 */
export interface Patch {
  /** The name of the source whose data it changes. */
  readonly source: string;
}

/**
 * A source definition. The phantom field carries its data's type.
 *
 * @typeParam Data - The data the source delivers.
 *
 * @public
 */
export interface Source<Data> {
  /** The source's name, as it appears in logs. Unique within a deck. */
  readonly name: string;
  /** The shape of its data, exactly as the source was defined with it, for tools that make data. */
  readonly shape: DataShape;
  /**
   * What an action expects this source's data to become. While the action
   * runs and until the first report fetched after it finished, every view
   * reads the data with the change laid over it; if the action fails, the
   * change is dropped and the view reads what the world said.
   *
   * @param change - The data as it is in, the data expected out; pure.
   */
  patch(change: (data: Data) => Data): Patch;
  /** Carries the data's type; never set. */
  readonly __data?: Data;
}

/**
 * One event as a view reads it: as emitted, stamped on arrival by the deck
 * clock (snapped to the beat) and numbered from 1, per source.
 *
 * @public
 */
export type Stamped<Event> = Event & { readonly at: Date; readonly seq: number };

/**
 * A source that is pushed to rather than polled. Its data is the last
 * `keep` events, oldest first.
 *
 * @public
 */
export interface EventSource<Event> extends Source<readonly Stamped<Event>[]> {
  /** Carries the event's type; never set. */
  readonly __event?: Event;
}

/**
 * What a view last heard from a source: the data (undefined before the
 * first), whether it is stale, and whether an expected change is laid over
 * it.
 *
 * @public
 */
export interface Reading<Data> {
  /** The data, with every open expected change laid over it in the order the presses made them. */
  readonly value: Data | undefined;
  /** The last refresh failed, or an event source is not connected. */
  readonly stale: boolean;
  /** An expected change is laid over the data: a press said what its action will change, and no report fetched after the action finished has replaced it yet. */
  readonly expected: boolean;
}

/**
 * A piece of UI state as a view reads it.
 *
 * @typeParam S - The value's type.
 *
 * @public
 */
export interface StateRef<S> {
  /** Carries the value's type; never set. */
  readonly __state?: S;
}

/**
 * What a control's `read`, a press, a container's `shows` and the style's
 * `look` can read. Reading is tracked: a control is drawn again when what
 * it read changes, and on each beat if it read `now`.
 *
 * @public
 */
export interface View {
  /** The deck clock, on the beat. */
  readonly now: Date;
  /** The name of the page showing. */
  readonly page: string;
  /** What the deck last heard from a source. */
  data<Data>(source: Source<Data>): Reading<Data>;
  /** A piece of UI state's value, for the owner this control belongs to. */
  state<S>(state: StateRef<S>): S;
}
