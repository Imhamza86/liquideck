/**
 * Controls: keys, dials, the strip layer and containers. A control is a
 * view: `read` takes what it needs from the view, its look is a pure
 * function of that, and a press is a list of things to do.
 *
 * Each `key(...)`, `dial(...)`, `stripLayer(...)` and `container(...)`
 * call makes one control object with its own identity: placing the same
 * object twice places one control twice. The runtime reaches a control's
 * spec through {@link controlSpec}, which is not part of the authoring API.
 */
import type { Node } from "./draw/tree.js";
import type { Role } from "./roles.js";
import type { Effects, View } from "./types.js";

/**
 * A press: effects, or a function of what the control read (and the view)
 * that makes them.
 *
 * @public
 */
export type Press<It> = Effects | ((it: It, view: View) => Effects);

/**
 * A key. `read` takes what the key needs from the view; `show` draws it,
 * a pure function of that; presses get it too. Without `read`, `show`
 * takes nothing. `null` from `show` is a blank key.
 *
 * A key whose presses send a message to UI state, or are functions (which
 * may), can be placed only once: placed twice, `mountDeck` throws, naming
 * the fix.
 *
 * @public
 */
export interface KeySpec<It> {
  /** What the key needs from the view; tracked, so the key is drawn again when it changes. */
  read?(view: View): It;
  /** What the deck's style calls the key, fixed or from what it read. */
  readonly role?: Role | ((it: It) => Role);
  /** The key's picture, a pure function of what it read; `null` is blank. */
  show(it: It): Node | null;
  /** A tap: released less than `HOLD_MS` after it went down, on the deck clock. */
  readonly tap?: Press<It>;
  /** A hold: released `HOLD_MS` or longer after it went down. Left out, a hold does what `tap` does. */
  readonly hold?: Press<It>;
  /** The key went down. A tap or hold still arrives on release. */
  readonly down?: Press<It>;
  /** The key came up: on every release, after its `tap` or `hold`. */
  readonly up?: Press<It>;
}

/**
 * A key, made by {@link key}, to be placed on a page.
 *
 * @public
 */
export interface Key {
  /** Tells a key from the other controls. */
  readonly kind: "key";
}

/**
 * A dial and its slice of the strip, 200 × 100 device pixels. `show` draws
 * the slice; `tap` is a tap on it while no strip layer shows.
 *
 * @public
 */
export interface DialSpec<It> {
  /** What the dial needs from the view. */
  read?(view: View): It;
  /** What the deck's style calls the dial. */
  readonly role?: Role;
  /** The dial's slice of the strip, a pure function of what it read; `null` is blank. */
  show(it: It): Node | null;
  /**
   * The dial turned.
   *
   * @param ticks - How far, in detents: positive clockwise, negative
   * anticlockwise. The app reports turns on a 50 ms grid, so a
   * fast spin arrives as fewer turns with more ticks each (up to 7 seen in
   * the Phase 1 dial finding).
   * @param it - What the dial read.
   * @param view - The view at the turn.
   * @returns What to do.
   */
  turn?(ticks: number, it: It, view: View): Effects;
  /** A press: released less than `HOLD_MS` after it went down, on the deck clock. */
  readonly press?: Press<It>;
  /** A hold: released `HOLD_MS` or longer after it went down. Left out, a hold does what `press` does. */
  readonly hold?: Press<It>;
  /** A tap on the dial's slice of the strip while no strip layer shows. */
  readonly tap?: Press<It>;
}

/**
 * A dial, made by {@link dial}.
 *
 * @public
 */
export interface Dial {
  /** Tells a dial from the other controls. */
  readonly kind: "dial";
}

/**
 * A layer over the whole strip, 1200 × 100 device pixels, cut into the six
 * 200 × 100 slices. While `show` returns a node it is drawn over the dials'
 * slices, which show through where it draws nothing, and a tap anywhere on
 * the strip is its `tap`; while it returns `null`, each slice is its dial's
 * and a tap on a slice is that dial's `tap`.
 *
 * @public
 */
export interface StripLayerSpec<It> {
  /** What the layer needs from the view. */
  read?(view: View): It;
  /** The layer's picture over the strip, a pure function of what it read; `null` while it draws nothing. */
  show(it: It): Node | null;
  /** A tap anywhere on the strip while the layer draws. */
  readonly tap?: Press<It>;
}

/**
 * The strip layer, made by {@link stripLayer}.
 *
 * @public
 */
export interface StripLayer {
  /** Tells the strip layer from the other controls. */
  readonly kind: "strip-layer";
}

/**
 * How many keys a container covers, from where it is placed.
 *
 * @public
 */
export interface Area {
  /** Rows covered, from the placement's row down. */
  readonly rows: number;
  /** Columns covered, from the placement's column right. */
  readonly columns: number;
}

/**
 * A container: keys that appear over part of a page while `shows` returns
 * an item, and cover what is placed beneath. It has an identity, so its UI
 * state survives redraws; it is keyed by the item, so a different item
 * closes it and shows it afresh. `content` runs each time it shows: UI
 * state made there is the container's, dropped when it closes.
 *
 * `content` returns its keys in reading order (left to right, then down);
 * the rest of the area is blank. It may return a function of the view, for
 * keys that follow the data.
 *
 * @public
 */
export interface ContainerSpec<Item extends string | number> {
  /** The keys it covers. */
  readonly area: Area;
  /** The item it shows, or `undefined` while it is closed. */
  shows(view: View): Item | undefined;
  /** Its keys for an item, made each time it shows. */
  content(item: Item): readonly Key[] | ((view: View) => readonly Key[]);
}

/**
 * A container, made by {@link container}.
 *
 * @public
 */
export interface Container {
  /** Tells a container from the other controls. */
  readonly kind: "container";
}

/** A control's spec as the runtime holds it, its `It` erased. */
export type AnySpec =
  | { readonly kind: "key"; readonly spec: KeySpec<unknown> }
  | { readonly kind: "dial"; readonly spec: DialSpec<unknown> }
  | { readonly kind: "strip-layer"; readonly spec: StripLayerSpec<unknown> }
  | { readonly kind: "container"; readonly spec: ContainerSpec<string | number> };

const controls = new WeakMap<object, AnySpec>();

/**
 * A control's spec.
 *
 * @param control - A key, dial, strip layer or container.
 * @returns Its spec.
 * @throws TypeError for an object no control function made.
 */
export function controlSpec(control: Key): { readonly kind: "key"; readonly spec: KeySpec<unknown> };
export function controlSpec(control: Dial): { readonly kind: "dial"; readonly spec: DialSpec<unknown> };
export function controlSpec(control: StripLayer): { readonly kind: "strip-layer"; readonly spec: StripLayerSpec<unknown> };
export function controlSpec(control: Container): { readonly kind: "container"; readonly spec: ContainerSpec<string | number> };
export function controlSpec(control: Key | Container): AnySpec;
export function controlSpec(control: object): AnySpec {
  const found = controls.get(control);
  if (found === undefined) throw new TypeError("This control was not made by key, dial, stripLayer or container.");
  return found;
}

function made<Control extends object>(face: Control, spec: AnySpec): Control {
  const frozen = Object.freeze(face);
  controls.set(frozen, spec);
  return frozen;
}

/**
 * Make a key. Write `read` first: the key's other parts are typed from it.
 *
 * @param spec - What it reads, how it looks and what its presses do.
 * @returns The key, to place with `at` or `across`.
 *
 * @public
 */
export function key<It = undefined>(spec: KeySpec<It>): Key {
  return made<Key>({ kind: "key" }, { kind: "key", spec: spec as KeySpec<unknown> });
}

/**
 * Make a dial.
 *
 * @param spec - What it reads, its slice of the strip, and what turning and
 * pressing do.
 * @returns The dial, to give `defineDeck` by number.
 *
 * @public
 */
export function dial<It = undefined>(spec: DialSpec<It>): Dial {
  return made<Dial>({ kind: "dial" }, { kind: "dial", spec: spec as DialSpec<unknown> });
}

/**
 * Make the strip layer.
 *
 * @param spec - What it reads, what it draws over the strip, and its tap.
 * @returns The layer, to give `defineDeck` as `strip`.
 *
 * @public
 */
export function stripLayer<It = undefined>(spec: StripLayerSpec<It>): StripLayer {
  return made<StripLayer>({ kind: "strip-layer" }, { kind: "strip-layer", spec: spec as StripLayerSpec<unknown> });
}

/**
 * Make a container.
 *
 * @param spec - The area it covers, the item it shows, and its keys for
 * an item.
 * @returns The container, to place with `at`.
 * @throws RangeError when the area is not at least one key in whole rows
 * and columns.
 *
 * @public
 */
export function container<Item extends string | number>(spec: ContainerSpec<Item>): Container {
  const { rows, columns } = spec.area;
  if (!Number.isInteger(rows) || !Number.isInteger(columns) || rows < 1 || columns < 1) {
    throw new RangeError(`A container covers whole rows and columns, at least one of each; got ${String(rows)} × ${String(columns)}.`);
  }
  return made<Container>({ kind: "container" }, { kind: "container", spec: spec as unknown as ContainerSpec<string | number> });
}
