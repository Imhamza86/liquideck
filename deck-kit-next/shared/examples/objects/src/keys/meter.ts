/**
 * A half-circle meter for a strip slice, 200 × 100: the track, the share
 * done as an arc in a colour over it, and a line of text beneath. A
 * component: props in, a tree out, so the focus dial and any other slice
 * can draw one.
 */
import type { Color, Node } from "@liquideck/core/next";

/** The point on the meter's arc a share of the way round, from the left. */
const point = (share: number) => {
  const angle = Math.PI * (1 - share);
  return `${String(100 + 60 * Math.cos(angle))} ${String(76 - 60 * Math.sin(angle))}`;
};

const arc = (share: number) => `M 40 76 A 60 60 0 0 1 ${point(share)}`;

// #region meter
export function Meter({ share, color, text }: { readonly share: number; readonly color: Color; readonly text: string }): Node {
  return {
    type: "g",
    children: [
      { type: "path", d: arc(1), stroke: "#3a3a3c", strokeWidth: 10, strokeLinecap: "round", fill: "none" },
      ...(share > 0 ? [{ type: "path", d: arc(Math.min(share, 1)), stroke: color, strokeWidth: 10, strokeLinecap: "round", fill: "none" } as const] : []),
      { type: "text", x: 100, y: 96, textAnchor: "middle", fontSize: 18, fill: "#ffffff", children: [text] },
    ],
  };
}
// #endregion meter
