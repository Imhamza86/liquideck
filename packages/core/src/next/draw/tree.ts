/**
 * What a control draws: a tree of nodes from a curated subset of SVG, plus
 * one framework node, `animate`, that the root evaluates against the clock.
 *
 * A key draws into a 144 × 144 box, a dial's strip slice into 200 × 100, and
 * the strip layer into 1200 × 100, which the runtime cuts into the six
 * slices. The subset is what a deck needs and the Stream Deck app's
 * rasteriser draws: shapes, text, groups, gradients, transforms, opacity and
 * clip paths. There is no canvas escape hatch.
 *
 * Both forms of a frame build these same plain nodes. JSX `<rect width={10} />`
 * and the object `{ type: "rect", width: 10 }` are the same node, and a
 * component is a function from props to a node. A node's `children`, when
 * present, is always a flat array; a node with no children has no
 * `children` key. Attributes that were not given are absent, never
 * `undefined`, so trees compare equal by value whichever form built them.
 *
 * This module is a leaf: it imports nothing, so every other v2 module may
 * depend on it.
 */

/**
 * A colour as hex.
 *
 * @public
 */
export type Color = `#${string}`;

/**
 * A fill or stroke: a colour, nothing, or a gradient defined in the same tree.
 *
 * @public
 */
export type Paint = Color | "none" | `url(#${string})`;

/**
 * The attributes every drawn element takes: paint, opacity, a static transform and a clip.
 *
 * @public
 */
export interface Presentation {
  readonly fill?: Paint;
  readonly stroke?: Paint;
  readonly strokeWidth?: number;
  readonly strokeLinecap?: "butt" | "round" | "square";
  readonly strokeDasharray?: string;
  readonly opacity?: number;
  /** An SVG transform list, such as `rotate(30 72 72)`. Motion is not written here: see {@link AnimateNode}. */
  readonly transform?: string;
  readonly clipPath?: `url(#${string})`;
}

/**
 * The SVG elements a deck may draw, by tag, with the attributes each takes.
 *
 * @public
 */
export interface Intrinsics {
  g: Presentation;
  rect: Presentation & { readonly x?: number; readonly y?: number; readonly width: number; readonly height: number; readonly rx?: number };
  circle: Presentation & { readonly cx: number; readonly cy: number; readonly r: number };
  ellipse: Presentation & { readonly cx: number; readonly cy: number; readonly rx: number; readonly ry: number };
  line: Presentation & { readonly x1: number; readonly y1: number; readonly x2: number; readonly y2: number };
  path: Presentation & { readonly d: string };
  polygon: Presentation & { readonly points: string };
  text: Presentation & {
    readonly x: number;
    readonly y: number;
    readonly fontSize?: number;
    readonly fontWeight?: "normal" | "bold";
    readonly textAnchor?: "start" | "middle" | "end";
    readonly letterSpacing?: number;
  };
  tspan: Presentation & { readonly x?: number; readonly dy?: number; readonly fontSize?: number };
  defs: object;
  linearGradient: { readonly id: string; readonly x1?: number; readonly y1?: number; readonly x2?: number; readonly y2?: number };
  radialGradient: { readonly id: string; readonly cx?: number; readonly cy?: number; readonly r?: number };
  stop: { readonly offset: number; readonly stopColor: Color; readonly stopOpacity?: number };
  clipPath: { readonly id: string };
}

/**
 * How an animation moves between its two ends.
 *
 * @public
 */
export type Easing = "linear" | "in" | "out" | "in-out" | "sine";

/**
 * Motion, declared: what moves (a rotation, translation, scale or opacity
 * between two ends), when it starts and for how long or how often, and how
 * it eases. The root evaluates it each frame with one `now`, so every
 * animation on the deck is in phase with the clock, not with when its key
 * was first drawn.
 *
 * `start` snaps to the beat unless it is `exact(...)`. Left out, a periodic
 * animation runs from the clock's zero, so two keys breathing at one period
 * breathe together; a one-shot animation with no start never starts.
 *
 * @public
 */
export interface AnimateNode {
  readonly type: "animate";
  readonly start?: Date | undefined;
  /** A one-shot animation's length, after which it holds its end. */
  readonly duration?: number | undefined;
  /** A periodic animation's period; it runs there and back. */
  readonly period?: number | undefined;
  readonly easing?: Easing | undefined;
  /** Degrees, about the centre of the box drawn into. */
  readonly rotate?: readonly [number, number] | undefined;
  readonly translate?: readonly [readonly [number, number], readonly [number, number]] | undefined;
  /** About the centre of the box drawn into. */
  readonly scale?: readonly [number, number] | undefined;
  readonly opacity?: readonly [number, number] | undefined;
  readonly children?: readonly Child[];
}

/**
 * One SVG element of the subset, as a node: its tag, its attributes and its children.
 *
 * @public
 */
export type ElementNode = { [Tag in keyof Intrinsics]: { readonly type: Tag; readonly children?: readonly Child[] } & Intrinsics[Tag] }[keyof Intrinsics];

/**
 * One drawn node: an SVG element of the subset, or an animation around nodes.
 *
 * @public
 */
export type Node = ElementNode | AnimateNode;

/**
 * What a node holds: nodes, and text inside `text` and `tspan`.
 *
 * @public
 */
export type Child = Node | string;

/**
 * What may be written as children: as {@link Child}, plus the nothing a
 * condition yields, nested freely. The builder flattens it.
 *
 * @public
 */
export type Children = Child | null | undefined | false | readonly Children[];

/**
 * Flatten what was written as children into the array a node holds: nested
 * arrays spread in order, and `null`, `undefined` and `false` dropped.
 *
 * @param children - Children as written.
 * @returns The children in order, flat.
 *
 * @public
 */
export function flattenChildren(children: Children): readonly Child[] {
  const out: Child[] = [];
  const walk = (each: Children): void => {
    if (each === null || each === undefined || each === false) return;
    if (Array.isArray(each)) {
      for (const inner of each as readonly Children[]) walk(inner);
      return;
    }
    out.push(each as Child);
  };
  walk(children);
  return out;
}
