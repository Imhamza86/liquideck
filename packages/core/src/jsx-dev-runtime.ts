/**
 * The JSX factory in development mode, `@liquideck/core/jsx-dev-runtime`:
 * what a compiler emits outside production (Vitest does). It builds exactly
 * the nodes ./jsx-runtime.ts builds; the source location a development build
 * passes is ignored, since a tree carries none. It exports the same types
 * as ./jsx-runtime.ts.
 *
 * @packageDocumentation
 */
import { jsx, type Component } from "./jsx-runtime.js";
import type { Intrinsics, Node } from "./draw/tree.js";

export {
  Fragment,
  type AnimateNode,
  type Child,
  type Children,
  type Color,
  type Component,
  type Easing,
  type ElementNode,
  type Intrinsics,
  type JSX,
  type Node,
  type Paint,
  type Presentation,
} from "./jsx-runtime.js";

/**
 * Build one node, as development-mode JSX calls it; the same node as `jsx`.
 *
 * @param type - An SVG tag of the subset, or a component.
 * @param props - The element's attributes, with `children` as written.
 * @returns The node, or what the component returned.
 *
 * @public
 */
export function jsxDEV(type: keyof Intrinsics | Component<never>, props: object): Node {
  return jsx(type, props);
}
