/**
 * The drawing half of v2: the tree a control draws, the framework's parts,
 * motion, the deck's style, text fitting, and reading a tree back (its
 * words, its eval projection, its SVG). `@liquideck/core/next` re-exports
 * all of it; the JSX factory is `@liquideck/core/next/jsx-runtime`.
 */
export type { AnimateNode, Child, Children, Color, Easing, ElementNode, Intrinsics, Node, Paint, Presentation } from "./tree.js";
export { flattenChildren } from "./tree.js";
export type { Component } from "../jsx-runtime.js";
export type { IconName } from "./icons.js";
export { Animate, BASELINE_OFFSET, Breathe, Icon, KEY_SIZE, Lines, Ring, SLICE_SIZE, STRIP_SIZE, Words } from "./parts.js";
export { GLYPH_WIDTH_RATIO, LINE_HEIGHT, fitLine, fitText, lineSize, type FittedText, type TextBox } from "./fit.js";
export { dim, recolor, recolorWhite } from "./restyle.js";
export { defineStyle, type Style } from "./style.js";
export { isMoving, progressAt, type Progress } from "./motion.js";
export { textsOf } from "./texts.js";
export { projectTree, type TreeMotion, type TreeProjection } from "./projection.js";
export { keySvg, sliceSvg, stripSliceSvg, svgDataUrl } from "./svg.js";
